import Link from "next/link";
import { ArrowRight, BookOpen, ChevronDown, ShieldCheck } from "lucide-react";
import { requireUser } from "@/lib/auth/session";
import { guidesForRole, roleLabels } from "@/components/help/workflows";

export default async function HelpPage() {
  const user = await requireUser();
  const guides = guidesForRole(user.perfil);
  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <header>
        <div className="flex items-center gap-2 text-sm font-medium text-primary"><BookOpen aria-hidden="true" className="h-5 w-5" /> Guia de utilização</div>
        <h1 className="mt-2 text-2xl font-semibold">Ajuda e primeiros passos</h1>
        <p className="mt-1 text-sm text-muted-foreground">Orientações para seu perfil: {roleLabels[user.perfil]}. Escolha a tarefa que deseja aprender.</p>
      </header>
      <section aria-label="Como navegar" className="rounded-xl border border-border bg-card p-4 sm:p-5">
        <h2 className="text-base font-semibold">Conheça o sistema</h2>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">Use o menu lateral (ou o menu do cabeçalho no celular) para abrir os módulos. O Dashboard reúne os atalhos e as pendências da rotina. A busca no cabeçalho ajuda a localizar a ficha de um paciente.</p>
        <Link href="/dashboard" className="mt-2 inline-flex min-h-11 items-center gap-2 text-sm font-medium text-primary hover:underline">Abrir dashboard <ArrowRight aria-hidden="true" className="h-4 w-4" /></Link>
      </section>
      <section aria-labelledby="help-workflows-title" className="space-y-3">
        <h2 id="help-workflows-title" className="text-lg font-semibold">Aprenda por tarefa</h2>
        {guides.map(guide => (
          <details key={guide.id} className="group rounded-xl border border-border bg-card">
            <summary className="flex min-h-11 cursor-pointer list-none items-center gap-3 rounded-xl p-4 [&::-webkit-details-marker]:hidden sm:p-5">
              <span className="min-w-0 flex-1"><span className="block text-sm font-semibold">{guide.title}</span><span className="mt-1 block text-sm text-muted-foreground">{guide.description}</span></span>
              <ChevronDown aria-hidden="true" className="h-5 w-5 shrink-0 text-muted-foreground transition-transform group-open:rotate-180 motion-reduce:transition-none" />
            </summary>
            <div className="space-y-4 border-t border-border p-4 sm:p-5">
              <ol className="list-decimal space-y-2 pl-5 text-sm leading-relaxed">{guide.steps.map(step => <li key={step}>{step}</li>)}</ol>
              <Link prefetch={false} href={guide.href} className="inline-flex min-h-11 items-center gap-2 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90">{guide.action}<ArrowRight aria-hidden="true" className="h-4 w-4" /></Link>
            </div>
          </details>
        ))}
      </section>
      <section className="flex items-start gap-3 rounded-xl border border-border bg-secondary p-4 text-sm">
        <ShieldCheck aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
        <div><h2 className="text-base font-semibold">Uso responsável</h2><p className="mt-1 leading-relaxed text-muted-foreground">Confirme sempre a ficha correta antes de registrar informações. Use somente dados fictícios durante treinamentos e em ambiente de testes. Se encontrar uma falha ou precisar de acesso adicional, procure a administração da clínica.</p></div>
      </section>
    </div>
  );
}
