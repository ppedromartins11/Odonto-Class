import { BookOpen, ChevronDown } from "lucide-react";

export function WorkflowTip({ children }: { children: React.ReactNode }) {
  return (
    <details className="group rounded-lg border border-border bg-card">
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium text-primary [&::-webkit-details-marker]:hidden">
        <BookOpen aria-hidden="true" className="h-4 w-4 shrink-0" />
        <span className="flex-1">Como preencher esta tela?</span>
        <ChevronDown aria-hidden="true" className="h-4 w-4 shrink-0 transition-transform group-open:rotate-180 motion-reduce:transition-none" />
      </summary>
      <div className="border-t border-border px-4 py-3 text-sm leading-relaxed text-muted-foreground">{children}</div>
    </details>
  );
}
