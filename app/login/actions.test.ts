import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  createClient: vi.fn(), signIn: vi.fn(), signOut: vi.fn(),
  getCurrentUserState: vi.fn(), getAdminMfaState: vi.fn(), redirect: vi.fn(),
}));
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient: mocks.createClient }));
vi.mock("@/lib/auth/session", () => ({
  getCurrentUserState: mocks.getCurrentUserState,
  getAdminMfaState: mocks.getAdminMfaState,
}));
vi.mock("next/navigation", () => ({ redirect: mocks.redirect }));

import { signInWithPassword } from "./actions";

function credentials() {
  const form = new FormData();
  form.set("email", "qa_login@example.test");
  form.set("password", "fictional-secret");
  return form;
}

let log: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  vi.resetAllMocks();
  log = vi.spyOn(console, "error").mockImplementation(() => {});
  mocks.createClient.mockResolvedValue({ auth: { signInWithPassword: mocks.signIn, signOut: mocks.signOut } });
  mocks.signIn.mockResolvedValue({ error: null });
  mocks.signOut.mockResolvedValue({ error: null });
  mocks.getCurrentUserState.mockResolvedValue({ kind: "authenticated", user: { perfil: "recepcao" } });
  mocks.getAdminMfaState.mockResolvedValue("ready");
  mocks.redirect.mockImplementation((path: string) => { throw new Error(`REDIRECT:${path}`); });
});

afterEach(() => log.mockRestore());

describe("login local e registro seguro", () => {
  it("mantem resposta generica de credenciais e registra somente codigo controlado", async () => {
    mocks.signIn.mockResolvedValue({ error: { code: "invalid_credentials", status: 400, message: "fictional-secret" } });
    expect((await signInWithPassword({ error: null }, credentials())).error).toBe("E-mail ou senha inválidos.");
    expect(log).toHaveBeenCalledWith("AUTH_LOGIN_FAILURE", {
      stage: "sign_in", category: "credentials", code: "invalid_credentials", status: 400,
    });
    expect(JSON.stringify(log.mock.calls)).not.toMatch(/qa_login|fictional-secret/);
    expect(mocks.getCurrentUserState).not.toHaveBeenCalled();
  });

  it("distingue erro operacional do Auth e excecao de transporte", async () => {
    mocks.signIn.mockResolvedValueOnce({ error: { code: "unexpected_failure", status: 503, message: "fictional-secret" } });
    expect((await signInWithPassword({ error: null }, credentials())).error).toMatch(/Tente novamente/);
    expect(log).toHaveBeenLastCalledWith("AUTH_LOGIN_FAILURE", {
      stage: "sign_in", category: "operational", code: "unexpected_failure", status: 503,
    });
    mocks.signIn.mockRejectedValueOnce(new Error("fictional-secret"));
    expect((await signInWithPassword({ error: null }, credentials())).error).toMatch(/Tente novamente/);
    expect(log).toHaveBeenLastCalledWith("AUTH_LOGIN_FAILURE", {
      stage: "sign_in_transport", category: "operational", code: "other", status: null,
    });
    expect(JSON.stringify(log.mock.calls)).not.toContain("fictional-secret");
  });

  it("registra conta sem confirmacao sem distinguir contas na resposta publica", async () => {
    mocks.signIn.mockResolvedValue({ error: { code: "email_not_confirmed", status: 400, message: "fictional-secret" } });
    expect((await signInWithPassword({ error: null }, credentials())).error).toBe("E-mail ou senha inválidos.");
    expect(log).toHaveBeenLastCalledWith("AUTH_LOGIN_FAILURE", {
      stage: "sign_in", category: "access", code: "email_not_confirmed", status: 400,
    });
    expect(JSON.stringify(log.mock.calls)).not.toContain("fictional-secret");
  });

  it("falha fechado quando perfil nao pode ser validado", async () => {
    mocks.getCurrentUserState.mockResolvedValue({ kind: "error" });
    expect((await signInWithPassword({ error: null }, credentials())).error).toMatch(/Tente novamente/);
    expect(mocks.signOut).toHaveBeenCalledOnce();
    expect(mocks.redirect).not.toHaveBeenCalled();
    expect(log).toHaveBeenLastCalledWith("AUTH_LOGIN_FAILURE", {
      stage: "profile_check", category: "operational", code: "other", status: null,
    });
  });

  it.each([
    ["setup", "/auth/mfa/setup?next=%2Fdashboard"],
    ["challenge", "/auth/mfa/challenge?next=%2Fdashboard"],
    ["ready", "/dashboard"],
    ["unavailable", "/auth/mfa/setup?next=%2Fdashboard&error=assurance_unavailable"],
  ])("preserva estado MFA %s antes do destino %s", async (mfa, destination) => {
    mocks.getCurrentUserState.mockResolvedValue({ kind: "authenticated", user: { perfil: "administrador" } });
    mocks.getAdminMfaState.mockResolvedValue(mfa);
    await expect(signInWithPassword({ error: null }, credentials())).rejects.toThrow(`REDIRECT:${destination}`);
    expect(mocks.redirect).toHaveBeenCalledTimes(1);
    if (mfa === "unavailable") expect(log).toHaveBeenLastCalledWith("AUTH_LOGIN_FAILURE", {
      stage: "mfa_assurance", category: "operational", code: "other", status: null,
    });
  });

  it("trata falha de configuracao do cliente como operacional", async () => {
    mocks.createClient.mockRejectedValue(new Error("fictional-secret"));
    expect((await signInWithPassword({ error: null }, credentials())).error).toMatch(/Tente novamente/);
    expect(log).toHaveBeenLastCalledWith("AUTH_LOGIN_FAILURE", {
      stage: "client_init", category: "operational", code: "other", status: null,
    });
    expect(JSON.stringify(log.mock.calls)).not.toContain("fictional-secret");
  });
});
