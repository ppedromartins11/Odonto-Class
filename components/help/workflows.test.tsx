import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { guidesForRole } from "./workflows";
import { WorkflowTip } from "./WorkflowTip";
import { WelcomeGuide } from "./WelcomeGuide";

describe("orientação de uso", () => {
  it("não apresenta cadastro de usuários ou registro de pagamentos ao dentista", () => {
    const guides = guidesForRole("dentista");
    expect(guides.map(g => g.href)).not.toContain("/usuarios");
    expect(guides.map(g => g.href)).not.toContain("/financeiro/novo");
    expect(guides.map(g => g.href)).not.toContain("/agenda/novo");
    expect(guides[0].id).toBe("atendimento");
  });
  it("apresenta tarefas administrativas somente a quem possui o perfil", () => {
    expect(guidesForRole("administrador").map(g => g.href)).toContain("/usuarios");
    expect(guidesForRole("recepcao").map(g => g.href)).not.toContain("/usuarios");
    expect(guidesForRole("recepcao").map(g => g.href)).toContain("/financeiro/novo");
    expect(guidesForRole("recepcao").find(g => g.id === "documentos")?.title).toBe("Preparar declarações");
  });
  it("mantém instruções completas e destinos internos sem dados pessoais", () => {
    for (const role of ["administrador", "recepcao", "dentista"] as const) {
      const guides = guidesForRole(role);
      expect(new Set(guides.map(g => g.id)).size).toBe(guides.length);
      for (const guide of guides) {
        expect(guide.href).toMatch(/^\/[a-z]+(?:\/[a-z]+)*$/);
        expect(guide.steps.length).toBeGreaterThanOrEqual(3);
      }
    }
  });
  it("apresenta ajuda contextual recolhida por padrão", () => {
    const html = renderToStaticMarkup(<WorkflowTip>Revise os dados.</WorkflowTip>);
    expect(html).toContain("<details");
    expect(html).not.toContain("<details open");
    expect(html).toContain("Como preencher esta tela?");
    expect(html).toContain("Revise os dados.");
  });
  it("não exibe onboarding antes da leitura da preferência no navegador", () => {
    expect(renderToStaticMarkup(<WelcomeGuide userId="ficticio" role="recepcao" />)).toBe("");
  });
});
