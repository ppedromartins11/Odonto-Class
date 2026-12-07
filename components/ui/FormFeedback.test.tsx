import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { FieldError, FormFeedback, SubmissionFeedback } from "./FormFeedback";

describe("feedback de formulário", () => {
  it("associa a mensagem de campo a um identificador estável", () => {
    expect(renderToStaticMarkup(<FieldError id="nome-error" message="Informe o nome." />)).toContain('id="nome-error"');
    expect(renderToStaticMarkup(<FieldError id="nome-error" />)).toBe("");
  });
  it("anuncia erros e estados informativos com semântica apropriada", () => {
    expect(renderToStaticMarkup(<FormFeedback message="Revise os dados." />)).toContain('role="alert"');
    expect(renderToStaticMarkup(<FormFeedback tone="info" message="Selecione um paciente." />)).toContain('role="status"');
  });
  it("não exibe resultado antigo enquanto salva", () => {
    const html = renderToStaticMarkup(<SubmissionFeedback pending error="Erro anterior" successMessage="Sucesso anterior" />);
    expect(html).toContain("Salvando");
    expect(html).not.toContain("Erro anterior");
    expect(html).not.toContain("Sucesso anterior");
  });
  it("dá precedência a erro sobre sucesso e não inventa confirmação", () => {
    expect(renderToStaticMarkup(<SubmissionFeedback pending={false} error="Falhou" successMessage="Sucesso" />)).not.toContain("Sucesso");
    expect(renderToStaticMarkup(<SubmissionFeedback pending={false} />)).toBe("");
  });
});
