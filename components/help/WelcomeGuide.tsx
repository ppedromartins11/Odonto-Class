"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { BookOpen, ArrowRight } from "lucide-react";
import type { PerfilUsuario } from "@/lib/auth/session";
import { roleLabels } from "./workflows";

/** Stores only a local dismissal preference, never clinical information. */
export function WelcomeGuide({ userId, role }: { userId: string; role: PerfilUsuario }) {
  const key = `odonto-class-welcome-v1:${userId}:${role}`;
  const [visibility, setVisibility] = useState<{ key: string; dismissed: boolean } | null>(null);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      let dismissed = false;
      try { dismissed = window.localStorage.getItem(key) === "1"; } catch { /* Optional browser preference. */ }
      setVisibility({ key, dismissed });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [key]);

  if (visibility?.key !== key || visibility.dismissed) return null;

  function dismiss() {
    setVisibility({ key, dismissed: true });
    try { window.localStorage.setItem(key, "1"); } catch { /* Still dismiss for this session. */ }
  }

  return (
    <section aria-labelledby="welcome-guide-title" className="flex flex-wrap items-start gap-3 rounded-xl border border-border bg-accent/50 p-4 sm:p-5">
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-accent text-accent-foreground"><BookOpen aria-hidden="true" className="h-5 w-5" /></span>
      <div className="min-w-0 max-w-full flex-1 basis-48 break-words">
        <h2 id="welcome-guide-title" className="text-base font-semibold">Primeira vez no Odonto Class?</h2>
        <p className="mt-1 text-sm text-muted-foreground">Conheça as principais tarefas de {roleLabels[role].toLowerCase()}. Consulte o guia agora ou quando precisar, pelo menu Ajuda.</p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Link href="/ajuda" className="inline-flex min-h-11 max-w-full items-center gap-2 rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground hover:bg-primary/90">Conhecer o sistema <ArrowRight aria-hidden="true" className="h-4 w-4" /></Link>
          <button type="button" onClick={dismiss} className="min-h-11 max-w-full rounded-md px-3 text-sm font-medium text-muted-foreground hover:bg-secondary">Não mostrar novamente</button>
        </div>
      </div>
    </section>
  );
}
