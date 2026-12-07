"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Search, UserRound, X } from "lucide-react";
import { FieldError } from "../../../components/ui/FormFeedback";

type PatientOption = { id: string; nome: string; telefone_contato: string | null };
type SearchState = "idle" | "loading" | "success" | "error";

export function PatientPicker({
  initialPatient,
  error,
  searchLabel = "Buscar paciente para agendamento",
  inputName = "pacienteId",
  onSelect,
}: {
  initialPatient?: PatientOption | null;
  error?: string;
  searchLabel?: string;
  inputName?: string;
  onSelect?: (patient: PatientOption | null) => void;
}) {
  const [selected, setSelected] = useState<PatientOption | null>(initialPatient ?? null);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<PatientOption[]>([]);
  const [status, setStatus] = useState<SearchState>("idle");
  const [retry, setRetry] = useState(0);
  const id = useId();
  const searchRef = useRef<HTMLInputElement>(null);
  const changeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (selected || query.trim().length < 2) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const response = await fetch(`/api/pacientes/busca?q=${encodeURIComponent(query.trim())}`, {
          signal: controller.signal,
          cache: "no-store",
        });
        if (!response.ok) throw new Error("SEARCH_FAILED");
        const payload = (await response.json()) as { patients?: PatientOption[] };
        if (controller.signal.aborted) return;
        setResults(payload.patients ?? []);
        setStatus("success");
      } catch {
        if (!controller.signal.aborted) {
          setResults([]);
          setStatus("error");
        }
      }
    }, 250);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query, selected, retry]);

  const searching = !selected && query.trim().length >= 2;
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;

  return (
    <div>
      {selected ? <p className="mb-1.5 text-sm font-medium text-foreground">Paciente selecionado</p> : <label htmlFor={id} className="mb-1.5 block text-foreground">Paciente</label>}
      <input type="hidden" name={inputName} value={selected?.id ?? ""} />
      {selected ? (
        <div className={`flex min-h-11 items-center gap-3 rounded-md border bg-input-background px-3 ${error ? "border-destructive" : "border-input-border"}`}>
          <UserRound aria-hidden="true" className="h-4 w-4 shrink-0 text-primary" />
          <div className="min-w-0 flex-1 py-2">
            <p className="break-words text-sm font-medium text-foreground">{selected.nome}</p>
            <p className="text-xs text-muted-foreground">{selected.telefone_contato ?? "Telefone não informado"}</p>
          </div>
          <button ref={changeRef} type="button" onClick={() => { setSelected(null); setQuery(""); setResults([]); setStatus("idle"); onSelect?.(null); window.requestAnimationFrame(() => searchRef.current?.focus()); }} aria-label="Trocar paciente" aria-describedby={error ? errorId : undefined} className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-secondary hover:text-foreground">
            <X aria-hidden="true" className="h-4 w-4" />
          </button>
        </div>
      ) : (
        <div>
          <div className="relative">
            <Search aria-hidden="true" className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
            <input
              ref={searchRef}
              id={id}
              type="search"
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setResults([]);
                setStatus(event.target.value.trim().length >= 2 ? "loading" : "idle");
              }}
              placeholder="Digite nome ou telefone"
              aria-label={searchLabel}
              aria-invalid={Boolean(error)}
              aria-describedby={error ? `${hintId} ${errorId}` : hintId}
              className={`h-11 w-full min-w-0 rounded-md border bg-input-background pl-9 pr-3 text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-ring ${error ? "border-destructive" : "border-input-border"}`}
            />
          </div>
          <p id={hintId} className="mt-1 text-xs text-muted-foreground">Digite pelo menos dois caracteres e selecione o paciente nos resultados.</p>
          {searching && (
            <div className="mt-2 max-h-64 overflow-y-auto rounded-md border border-border bg-card" aria-busy={status === "loading"}>
              {status === "loading" ? (
                <p role="status" className="px-3 py-4 text-sm text-muted-foreground">Buscando pacientes...</p>
              ) : status === "error" ? (
                <div className="space-y-2 p-3">
                  <p role="alert" className="text-sm text-destructive">Não foi possível consultar os pacientes. Verifique a conexão ou a sessão.</p>
                  <button type="button" onClick={() => { setStatus("loading"); setRetry((value) => value + 1); }} className="text-sm font-medium text-primary underline">Tentar novamente</button>
                </div>
              ) : results.length === 0 ? (
                <p role="status" className="px-3 py-4 text-sm text-muted-foreground">Nenhum paciente ativo encontrado. Confira o nome ou telefone.</p>
              ) : <>
                <p role="status" className="px-3 pt-2 text-xs text-muted-foreground">{results.length} resultado(s). Selecione o paciente.</p>
                {results.map((patient) => (
                  <button
                    key={patient.id}
                    type="button"
                    onClick={() => { setSelected(patient); onSelect?.(patient); setQuery(""); setResults([]); setStatus("idle"); window.requestAnimationFrame(() => changeRef.current?.focus()); }}
                    className="block w-full border-b border-border px-3 py-2.5 text-left last:border-b-0 hover:bg-secondary"
                  >
                    <span className="block break-words text-sm font-medium text-foreground">{patient.nome}</span>
                    <span className="block text-xs text-muted-foreground">{patient.telefone_contato ?? "Telefone não informado"}</span>
                  </button>
                ))}
              </>}
            </div>
          )}
        </div>
      )}
      <FieldError id={errorId} message={error} />
    </div>
  );
}
