import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { UsuarioAtual } from "@/lib/auth/session";
import { Sidebar, isCurrentPath, visibleNavigation } from "./Sidebar";

vi.mock("next/navigation", () => ({ usePathname: () => "/financeiro/recebiveis/novo" }));
vi.mock("./Header", () => ({ Header: () => null }));

const usuario: UsuarioAtual = {
  id: "00000000-0000-4000-8000-000000000001",
  nome: "Usuário fictício",
  email: "exemplo@invalid.test",
  perfil: "administrador",
  status: "ativo",
};

describe("navegação lateral", () => {
  it("mantém as rotas existentes e restringe os módulos administrativos no menu", () => {
    const admin = visibleNavigation("administrador").flatMap((group) => group.items.map((item) => item.href));
    const dentist = visibleNavigation("dentista").flatMap((group) => group.items.map((item) => item.href));

    expect(admin).toEqual([
      "/dashboard", "/agenda", "/pacientes", "/retornos", "/tarefas",
      "/documentos", "/servicos", "/orcamentos", "/estoque", "/validade", "/esterilizacao",
      "/financeiro", "/usuarios",
    ]);
    expect(dentist).not.toContain("/servicos");
    expect(dentist).not.toContain("/usuarios");
    expect(visibleNavigation("recepcao").flatMap((group) => group.items.map((item) => item.href))).toEqual(dentist);
  });

  it("marca páginas internas sem confundir prefixos de rota", () => {
    expect(isCurrentPath("/financeiro/recebiveis/novo", "/financeiro")).toBe(true);
    expect(isCurrentPath("/financeiros", "/financeiro")).toBe(false);
    const html = renderToStaticMarkup(<Sidebar usuario={usuario} collapsed={false} onToggleCollapsed={() => {}} />);
    expect(html).toMatch(/<a[^>]*aria-current="page"[^>]*href="\/financeiro"/);
  });

  it("expõe nomes acessíveis no modo compacto e omite destinos restritos", () => {
    const html = renderToStaticMarkup(<Sidebar usuario={{ ...usuario, perfil: "dentista" }} collapsed onToggleCollapsed={() => {}} />);
    expect(html).toContain('aria-label="Financeiro"');
    expect(html).not.toContain('href="/servicos"');
    expect(html).not.toContain('href="/usuarios"');
    expect(html).toContain('aria-label="Mais módulos, incluindo a página atual"');
  });
});
