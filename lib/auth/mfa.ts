export type AssuranceLevel = string | null | undefined;
export type MfaRequirement = "setup" | "challenge" | "ready";

export function getAdminMfaRequirement(currentLevel: AssuranceLevel, nextLevel: AssuranceLevel): MfaRequirement {
  if (currentLevel === "aal2") return "ready";
  return nextLevel === "aal2" ? "challenge" : "setup";
}

export function safeMfaReturnPath(value?: string) {
  if (typeof value !== "string") return "/dashboard";

  // Apenas destinos usados pelo fluxo administrativo protegido. A allowlist
  // também recusa barras invertidas, escapes, query e fragmentos que um
  // navegador poderia interpretar de forma diferente após o redirect.
  const fixedPaths = new Set([
    "/dashboard", "/usuarios", "/validade", "/financeiro",
    "/estoque", "/esterilizacao", "/servicos",
  ]);
  if (fixedPaths.has(value)) return value;

  const uuid = "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}";
  const match = value.match(new RegExp(`^/(?:servicos|pacientes|tratamentos)/${uuid}$`));
  return match?.[0] === value
    ? value
    : "/dashboard";
}
