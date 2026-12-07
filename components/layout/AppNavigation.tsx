"use client";

import { useEffect, useState } from "react";
import type { UsuarioAtual } from "@/lib/auth/session";
import { Header } from "./Header";
import { Sidebar } from "./Sidebar";

const STORAGE_KEY = "odonto-class-sidebar-collapsed";

/** Shared shell keeps responsive navigation and content offsets in sync. */
export function AppNavigation({ usuario, children }: { usuario: UsuarioAtual; children: React.ReactNode }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      try { setCollapsed(window.localStorage.getItem(STORAGE_KEY) === "true"); }
      catch { /* Storage is optional. */ }
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);
  function toggleCollapsed() {
    const next = !collapsed;
    setCollapsed(next);
    try { window.localStorage.setItem(STORAGE_KEY, String(next)); }
    catch { /* Storage is optional. */ }
  }
  return (
    <div className="app-shell" data-sidebar-collapsed={collapsed}>
      <div inert={menuOpen}>
        <a href="#main-content" className="skip-link">Pular para o conteúdo principal</a>
        <Header usuario={usuario} menuOpen={menuOpen} onMenuOpenChange={setMenuOpen} />
      </div>
      <Sidebar usuario={usuario} collapsed={collapsed} onToggleCollapsed={toggleCollapsed} menuOpen={menuOpen} onMenuOpenChange={setMenuOpen} />
      <main inert={menuOpen} id="main-content" tabIndex={-1} className="app-shell__main min-h-dvh min-w-0 bg-background pt-14 outline-none">
        <div className="p-3 sm:p-6">{children}</div>
      </main>
    </div>
  );
}
