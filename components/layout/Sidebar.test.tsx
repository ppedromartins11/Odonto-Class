import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("next/navigation", () => ({ usePathname: () => "/agenda" }));
vi.mock("@/lib/config/clinic", () => ({ CLINIC_NAME: "Odonto Class", CLINIC_TAGLINE: "Clínica" }));
vi.mock("./UserMenu", () => ({ UserMenu: () => <span>Usuário</span> }));
vi.mock("@/components/brand/BrandLogo", () => ({
  BrandLogo: () => <span aria-hidden="true">Marca</span>,
}));

import { Sidebar, visibleNavigation, isCurrentPath } from "./Sidebar";
import { Header } from "./Header";

const usuario = {
  id: "11111111-1111-4111-8111-111111111111",
  nome: "Usuário de teste",
  perfil: "recepcao",
} as Parameters<typeof Sidebar>[0]["usuario"];

describe("navegação móvel de módulos", () => {
  it("remove toda a barra inferior e preserva o menu lateral do desktop", () => {
    const html = renderToStaticMarkup(
      <Sidebar usuario={usuario} collapsed={false} onToggleCollapsed={() => {}} menuOpen={false} onMenuOpenChange={() => {}} />
    );
    expect(html).toContain("Navegação principal");
    expect(html).toContain("Agenda");
    expect(html).toContain("Retornos");
    expect(html).not.toContain("Navegação móvel");
    expect(html).not.toContain("mobile-menu-trigger");
    expect(html).not.toContain('role="dialog"');
  });

  it("mantém o acesso aos módulos pelo hambúrguer do cabeçalho", () => {
    const html = renderToStaticMarkup(
      <Header usuario={usuario} menuOpen={false} onMenuOpenChange={() => {}} />
    );
    expect(html).toContain('aria-label="Abrir menu de módulos"');
    expect(html).toContain('aria-controls="mobile-navigation-panel"');
    expect(html).toContain('aria-expanded="false"');
  });

  it("lista módulos autorizados no painel e identifica a página ativa", () => {
    const html = renderToStaticMarkup(
      <Sidebar usuario={usuario} collapsed={false} onToggleCollapsed={() => {}} menuOpen onMenuOpenChange={() => {}} />
    );
    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-modal="true"');
    expect(html).toContain("Menu de módulos");
    expect(html).toContain("Financeiro");
    expect(html).toContain("Esterilização");
    expect(html).not.toContain(">Usuários</span>");
    expect(html).toContain('aria-current="page"');
  });
});

describe("navegação agrupada e compacta", () => {
  it("preserva todas as 13 rotas e restringe as duas administrativas", () => {
    const admin = visibleNavigation("administrador");
    expect(admin.map(g => g.label)).toEqual(["Principal", "Clínica", "Operação", "Gestão"]);
    expect(admin.flatMap(g => g.items).map(i => i.href)).toEqual([
      "/dashboard", "/agenda", "/pacientes", "/retornos", "/tarefas",
      "/documentos", "/servicos", "/estoque", "/validade", "/esterilizacao",
      "/orcamentos", "/financeiro", "/usuarios",
    ]);
    for (const role of ["dentista", "recepcao"] as const) {
      const routes = visibleNavigation(role).flatMap(g => g.items).map(i => i.href);
      expect(routes).toHaveLength(11);
      expect(routes).not.toContain("/servicos");
      expect(routes).not.toContain("/usuarios");
    }
  });
  it("preserva nomes acessíveis em modo compacto e distingue rotas internas", () => {
    expect(isCurrentPath("/financeiro/recebiveis/novo", "/financeiro")).toBe(true);
    expect(isCurrentPath("/financeiros", "/financeiro")).toBe(false);
    const html = renderToStaticMarkup(<Sidebar usuario={usuario} collapsed onToggleCollapsed={() => {}} menuOpen={false} onMenuOpenChange={() => {}} />);
    expect(html).toContain('aria-label="Expandir menu lateral"');
    expect(html).toContain('aria-label="Agenda"');
    expect(html).toContain('aria-current="page"');
    expect(html).not.toContain("Navegação móvel");
  });
});

describe("ajuda permanente", () => {
  it("oferece ajuda em desktop e no drawer para todos os perfis", () => {
    for (const perfil of ["administrador", "dentista", "recepcao"] as const) {
      const html = renderToStaticMarkup(<Sidebar usuario={{ ...usuario, perfil }} collapsed onToggleCollapsed={() => {}} menuOpen onMenuOpenChange={() => {}} />);
      expect(html.match(/href="\/ajuda"/g)).toHaveLength(2);
      expect(html).toContain('aria-label="Ajuda"');
    }
  });
});
