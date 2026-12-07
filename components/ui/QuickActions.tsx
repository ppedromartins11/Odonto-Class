import Link from "next/link";
import { ArrowRight, CalendarDays, CalendarPlus, ClipboardList, FileText, Search, UserPlus, Wallet, RotateCcw, type LucideIcon } from "lucide-react";
import type { UsuarioAtual } from "@/lib/auth/session";

type Role = UsuarioAtual["perfil"];
type Action = { href: string; label: string; description: string; icon: LucideIcon };

export function dashboardActions(role: Role): Action[] {
  const clinical: Action[] = [
    { href: "/agenda", label: "Minha agenda", description: "Consultar os atendimentos", icon: CalendarDays },
    { href: "/pacientes", label: "Buscar paciente", description: "Abrir a ficha e o histórico", icon: Search },
    { href: "/orcamentos/novo", label: "Novo orçamento", description: "Montar uma proposta", icon: ClipboardList },
    { href: "/documentos/novo", label: "Novo documento", description: "Selecionar paciente e atendimento", icon: FileText },
  ];
  if (role === "dentista") return clinical;
  return [
    { href: "/agenda/novo", label: "Agendar consulta", description: "Escolher paciente e horário", icon: CalendarPlus },
    { href: "/pacientes/novo", label: "Cadastrar paciente", description: "Criar uma ficha", icon: UserPlus },
    { href: "/orcamentos/novo", label: "Novo orçamento", description: "Montar uma proposta", icon: ClipboardList },
    { href: "/financeiro/novo", label: "Registrar pagamento", description: "Vincular um recebimento", icon: Wallet },
  ];
}

export function patientActions(role: Role, patientId: string, active: boolean): Action[] {
  if (!active) return [];
  const context = new URLSearchParams({ paciente: patientId }).toString();
  const actions: Action[] = [
    { href: `/orcamentos/novo?${context}`, label: "Novo orçamento", description: "Paciente já selecionado", icon: ClipboardList },
    { href: `/pacientes/${encodeURIComponent(patientId)}?aba=retornos`, label: "Consultar retornos", description: "Ver acompanhamento", icon: RotateCcw },
  ];
  if (role !== "dentista") actions.splice(1, 0, { href: `/financeiro/novo?${context}`, label: "Registrar pagamento", description: "Paciente já selecionado", icon: Wallet });
  return actions;
}

/** Navigation only. Destination pages and database remain the authorization boundary. */
export function QuickActions({ title, description, actions, headingId }: { title: string; description: string; actions: Action[]; headingId: string }) {
  if (actions.length === 0) return null;
  return (
    <section aria-labelledby={headingId} className="space-y-3">
      <div>
        <h2 id={headingId} className="text-base font-semibold text-foreground">{title}</h2>
        <p className="mt-1 text-sm text-muted-foreground">{description}</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-[repeat(auto-fit,minmax(13rem,1fr))]">
        {actions.map(({ href, label, description: detail, icon: Icon }) => (
          <Link key={href} href={href} prefetch={false} className="group flex min-h-20 min-w-0 items-center gap-3 rounded-xl border border-border bg-card p-3.5 transition-colors hover:border-primary hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-accent text-accent-foreground"><Icon aria-hidden="true" className="h-5 w-5" /></span>
            <span className="min-w-0 flex-1">
              <span className="block break-words text-sm font-semibold text-foreground">{label}</span>
              <span className="mt-1 block text-xs leading-relaxed text-muted-foreground">{detail}</span>
            </span>
            <ArrowRight aria-hidden="true" className="h-4 w-4 shrink-0 text-muted-foreground group-hover:text-primary" />
          </Link>
        ))}
      </div>
    </section>
  );
}
