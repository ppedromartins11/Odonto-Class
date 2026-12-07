import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { QuickActions, dashboardActions, patientActions } from "./QuickActions";

const patient = "11111111-1111-4111-8111-111111111111";

describe("atalhos de trabalho", () => {
  it("prioriza agenda própria e consulta de ficha para dentistas, sem ações administrativas", () => {
    expect(dashboardActions("dentista").map(action => action.href)).toEqual([
      "/agenda", "/pacientes", "/orcamentos/novo", "/documentos/novo",
    ]);
  });

  it("prioriza agendamento, cadastro e pagamento para administração e recepção", () => {
    for (const role of ["administrador", "recepcao"] as const) {
      expect(dashboardActions(role).map(action => action.href)).toEqual([
        "/agenda/novo", "/pacientes/novo", "/orcamentos/novo", "/financeiro/novo",
      ]);
    }
  });

  it("preserva o contexto do paciente e não permite atalho de pagamento ao dentista", () => {
    const actions = patientActions("dentista", patient, true);
    expect(actions.map(action => action.href)).toEqual([
      `/orcamentos/novo?paciente=${patient}`,
      `/pacientes/${patient}?aba=retornos`,
    ]);
    expect(patientActions("recepcao", patient, true).map(action => action.href))
      .toContain(`/financeiro/novo?paciente=${patient}`);
  });

  it("oculta atalhos de operação para paciente inativo", () => {
    for (const role of ["administrador", "recepcao", "dentista"] as const) {
      expect(patientActions(role, patient, false)).toEqual([]);
    }
  });

  it("renderiza destinos reais, textos visíveis e uma região com título", () => {
    const html = renderToStaticMarkup(<QuickActions title="Ações rápidas" description="Atividades do dia" headingId="test-actions" actions={dashboardActions("recepcao")} />);
    expect(html).toContain('aria-labelledby="test-actions"');
    expect(html).toContain('href="/agenda/novo"');
    expect(html).toContain('href="/financeiro/novo"');
    expect(html).toContain("Cadastrar paciente");
    expect(renderToStaticMarkup(<QuickActions title="Ações" description="" headingId="empty-actions" actions={[]} />)).toBe("");
  });
});
