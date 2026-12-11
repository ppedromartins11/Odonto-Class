import { randomUUID } from "node:crypto";
import { WorkflowTip } from "../../../../components/help/WorkflowTip";
import { requireUser } from "@/lib/auth/session";
import { listActiveProfessionals } from "@/lib/agenda/queries";
import { getPatient } from "@/lib/patients/queries";
import { isValidUuid } from "@/lib/patients/validation";
import { BudgetEditor } from "../BudgetEditor";

export default async function NewBudgetPage({ searchParams }: { searchParams: Promise<{ paciente?: string }> }) {
  await requireUser(); const { paciente } = await searchParams; const [patient, professionals] = await Promise.all([paciente && isValidUuid(paciente) ? getPatient(paciente) : Promise.resolve(null), listActiveProfessionals()]);
  return <div className="mx-auto max-w-4xl space-y-5"><div><h1 className="text-2xl font-medium">Novo orçamento</h1><p className="mt-1 text-sm text-muted-foreground">Crie um rascunho ou envie uma proposta comercial ao paciente.</p></div><WorkflowTip><p>Inclua os procedimentos, quantidades e valores unitários. Confira o total; salve como rascunho se precisar revisar ou marque como enviado quando a proposta estiver pronta. A mudança de status não envia uma mensagem automaticamente.</p></WorkflowTip>
      <BudgetEditor requestId={randomUUID()} patient={patient} professionals={professionals}/></div>;
}
