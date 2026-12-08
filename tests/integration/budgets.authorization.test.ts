import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { createQaUser, createQaAdmin } from "./helpers";

const ACK = "I_ACKNOWLEDGE_FAKE_DATA_ONLY";
type Role = "administrador" | "recepcao" | "dentista";
type Identity = { id: string; email: string; password: string; role: Role };
const users: Identity[] = [], budgetIds: string[] = [], patientIds: string[] = [];
let url: string, anon: string, service: SupabaseClient, admin: SupabaseClient, reception: SupabaseClient, dentistA: SupabaseClient, dentistB: SupabaseClient;
let adminId: string, dentistAId: string, dentistBId: string, professionalA: string, professionalB: string, patientId: string, budgetId: string, inactive: Identity, orphan: Identity;

function required(name: string) { const value = process.env[name]; if (!value) throw new Error(`${name} não configurada em .env.test.local.`); return value; }
function freshClient() { return createClient(url, anon, { auth: { autoRefreshToken: false, persistSession: false } }); }
async function login(identity: Pick<Identity, "email" | "password">) { const client = freshClient(); expect((await client.auth.signInWithPassword(identity)).error).toBeNull(); return client; }
async function createIdentity(role: Role) { const suffix = randomUUID(); const email = `QA_ORC_${role}_${suffix}@example.com`; const password = `Tmp-${randomUUID()}-A9!`; const { data, error } = await createQaUser(service, { email, password, email_confirm: true, user_metadata: { nome: `QA_ORC_${role}_${suffix}`, perfil: role, created_by: adminId } }); if (error || !data.user) throw error ?? new Error("Usuário QA_ORC não criado."); const identity = { id: data.user.id, email, password, role }; users.push(identity); return identity; }

describe("orçamentos: RLS, RPCs e auditoria", () => {
  beforeAll(async () => {
    if (process.env.SUPABASE_TEST_HOMOLOGATION !== ACK) throw new Error("Homologação fictícia não confirmada.");
    url = required("SUPABASE_TEST_URL"); anon = required("SUPABASE_TEST_ANON_KEY"); service = createClient(url, required("SUPABASE_TEST_SERVICE_ROLE_KEY"), { auth: { autoRefreshToken: false, persistSession: false } });
    const qaAdmin = await createQaAdmin(service, url, anon); admin = qaAdmin.session; adminId = qaAdmin.identity.id; users.push(qaAdmin.identity);
    const receptionIdentity = await createIdentity("recepcao"); const dentistAIdentity = await createIdentity("dentista"); const dentistBIdentity = await createIdentity("dentista"); inactive = await createIdentity("recepcao"); orphan = await createIdentity("recepcao"); dentistAId = dentistAIdentity.id; dentistBId = dentistBIdentity.id;
    reception = await login(receptionIdentity); dentistA = await login(dentistAIdentity); dentistB = await login(dentistBIdentity);
    expect((await admin.rpc("update_user_access", { p_usuario_id: inactive.id, p_perfil: null, p_status: "inativo" })).error).toBeNull();
    expect((await service.from("usuarios").delete().eq("id", orphan.id)).error).toBeNull();
    const { data: professionals } = await service.from("profissionais").select("id,usuario_id").in("usuario_id", [dentistAId, dentistBId]);
    professionalA = professionals?.find((item) => item.usuario_id === dentistAId)?.id ?? ""; professionalB = professionals?.find((item) => item.usuario_id === dentistBId)?.id ?? "";
    if (!professionalA || !professionalB) throw new Error("Profissionais QA_ORC ausentes.");
    const patient = await reception.rpc("create_patient", { p_nome: `QA_ORC_Paciente_${randomUUID()}`, p_data_nascimento: null, p_telefone_contato: null, p_documento_identificacao: null, p_alergias: null, p_intolerancias: null, p_medicamentos_em_uso: null });
    if (patient.error || !patient.data) throw patient.error ?? new Error("Paciente QA_ORC ausente."); patientId = (patient.data as { id: string }).id; patientIds.push(patientId);
  });

  afterAll(async () => {
    if (!service) return;
    if (budgetIds.length) { await service.from("auditoria").delete().in("entidade_id", budgetIds); const { data: items } = await service.from("orcamento_itens").select("id").in("orcamento_id", budgetIds); if (items?.length) await service.from("auditoria").delete().in("entidade_id", items.map((item) => item.id)); await service.from("orcamento_itens").delete().in("orcamento_id", budgetIds); await service.from("orcamentos").delete().in("id", budgetIds); }
    if (patientIds.length) { await service.from("auditoria").delete().in("entidade_id", patientIds); await service.from("paciente_alertas_clinicos").delete().in("paciente_id", patientIds); await service.from("pacientes").delete().in("id", patientIds); }
    if (users.length) await service.from("auditoria").delete().in("usuario_id", users.map((user) => user.id));
    for (const user of users.reverse()) { await service.from("profissionais").delete().eq("usuario_id", user.id); await service.from("usuarios").delete().eq("id", user.id); await service.auth.admin.deleteUser(user.id); }
  });

  it("permite criar rascunho, itens e envio somente pelas RPCs", async () => {
    const created = await reception.rpc("create_budget", { p_paciente_id: patientId, p_profissional_id: professionalA, p_validade_em: null, p_observacao_administrativa: "QA_ORC_observação" });
    expect(created.error).toBeNull(); budgetId = (created.data as { id: string }).id; budgetIds.push(budgetId);
    expect((await reception.rpc("add_budget_item", { p_orcamento_id: budgetId, p_descricao: "QA_ORC_Item", p_quantidade: 2, p_valor_unitario_centavos: 12345 })).error).toBeNull();
    expect((await reception.from("orcamentos").update({ status: "aprovado" }).eq("id", budgetId)).error).not.toBeNull();
    expect((await reception.from("orcamento_itens").delete().eq("orcamento_id", budgetId)).error).not.toBeNull();
    expect((await reception.rpc("set_budget_status", { p_orcamento_id: budgetId, p_status: "enviado" })).error).not.toBeNull();
    expect((await reception.rpc("update_budget", { p_orcamento_id: budgetId, p_paciente_id: patientId, p_profissional_id: professionalA, p_validade_em: new Date(Date.now() + 86400000).toISOString().slice(0, 10), p_observacao_administrativa: "QA_ORC_atualizado" })).error).toBeNull();
    expect((await reception.rpc("set_budget_status", { p_orcamento_id: budgetId, p_status: "enviado" })).error).toBeNull();
  });

  it("isola dentista por profissional e respeita aprovação/conversão", async () => {
    expect((await dentistA.from("orcamentos").select("id").eq("id", budgetId)).data).toHaveLength(1);
    expect((await dentistB.from("orcamentos").select("id").eq("id", budgetId)).data).toEqual([]);
    expect((await dentistB.rpc("set_budget_status", { p_orcamento_id: budgetId, p_status: "aprovado" })).error).not.toBeNull();
    expect((await dentistA.rpc("set_budget_status", { p_orcamento_id: budgetId, p_status: "aprovado" })).error).toBeNull();
    expect((await reception.rpc("update_budget", { p_orcamento_id: budgetId, p_paciente_id: patientId, p_profissional_id: professionalA, p_validade_em: null, p_observacao_administrativa: null })).error).not.toBeNull();
    expect((await dentistA.rpc("set_budget_status", { p_orcamento_id: budgetId, p_status: "convertido" })).error).toBeNull();
  });

  it("recusa aprovação de orçamento enviado já expirado", async () => {
    const created = await admin.rpc("create_budget", { p_paciente_id: patientId, p_profissional_id: professionalA, p_validade_em: new Date(Date.now() + 86400000).toISOString().slice(0, 10), p_observacao_administrativa: null });
    expect(created.error).toBeNull(); const expiredBudgetId = (created.data as { id: string }).id; budgetIds.push(expiredBudgetId);
    expect((await admin.rpc("add_budget_item", { p_orcamento_id: expiredBudgetId, p_descricao: "QA_ORC_Item_expirado", p_quantidade: 1, p_valor_unitario_centavos: 100 })).error).toBeNull();
    expect((await admin.rpc("set_budget_status", { p_orcamento_id: expiredBudgetId, p_status: "enviado" })).error).toBeNull();
    const pastDate = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
    expect((await service.from("orcamentos").update({ data_orcamento: pastDate, validade_em: pastDate }).eq("id", expiredBudgetId)).error).toBeNull();
    expect((await dentistA.rpc("set_budget_status", { p_orcamento_id: expiredBudgetId, p_status: "aprovado" })).error).not.toBeNull();
    // A tentativa e atomica: a RPC nega a aprovacao e preserva o status
    // gravado. A listagem server-side calcula `expirado` para esse caso.
    expect((await service.from("orcamentos").select("status").eq("id", expiredBudgetId).single()).data?.status).toBe("enviado");
  });

  it("nega usuário inativo/sem perfil e audita somente metadados", async () => {
    for (const identity of [inactive, orphan]) { const blocked = await login(identity); expect((await blocked.from("orcamentos").select("id")).data).toEqual([]); expect((await blocked.rpc("create_budget", { p_paciente_id: patientId, p_profissional_id: professionalA, p_validade_em: null, p_observacao_administrativa: null })).error).not.toBeNull(); }
    expect((await dentistA.rpc("register_budget_pdf_generation", { p_orcamento_id: budgetId })).error).toBeNull();
    const { data: audit } = await admin.from("auditoria").select("evento,dados").eq("entidade_id", budgetId); expect(audit?.some((item) => item.evento === "orcamento_pdf_gerado")).toBe(true); expect(JSON.stringify(audit)).not.toContain("QA_ORC_observação");
  });

  const candidateOnly = process.env.SUPABASE_TEST_ENVIRONMENT === "local" &&
    process.env.BUDGET_ATOMIC_LOCAL_CANDIDATE === "1";
  const candidate = it.skipIf(!candidateOnly);
  const item = (description: string, cents: number, quantity = 1, id?: string) => ({
    ...(id ? { id } : {}), descricao: description, quantidade: quantity, valorUnitarioCentavos: cents,
  });
  const request = (patch: Record<string, unknown> = {}) => ({
    p_request_id: randomUUID(), p_orcamento_id: null, p_expected_updated_at: null,
    p_paciente_id: patientId, p_profissional_id: professionalA, p_validade_em: null,
    p_observacao_administrativa: null, p_itens: [item("QA_ORC_atômico", 2500)],
    p_status: "rascunho", ...patch,
  });
  async function createAtomic(patch: Record<string, unknown> = {}) {
    const params = request(patch);
    const result = await reception.rpc("save_budget_atomic", params);
    expect(result.error).toBeNull();
    expect(typeof result.data).toBe("string");
    const id = result.data as string;
    budgetIds.push(id);
    return { id, params };
  }
  async function snapshot(id: string) {
    const head = await reception.from("orcamentos").select("id,updated_at,total_centavos,status").eq("id", id).single();
    const items = await reception.from("orcamento_itens").select("id,descricao,quantidade,valor_unitario_centavos,ativo").eq("orcamento_id", id).eq("ativo", true).order("id");
    expect(head.error).toBeNull(); expect(items.error).toBeNull();
    return { head: head.data!, items: items.data! };
  }
  async function countBudgets() {
    const result = await reception.from("orcamentos").select("id", { count: "exact", head: true }).eq("paciente_id", patientId);
    expect(result.error).toBeNull(); return result.count;
  }

  candidate("grava cabeçalho, itens e total em uma transação", async () => {
    const { id } = await createAtomic({ p_itens: [item("QA_ORC_A", 2500, 2), item("QA_ORC_B", 1500)] });
    const current = await snapshot(id);
    expect(current.head.total_centavos).toBe(6500);
    expect(current.items).toHaveLength(2);
  });

  candidate("faz rollback de cabeçalho, itens e auditoria quando a transição final falha", async () => {
    const before = await countBudgets();
    const auditBefore = await admin.from("auditoria").select("id", { count: "exact", head: true }).eq("evento", "orcamento_criado");
    expect(auditBefore.error).toBeNull();
    const result = await reception.rpc("save_budget_atomic", request({
      p_status: "enviado", p_validade_em: new Date(Date.now() + 86400000).toISOString().slice(0, 10), p_itens: [item("QA_ORC_zero", 0)],
    }));
    expect(result.error).not.toBeNull();
    expect(await countBudgets()).toBe(before);
    const auditAfter = await admin.from("auditoria").select("id", { count: "exact", head: true }).eq("evento", "orcamento_criado");
    expect(auditAfter.error).toBeNull(); expect(auditAfter.count).toBe(auditBefore.count);
  });

  candidate("repetição simultânea da mesma solicitação não duplica orçamento", async () => {
    const before = await countBudgets();
    const params = request();
    const [first, second] = await Promise.all([reception.rpc("save_budget_atomic", params), reception.rpc("save_budget_atomic", params)]);
    expect(first.error).toBeNull(); expect(second.error).toBeNull();
    expect(first.data).toBe(second.data); budgetIds.push(first.data as string);
    expect(await countBudgets()).toBe((before ?? 0) + 1);
    const changed = await reception.rpc("save_budget_atomic", { ...params, p_itens: [item("QA_ORC_divergente", 99)] });
    expect(changed.error).not.toBeNull();
  });

  candidate("recusa edições concorrentes desatualizadas sem sobrescrever dados", async () => {
    const { id } = await createAtomic();
    const current = await snapshot(id);
    const args = { p_orcamento_id: id, p_expected_updated_at: current.head.updated_at };
    const [first, second] = await Promise.all([
      reception.rpc("save_budget_atomic", request({ ...args, p_itens: [item("QA_ORC_primeiro", 1000, 1, current.items[0].id)] })),
      reception.rpc("save_budget_atomic", request({ ...args, p_itens: [item("QA_ORC_segundo", 2000, 1, current.items[0].id)] })),
    ]);
    expect([first, second].filter(r => r.error === null)).toHaveLength(1);
    expect([first, second].filter(r => r.error?.code === "40001")).toHaveLength(1);
    expect((await snapshot(id)).items).toHaveLength(1);
  });

  candidate("recusa IDs repetidos, itens de outro orçamento e omissão de itens", async () => {
    const { id } = await createAtomic({ p_itens: [item("QA_ORC_X", 200), item("QA_ORC_Y", 400)] });
    const other = await createAtomic();
    const current = await snapshot(id);
    const unrelated = await snapshot(other.id);
    const args = { p_orcamento_id: id, p_expected_updated_at: current.head.updated_at };
    for (const items of [
      [item("QA_ORC_dup", 100, 1, current.items[0].id), item("QA_ORC_dup", 100, 1, current.items[0].id)],
      [item("QA_ORC_outro", 100, 1, unrelated.items[0].id)],
      [item("QA_ORC_omitido", 100, 1, current.items[0].id)],
    ]) expect((await reception.rpc("save_budget_atomic", request({ ...args, p_itens: items }))).error).not.toBeNull();
    expect(await snapshot(id)).toEqual(current);
  });

  candidate("recusa total fora do inteiro do banco, formato inválido e status nulo", async () => {
    const before = await countBudgets();
    for (const patch of [
      { p_itens: [item("QA_ORC_overflow", 100000000, 999)] },
      { p_itens: { descricao: "QA_ORC inválido" } },
      { p_itens: [{ descricao: 123, quantidade: 1, valorUnitarioCentavos: 100 }] },
      { p_status: null },
    ]) expect((await reception.rpc("save_budget_atomic", request(patch))).error).not.toBeNull();
    expect(await countBudgets()).toBe(before);
  });

  candidate("mantém autorização por profissional e impede reatribuição pela RPC legada", async () => {
    const { id } = await createAtomic();
    const current = await snapshot(id);
    const args = request({ p_orcamento_id: id, p_expected_updated_at: current.head.updated_at, p_itens: [item("QA_ORC_edicao", 100, 1, current.items[0].id)] });
    expect((await dentistB.rpc("save_budget_atomic", { ...args, p_profissional_id: professionalB })).error?.code).toBe("42501");
    expect((await dentistA.rpc("save_budget_atomic", { ...args, p_profissional_id: professionalB })).error?.code).toBe("42501");
    expect((await dentistA.rpc("update_budget", { p_orcamento_id: id, p_paciente_id: patientId, p_profissional_id: professionalB, p_validade_em: null, p_observacao_administrativa: null })).error?.code).toBe("42501");
    expect(await snapshot(id)).toEqual(current);
  });

  candidate("nega execução anônima, service role sem sessão e usuários inativos", async () => {
    const before = await countBudgets();
    const params = request();
    expect((await freshClient().rpc("save_budget_atomic", params)).error).not.toBeNull();
    expect((await service.rpc("save_budget_atomic", params)).error).not.toBeNull();
    for (const identity of [inactive, orphan]) {
      const blocked = await login(identity);
      expect((await blocked.rpc("save_budget_atomic", params)).error).not.toBeNull();
    }
    expect(await countBudgets()).toBe(before);
  });

  candidate("serializa edição atômica e RPC legada sem deadlock nem divergência de total", async () => {
    for (let round = 0; round < 5; round++) {
      const { id } = await createAtomic();
      const before = await snapshot(id);
      const itemId = before.items[0].id;
      const [atomic, legacy] = await Promise.all([
        reception.rpc("save_budget_atomic", request({
          p_orcamento_id: id, p_expected_updated_at: before.head.updated_at,
          p_itens: [item("QA_ORC_atômico concorrente", 1400, 2, itemId)],
        })),
        reception.rpc("update_budget_item", { p_item_id: itemId, p_descricao: "QA_ORC_legado concorrente", p_quantidade: 3, p_valor_unitario_centavos: 1100 }),
      ]);
      expect(legacy.error).toBeNull();
      if (atomic.error) expect(atomic.error.code).toBe("40001");
      const after = await snapshot(id);
      expect(after.items).toHaveLength(1);
      expect(after.head.total_centavos).toBe(after.items.reduce((total, row) => total + row.quantidade * row.valor_unitario_centavos, 0));
      expect([2800, 3300]).toContain(after.head.total_centavos);
    }
  });

  candidate("remove e reduz itens antes de adicionar novos sem overflow intermediário", async () => {
    const { id } = await createAtomic({ p_itens: [item("QA_ORC_grande", 100000000, 20), item("QA_ORC_pequeno", 1000)] });
    const before = await snapshot(id);
    const large = before.items.find(row => row.quantidade === 20)!;
    const small = before.items.find(row => row.quantidade === 1)!;
    const saved = await reception.rpc("save_budget_atomic", request({
      p_orcamento_id: id, p_expected_updated_at: before.head.updated_at,
      p_itens: [item("QA_ORC_novo", 100000000, 20), { id: large.id, removed: true }, item("QA_ORC_reduzido", 500, 1, small.id)],
    }));
    expect(saved.error).toBeNull();
    const after = await snapshot(id);
    expect(after.items).toHaveLength(2);
    expect(after.head.total_centavos).toBe(2000000500);
  });

  candidate("repetição confirmada não modifica a versão nem cria auditoria adicional", async () => {
    const { id, params } = await createAtomic();
    const before = await snapshot(id);
    const prior = await admin.from("auditoria").select("id", { count: "exact", head: true }).eq("entidade_id", id);
    expect(prior.error).toBeNull();
    const retry = await reception.rpc("save_budget_atomic", params);
    expect(retry.error).toBeNull(); expect(retry.data).toBe(id);
    expect(await snapshot(id)).toEqual(before);
    const after = await admin.from("auditoria").select("id", { count: "exact", head: true }).eq("entidade_id", id);
    expect(after.error).toBeNull(); expect(after.count).toBe(prior.count);
  });

  candidate("recepção lê o orçamento com itens sem acesso ao perfil de outro usuário", async () => {
    const { id } = await createAtomic();
    const profile = await reception.from("usuarios").select("id").eq("id", dentistAId);
    expect(profile.error).toBeNull();
    expect(profile.data).toEqual([]);
    const loaded = await reception.from("orcamentos")
      .select("id,profissional_id,updated_at,profissionais(usuarios(nome)),orcamento_itens(id,ativo)")
      .eq("id", id).eq("orcamento_itens.ativo", true).single();
    expect(loaded.error).toBeNull();
    expect(loaded.data?.id).toBe(id);
    expect(loaded.data?.orcamento_itens).toHaveLength(1);
    const catalog = await reception.rpc("list_active_professionals");
    expect(catalog.error).toBeNull();
    expect(catalog.data?.some((p: { id: string; nome: string }) => p.id === professionalA && Boolean(p.nome))).toBe(true);
  });

});
