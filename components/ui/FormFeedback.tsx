import { AlertCircle, CheckCircle2, Info, LoaderCircle } from "lucide-react";

export function FieldError({ id, message }: { id: string; message?: string }) {
  return message ? <span id={id} className="mt-1.5 block text-sm text-destructive">{message}</span> : null;
}

export function FormFeedback({ message, tone = "error", id }: { message?: string | null; tone?: "error" | "success" | "info" | "pending"; id?: string }) {
  if (!message) return null;
  const Icon = tone === "error" ? AlertCircle : tone === "success" ? CheckCircle2 : tone === "pending" ? LoaderCircle : Info;
  const style = tone === "error" ? "border-red-200 bg-red-50 text-destructive" : tone === "success" ? "border-green-200 bg-green-50 text-green-800" : "border-border bg-secondary text-foreground";
  return (
    <div id={id} role={tone === "error" ? "alert" : "status"} className={`flex items-start gap-2 rounded-lg border p-3 text-sm leading-relaxed ${style}`}>
      <Icon aria-hidden="true" className={`mt-0.5 h-5 w-5 shrink-0 ${tone === "pending" ? "animate-spin motion-reduce:animate-none" : ""}`} />
      <p className="min-w-0 break-words">{message}</p>
    </div>
  );
}

/** Do not show a previous response while another submission is in progress. */
export function SubmissionFeedback({ pending, error, successMessage, pendingMessage = "Salvando... Aguarde a confirmação." }: { pending: boolean; error?: string | null; successMessage?: string; pendingMessage?: string }) {
  return pending
    ? <FormFeedback tone="pending" message={pendingMessage} />
    : error ? <FormFeedback message={error} /> : <FormFeedback tone="success" message={successMessage} />;
}
