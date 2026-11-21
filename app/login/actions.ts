"use server";

import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getAdminMfaState, getCurrentUserState } from "@/lib/auth/session";
import type { LoginState } from "./types";

const TEMPORARY_ERROR = "Não foi possível validar o acesso agora. Tente novamente.";
const ACCESS_ERROR = "Acesso indisponível. Contate o administrador da clínica.";

function logLoginFailure(stage: string, category: "credentials" | "operational" | "access", error?: { code?: string; status?: number }) {
  // Nunca registrar a mensagem bruta: Auth pode incluir dados da requisicao.
  const knownCodes = new Set(["invalid_credentials", "email_not_confirmed", "user_banned", "over_request_rate_limit", "unexpected_failure"]);
  console.error("AUTH_LOGIN_FAILURE", {
    stage,
    category,
    code: error?.code && knownCodes.has(error.code) ? error.code : "other",
    status: error?.status && error.status >= 100 && error.status <= 599 ? error.status : null,
  });
}

export async function signInWithPassword(
  _prevState: LoginState,
  formData: FormData
): Promise<LoginState> {
  const email = String(formData.get("email") ?? "").trim();
  const password = String(formData.get("password") ?? "");

  if (!email || !password) {
    return { error: "Informe e-mail e senha." };
  }

  let supabase;
  try {
    supabase = await createSupabaseServerClient();
  } catch {
    logLoginFailure("client_init", "operational");
    return { error: TEMPORARY_ERROR };
  }

  let error;
  try {
    ({ error } = await supabase.auth.signInWithPassword({ email, password }));
  } catch {
    logLoginFailure("sign_in_transport", "operational");
    return { error: TEMPORARY_ERROR };
  }

  if (error) {
    const category = error.code === "invalid_credentials"
      ? "credentials"
      : error.code === "email_not_confirmed" || error.code === "user_banned"
        ? "access"
        : "operational";
    logLoginFailure("sign_in", category, error);
    // Nao confirmar a existencia do e-mail nem revelar o erro de Auth.
    return { error: category === "operational" ? TEMPORARY_ERROR : "E-mail ou senha inválidos." };
  }

  const state = await getCurrentUserState();
  if (state.kind !== "authenticated") {
    logLoginFailure("profile_check", state.kind === "error" ? "operational" : "access");
    try {
      const { error: signOutError } = await supabase.auth.signOut();
      if (signOutError) logLoginFailure("sign_out", "operational");
    } catch {
      logLoginFailure("sign_out", "operational");
    }
    return {
      error:
        state.kind === "error"
          ? TEMPORARY_ERROR
          : ACCESS_ERROR,
    };
  }

  if (state.user.perfil === "administrador") {
    const mfa = await getAdminMfaState();
    if (mfa === "unavailable") {
      logLoginFailure("mfa_assurance", "operational");
      redirect("/auth/mfa/setup?next=%2Fdashboard&error=assurance_unavailable");
    }
    if (mfa === "setup") redirect("/auth/mfa/setup?next=%2Fdashboard");
    if (mfa === "challenge") redirect("/auth/mfa/challenge?next=%2Fdashboard");
  }
  redirect("/dashboard");
}
