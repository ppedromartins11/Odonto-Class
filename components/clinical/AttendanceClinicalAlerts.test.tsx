import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { AttendanceClinicalAlerts } from "./AttendanceClinicalAlerts";
import type { PatientClinicalAlerts } from "@/lib/patients/types";

const empty: PatientClinicalAlerts = {
  paciente_id: "test", alergias: null, intolerancias: null, medicamentos_em_uso: null,
  updated_at: "2026-12-10T00:00:00Z", updated_by: "test",
};
describe("alertas clínicos durante o atendimento", () => {
  it("exibe os três tipos de alerta antes da evolução", () => {
    const html = renderToStaticMarkup(<AttendanceClinicalAlerts alerts={{ ...empty, alergias: "Látex", intolerancias: "Exemplo", medicamentos_em_uso: "Medicação de teste" }} />);
    expect(html).toContain("Látex");
    expect(html).toContain("Intolerâncias");
    expect(html).toContain("Medicação de teste");
  });
  it("distingue cadastro vazio, não registrado e falha de leitura", () => {
    expect(renderToStaticMarkup(<AttendanceClinicalAlerts alerts={empty} />)).toContain("Nenhum alerta informado");
    expect(renderToStaticMarkup(<AttendanceClinicalAlerts alerts={null} />)).toContain("não registradas");
    expect(renderToStaticMarkup(<AttendanceClinicalAlerts alerts={undefined} />)).toContain("Não foi possível carregar");
  });
});
