import "server-only";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { todayInClinic } from "@/lib/agenda/dates";
import { listActiveProfessionals } from "@/lib/agenda/queries";
import type { Budget, BudgetDetail, BudgetItem, BudgetPdfVersion, BudgetStatus } from "./types";

const BUDGET_FIELDS = "id,numero,paciente_id,profissional_id,data_orcamento,validade_em,observacao_administrativa,status,total_centavos,created_at,pacientes!inner(nome),profissionais(usuarios(nome))";

function fail(scope: string, code?: string): never {
  console.error(scope, { code });
  throw new Error(scope);
}

function effectiveStatus(status: BudgetStatus, validity: string | null): BudgetStatus {
  const today = todayInClinic();
  return status === "enviado" && validity !== null && validity < today ? "expirado" : status;
}

function mapBudget(row: Record<string, unknown>): Budget {
  const patient = row.pacientes as { nome?: string } | null;
  const professional = row.profissionais as { usuarios?: { nome?: string } | null } | null;
  const fields = { ...row };
  delete fields.pacientes;
  delete fields.profissionais;
  const status = fields.status as BudgetStatus;
  return {
    ...(fields as Omit<Budget, "paciente_nome" | "profissional_nome" | "effective_status">),
    effective_status: effectiveStatus(status, fields.validade_em as string | null),
    paciente_nome: patient?.nome ?? "Paciente indisponível",
    profissional_nome: professional?.usuarios?.nome ?? "Profissional indisponível",
  };
}

// A recepção pode ler orçamentos e profissionais, mas não perfis de
// outros usuários. O join opcional preserva os registros visíveis pela RLS.
// O catálogo autorizado fornece apenas os nomes dos profissionais ativos;
// não ampliamos o acesso à tabela usuarios nem usamos service role.
async function resolveProfessionalNames(budgets: Budget[]): Promise<Budget[]> {
  if (!budgets.some(b => b.profissional_nome === "Profissional indisponível")) return budgets;
  const names = new Map((await listActiveProfessionals()).map(p => [p.id, p.nome]));
  return budgets.map(b => b.profissional_nome === "Profissional indisponível"
    ? { ...b, profissional_nome: names.get(b.profissional_id) ?? b.profissional_nome }
    : b);
}

export async function listBudgets({ status, patientId, page, pageSize = 20 }: { status?: BudgetStatus; patientId?: string; page: number; pageSize?: number }) {
  const supabase = await createSupabaseServerClient();
  let query = supabase.from("orcamentos").select(BUDGET_FIELDS, { count: "exact" }).order("data_orcamento", { ascending: false }).order("numero", { ascending: false });
  if (status && status !== "expirado") query = query.eq("status", status);
  if (patientId) query = query.eq("paciente_id", patientId);
  if (status === "expirado") query = query.eq("status", "enviado").lt("validade_em", todayInClinic());
  const from = (page - 1) * pageSize;
  const { data, error, count } = await query.range(from, from + pageSize - 1);
  if (error) fail("BUDGET_LIST_FAILED", error.code);
  const budgets = await resolveProfessionalNames((data ?? []).map((row) => mapBudget(row as Record<string, unknown>)));
  return { budgets, total: count ?? 0, pageSize };
}

export async function getBudget(id: string): Promise<BudgetDetail | null> {
  const supabase = await createSupabaseServerClient();
  // Fetch header, optimistic version and active items in one database snapshot.
  const { data, error } = await supabase.from("orcamentos")
    .select(BUDGET_FIELDS + ",updated_at,orcamento_itens(id,orcamento_id,descricao,quantidade,valor_unitario_centavos,total_centavos,ativo)")
    .eq("id", id).eq("orcamento_itens.ativo", true)
    .order("created_at", { referencedTable: "orcamento_itens", ascending: true })
    .maybeSingle();
  if (error) fail("BUDGET_LOAD_FAILED", error.code);
  if (!data) return null;
  const { orcamento_itens: items, updated_at, ...header } = data as unknown as Record<string, unknown>;
  if (typeof updated_at !== "string" || !Array.isArray(items)) fail("BUDGET_SNAPSHOT_INVALID");
  const [budget] = await resolveProfessionalNames([mapBudget(header)]);
  return { ...budget, updated_at, items: items as BudgetItem[] };
}

export async function listBudgetPdfVersions(budgetId: string) {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("orcamento_pdf_versoes")
    .select("id,orcamento_id,versao,pdf_sha256,layout_version,tamanho_bytes,emitido_em")
    .eq("orcamento_id", budgetId)
    .order("versao", { ascending: false });
  if (error) fail("BUDGET_PDF_VERSIONS_LOAD_FAILED", error.code);
  return (data ?? []) as BudgetPdfVersion[];
}
