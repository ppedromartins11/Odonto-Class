"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Boxes, CalendarDays, CheckSquare, ChevronDown, ChevronLeft, ChevronRight,
  ClipboardList, DollarSign, FileText, LayoutDashboard, Menu, RotateCcw,
  ShieldCheck, Users, Wrench, X, RefreshCw, UserCog,
} from "lucide-react";
import { BrandLogo } from "@/components/brand/BrandLogo";
import { CLINIC_NAME, CLINIC_TAGLINE } from "@/lib/config/clinic";
import type { UsuarioAtual } from "@/lib/auth/session";
import { Header } from "./Header";

const NAV_GROUPS = [
  { id: "principal", label: "Principal", items: [
    { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
    { href: "/agenda", label: "Agenda", icon: CalendarDays },
    { href: "/pacientes", label: "Pacientes", icon: Users },
    { href: "/retornos", label: "Retornos", icon: RotateCcw },
    { href: "/tarefas", label: "Tarefas", icon: CheckSquare },
  ] },
  { id: "clinica", label: "Clínica", items: [
    { href: "/documentos", label: "Documentos", icon: FileText },
    { href: "/servicos", label: "Serviços", icon: Wrench, adminOnly: true },
    { href: "/orcamentos", label: "Orçamentos", icon: ClipboardList },
    { href: "/estoque", label: "Estoque", icon: Boxes },
    { href: "/validade", label: "Validade e lotes", icon: ShieldCheck },
    { href: "/esterilizacao", label: "Esterilização", icon: RefreshCw },
  ] },
  { id: "gestao", label: "Gestão", items: [
    { href: "/financeiro", label: "Financeiro", icon: DollarSign },
    { href: "/usuarios", label: "Usuários", icon: UserCog, adminOnly: true },
  ] },
] as const;
const MOBILE_PRIMARY = ["/dashboard", "/agenda", "/pacientes", "/retornos"];
const STORAGE_KEY = "odonto-class-sidebar-collapsed";

export function isCurrentPath(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function visibleNavigation(perfil: UsuarioAtual["perfil"]) {
  return NAV_GROUPS.map((group) => ({
    ...group,
    items: group.items.filter((item) => !("adminOnly" in item && item.adminOnly && perfil !== "administrador")),
  }));
}

type NavigationGroup = ReturnType<typeof visibleNavigation>[number];
type NavigationItem = NavigationGroup["items"][number];

export function AppChrome({ usuario, children }: { usuario: UsuarioAtual; children: React.ReactNode }) {
  const [collapsed, setCollapsed] = useState(false);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      try {
        if (window.localStorage.getItem(STORAGE_KEY) === "true") setCollapsed(true);
      } catch { /* Storage is optional. */ }
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);

  function toggleCollapsed() {
    setCollapsed((current) => {
      const next = !current;
      try { window.localStorage.setItem(STORAGE_KEY, String(next)); } catch { /* Storage is optional. */ }
      return next;
    });
  }

  return (
    <div className="app-shell" data-sidebar-collapsed={collapsed}>
      <a href="#main-content" className="skip-link">Pular para o conteúdo principal</a>
      <Sidebar usuario={usuario} collapsed={collapsed} onToggleCollapsed={toggleCollapsed} />
      <Header usuario={usuario} />
      <main id="main-content" tabIndex={-1} className="app-shell__main h-[calc(100dvh-4rem-env(safe-area-inset-bottom))] overflow-y-auto overscroll-y-contain bg-background pt-14 outline-none md:h-auto md:min-h-screen md:overflow-visible">
        <div className="p-3 sm:p-6">{children}</div>
      </main>
    </div>
  );
}

function NavigationLink({ item, active, compact, onNavigate, onShowTooltip, onHideTooltip }: {
  item: NavigationItem;
  active: boolean;
  compact: boolean;
  onNavigate?: () => void;
  onShowTooltip?: (element: HTMLElement, label: string) => void;
  onHideTooltip?: () => void;
}) {
  const Icon = item.icon;
  return (
    <Link
      href={item.href}
      aria-current={active ? "page" : undefined}
      aria-label={compact ? item.label : undefined}
      onClick={onNavigate}
      onFocus={(event) => onShowTooltip?.(event.currentTarget, item.label)}
      onBlur={onHideTooltip}
      onMouseEnter={(event) => onShowTooltip?.(event.currentTarget, item.label)}
      onMouseLeave={onHideTooltip}
      className={`sidebar-link group relative flex min-h-11 min-w-0 items-center gap-3 rounded-lg px-3 text-sm transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset ${active ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground" : "text-muted-foreground hover:bg-secondary hover:text-sidebar-foreground"}`}
    >
      <span aria-hidden="true" className={`absolute bottom-2 left-0 top-2 w-1 rounded-r-full bg-primary transition-transform duration-200 motion-reduce:transition-none ${active ? "scale-y-100" : "scale-y-0"}`} />
      <Icon aria-hidden="true" className={`h-[18px] w-[18px] shrink-0 transition-colors duration-200 motion-reduce:transition-none ${active ? "text-primary" : ""}`} />
      <span className="sidebar-link__label min-w-0 truncate">{item.label}</span>
    </Link>
  );
}

export function Sidebar({ usuario, collapsed, onToggleCollapsed }: {
  usuario: UsuarioAtual;
  collapsed: boolean;
  onToggleCollapsed: () => void;
}) {
  const pathname = usePathname();
  const groups = visibleNavigation(usuario.perfil);
  const allItems = groups.flatMap((group) => group.items);
  const mobileItems = allItems.filter((item) => MOBILE_PRIMARY.includes(item.href));
  const moreIsActive = allItems.some((item) => !MOBILE_PRIMARY.includes(item.href) && isCurrentPath(pathname, item.href));
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({ principal: true, clinica: true, gestao: true });
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [tooltip, setTooltip] = useState<{ label: string; top: number } | null>(null);
  const drawerRef = useRef<HTMLElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const moreRef = useRef<HTMLButtonElement>(null);
  const previousPath = useRef(pathname);

  useEffect(() => {
    if (pathname === previousPath.current) return;
    previousPath.current = pathname;
    const frame = window.requestAnimationFrame(() => {
      setDrawerOpen(false);
      const activeGroup = visibleNavigation(usuario.perfil).find((group) => group.items.some((item) => isCurrentPath(pathname, item.href)));
      if (activeGroup) setOpenGroups((current) => ({ ...current, [activeGroup.id]: true }));
    });
    return () => window.cancelAnimationFrame(frame);
  }, [pathname, usuario.perfil]);

  useEffect(() => {
    if (!drawerOpen) return;
    const previousOverflow = document.body.style.overflow;
    const main = document.getElementById("main-content");
    const previousMainOverflow = main?.style.overflow;
    document.body.style.overflow = "hidden";
    if (main) main.style.overflow = "hidden";
    const focusFrame = window.requestAnimationFrame(() => closeRef.current?.focus());
    const desktopQuery = window.matchMedia("(min-width: 48rem)");
    function closeOnDesktop() {
      if (!desktopQuery.matches) return;
      setDrawerOpen(false);
      document.querySelector<HTMLElement>("#main-content")?.focus();
    }
    desktopQuery.addEventListener("change", closeOnDesktop);
    const breakpointFrame = window.requestAnimationFrame(closeOnDesktop);
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        setDrawerOpen(false);
        moreRef.current?.focus();
      }
      if (event.key !== "Tab" || !drawerRef.current) return;
      const focusable = Array.from(drawerRef.current.querySelectorAll<HTMLElement>('a[href], button:not([disabled])'));
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (!drawerRef.current.contains(document.activeElement)) { event.preventDefault(); (event.shiftKey ? last : first).focus(); }
      else if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => {
      window.cancelAnimationFrame(focusFrame);
      window.cancelAnimationFrame(breakpointFrame);
      desktopQuery.removeEventListener("change", closeOnDesktop);
      document.body.style.overflow = previousOverflow;
      if (main) main.style.overflow = previousMainOverflow ?? "";
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [drawerOpen]);

  function showTooltip(element: HTMLElement, label: string) {
    if (!collapsed) return;
    const bounds = element.getBoundingClientRect();
    setTooltip({ label, top: bounds.top + bounds.height / 2 });
  }

  function closeDrawer(restoreFocus = false) {
    setDrawerOpen(false);
    if (restoreFocus) moreRef.current?.focus();
  }

  return (
    <>
      <aside className="app-shell__sidebar fixed inset-x-0 bottom-0 z-30 flex h-[calc(4rem+env(safe-area-inset-bottom))] flex-col border-t border-sidebar-border bg-sidebar pb-[env(safe-area-inset-bottom)] md:inset-y-0 md:left-0 md:h-dvh md:border-r md:border-t-0 md:pb-0">
        <div className="hidden min-h-20 items-center border-b border-sidebar-border px-3 md:flex">
          <Link href="/dashboard" aria-label={`${CLINIC_NAME} — ir ao Dashboard`} className="sidebar-brand__link flex min-w-0 flex-1 items-center gap-2.5 rounded-lg p-1.5 hover:bg-secondary/60">
            <BrandLogo variant="mark" className="w-10 shrink-0" priority />
            <span className="sidebar-brand__text min-w-0">
              <span className="block truncate text-sm font-semibold tracking-tight text-sidebar-foreground">{CLINIC_NAME}</span>
              <span className="block truncate text-[10px] text-muted-foreground">{CLINIC_TAGLINE}</span>
            </span>
          </Link>
        </div>

        <nav aria-label="Navegação principal" className="sidebar-desktop-nav hidden flex-1 overflow-y-auto overflow-x-hidden px-2 py-4 md:block" onScroll={(event) => {
          const focused = document.activeElement;
          if (collapsed && focused instanceof HTMLElement && event.currentTarget.contains(focused) && focused.matches("a[aria-label]")) {
            showTooltip(focused, focused.getAttribute("aria-label") ?? "");
          } else setTooltip(null);
        }}>
          {groups.map((group) => {
            const expanded = openGroups[group.id];
            return (
              <section key={group.id} aria-label={group.label} className="sidebar-group mb-3">
                <button type="button" disabled={collapsed} aria-expanded={expanded} aria-controls={`sidebar-group-${group.id}`} onClick={() => setOpenGroups((current) => ({ ...current, [group.id]: !current[group.id] }))} className="sidebar-group__toggle mb-1 flex min-h-9 w-full items-center justify-between rounded-md px-3 text-left text-[11px] font-semibold uppercase tracking-wider text-muted-foreground hover:bg-secondary hover:text-foreground">
                  <span>{group.label}</span><ChevronDown aria-hidden="true" className={`h-3.5 w-3.5 transition-transform duration-200 motion-reduce:transition-none ${expanded ? "" : "-rotate-90"}`} />
                </button>
                <div id={`sidebar-group-${group.id}`} className={`sidebar-group__items space-y-0.5 ${expanded ? "sidebar-group__items--open" : ""}`} inert={!expanded && !collapsed}>
                  {group.items.map((item) => <NavigationLink key={item.href} item={item} active={isCurrentPath(pathname, item.href)} compact={collapsed} onShowTooltip={showTooltip} onHideTooltip={() => setTooltip(null)} />)}
                </div>
              </section>
            );
          })}
        </nav>

        <div className="hidden border-t border-sidebar-border p-2 md:block">
          <button type="button" onClick={() => { setTooltip(null); onToggleCollapsed(); }} aria-label={collapsed ? "Expandir menu lateral" : "Recolher menu lateral"} aria-expanded={!collapsed} className="flex min-h-11 w-full items-center gap-3 rounded-lg px-3 text-sm text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset">
            {collapsed ? <ChevronRight aria-hidden="true" className="h-[18px] w-[18px] shrink-0" /> : <ChevronLeft aria-hidden="true" className="h-[18px] w-[18px] shrink-0" />}
            <span className="sidebar-link__label truncate">Recolher menu</span>
          </button>
        </div>

        <nav aria-label="Navegação móvel" className="flex min-h-16 items-stretch gap-1 px-2 py-1 md:hidden">
          {mobileItems.map((item) => {
            const Icon = item.icon;
            const active = isCurrentPath(pathname, item.href);
            return <Link key={item.href} href={item.href} aria-current={active ? "page" : undefined} className={`flex min-h-12 min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-lg px-0.5 text-[10px] transition-colors ${active ? "bg-accent font-medium text-accent-foreground" : "text-muted-foreground hover:bg-secondary hover:text-foreground"}`}><Icon aria-hidden="true" className="h-5 w-5 shrink-0" /><span className="max-w-full truncate">{item.label}</span></Link>;
          })}
          <button ref={moreRef} type="button" aria-label={moreIsActive ? "Mais módulos, incluindo a página atual" : "Mais módulos"} aria-haspopup="dialog" aria-expanded={drawerOpen} onClick={() => setDrawerOpen(true)} className={`flex min-h-12 min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-lg px-0.5 text-[10px] transition-colors ${moreIsActive ? "bg-accent font-medium text-accent-foreground" : "text-muted-foreground hover:bg-secondary hover:text-foreground"}`}><Menu aria-hidden="true" className="h-5 w-5 shrink-0" /><span>Mais</span></button>
        </nav>
      </aside>

      <div className={`sidebar-drawer fixed inset-0 z-40 md:hidden ${drawerOpen ? "sidebar-drawer--open" : ""}`} aria-hidden={!drawerOpen} inert={!drawerOpen}>
        <div className="sidebar-drawer__overlay absolute inset-0 bg-slate-900/35" onClick={() => closeDrawer(true)} aria-hidden="true" />
        <section ref={drawerRef} id="sidebar-mobile-drawer" role="dialog" aria-modal={drawerOpen} aria-label="Mais módulos" className="sidebar-drawer__panel absolute bottom-0 left-0 top-0 flex w-[min(20rem,85vw)] flex-col border-r border-border bg-sidebar shadow-xl">
          <div className="flex min-h-16 items-center justify-between gap-2 border-b border-border px-4 pt-[env(safe-area-inset-top)]">
            <div className="flex min-w-0 items-center gap-2"><BrandLogo variant="mark" className="w-9 shrink-0" /><span className="truncate text-sm font-semibold">{CLINIC_NAME}</span></div>
            <button ref={closeRef} type="button" onClick={() => closeDrawer(true)} aria-label="Fechar menu" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-secondary hover:text-foreground"><X aria-hidden="true" className="h-5 w-5" /></button>
          </div>
          <nav aria-label="Outros módulos" className="flex-1 overflow-y-auto overscroll-contain px-3 py-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
            {groups.map((group) => {
              const items = group.items.filter((item) => !MOBILE_PRIMARY.includes(item.href));
              if (!items.length) return null;
              return <div key={group.id} className="mb-4"><p className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{group.label}</p><div className="space-y-0.5">{items.map((item) => <NavigationLink key={item.href} item={item} active={isCurrentPath(pathname, item.href)} compact={false} onNavigate={() => closeDrawer(true)} />)}</div></div>;
            })}
          </nav>
        </section>
      </div>
      {collapsed && tooltip && typeof document !== "undefined" ? createPortal(<span id="sidebar-compact-tooltip" role="tooltip" className="sidebar-tooltip fixed z-50 hidden rounded-md border border-border bg-popover px-2.5 py-1.5 text-xs font-medium text-popover-foreground shadow-md md:block" style={{ top: tooltip.top, left: 80, transform: "translateY(-50%)" }}>{tooltip.label}</span>, document.body) : null}
    </>
  );
}
