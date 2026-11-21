import { describe, expect, it } from "vitest";
import { getAdminMfaRequirement, safeMfaReturnPath } from "../lib/auth/mfa";

describe("requisito MFA administrativo", () => {
  it("distingue fator inexistente, sessao AAL1 e sessao AAL2", () => {
    expect(getAdminMfaRequirement("aal1", "aal1")).toBe("setup");
    expect(getAdminMfaRequirement("aal1", "aal2")).toBe("challenge");
    expect(getAdminMfaRequirement("aal2", "aal2")).toBe("ready");
    expect(getAdminMfaRequirement(undefined, undefined)).toBe("setup");
  });

  it("aceita apenas retornos internos seguros", () => {
    expect(safeMfaReturnPath("/usuarios")).toBe("/usuarios");
    expect(safeMfaReturnPath("/servicos/00000000-0000-4000-8000-000000000001")).toBe("/servicos/00000000-0000-4000-8000-000000000001");
    expect(safeMfaReturnPath("/pacientes/00000000-0000-4000-8000-000000000001")).toBe("/pacientes/00000000-0000-4000-8000-000000000001");
    expect(safeMfaReturnPath("/tratamentos/00000000-0000-4000-8000-000000000001")).toBe("/tratamentos/00000000-0000-4000-8000-000000000001");
    expect(safeMfaReturnPath("https://example.test")).toBe("/dashboard");
    expect(safeMfaReturnPath("//example.test")).toBe("/dashboard");
    expect(safeMfaReturnPath(["/usuarios", "/dashboard"] as unknown as string)).toBe("/dashboard");
    for (const unsafe of [
      "/\\example.test", "/\\\\example.test", "/%5cexample.test", "/%2fexample.test",
      "/%252f%252fexample.test", "/dashboard/../login", "/dashboard?next=//example.test",
      "/dashboard#fragment", "/auth/mfa/setup", "/api/private", "/usuarios.evil",
      "/servicos/not-a-uuid", "/servicos/00000000-0000-4000-8000-000000000001\n",
      "/servicos/00000000-0000-4000-8000-000000000001%0A",
      "javascript:alert(1)", "https:%2f%2fexample.test", "/\u0000dashboard",
    ]) {
      expect(safeMfaReturnPath(unsafe), unsafe).toBe("/dashboard");
    }
  });
});
