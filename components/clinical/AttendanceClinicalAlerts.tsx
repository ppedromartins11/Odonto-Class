import { AlertTriangle } from "lucide-react";
import type { PatientClinicalAlerts } from "@/lib/patients/types";

export function AttendanceClinicalAlerts({ alerts }: { alerts: PatientClinicalAlerts | null | undefined }) {
  const entries = alerts ? [
    { label: "Alergias", value: alerts.alergias },
    { label: "Intolerâncias", value: alerts.intolerancias },
    { label: "Medicamentos em uso", value: alerts.medicamentos_em_uso },
  ].filter(({ value }) => Boolean(value?.trim())) : [];
  const message = alerts === undefined
    ? "Não foi possível carregar os alertas clínicos. Confirme as informações com o paciente antes de prosseguir."
    : alerts === null
      ? "Informações clínicas ainda não registradas. Confirme com o paciente."
      : "Nenhum alerta informado no cadastro. Confirme com o paciente quando necessário.";
  return (
    <section aria-labelledby="attendance-alerts-title" className="rounded-lg border border-amber-300 bg-amber-50 p-4 text-amber-900">
      <h2 id="attendance-alerts-title" className="flex items-center gap-2 text-sm font-semibold">
        <AlertTriangle aria-hidden="true" className="h-5 w-5 shrink-0" /> Informações clínicas importantes
      </h2>
      {entries.length > 0 ? (
        <dl className="mt-3 grid gap-3 text-sm sm:grid-cols-3">
          {entries.map(({ label, value }) => <div key={label} className="min-w-0"><dt className="font-semibold">{label}</dt><dd className="mt-1 whitespace-pre-wrap break-words">{value}</dd></div>)}
        </dl>
      ) : <p className="mt-2 text-sm" role={alerts === undefined ? "alert" : undefined}>{message}</p>}
    </section>
  );
}
