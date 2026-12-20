"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import type { AuthError } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";

/** `success` is a positive outcome shown in green — never routed through `error` (shown in red). */
export type AuthState = { error?: string; success?: string } | undefined;

const MIN_PASSWORD_LENGTH = 6; // Supabase Auth's default minimum

/**
 * Supabase answers in English, and its raw text reached the screen. Translates the errors a user
 * can actually cause; anything else gets the caller's generic message (and is logged server-side).
 */
function authErrorMessage(error: AuthError, fallback: string): string {
  switch (error.code) {
    case "invalid_credentials":
      return "E-mail ou senha inválidos";
    case "email_not_confirmed":
      return "Confirme seu e-mail antes de entrar — o link está na sua caixa de entrada.";
    case "user_already_exists":
    case "email_exists":
      return "Já existe uma conta com esse e-mail. Entre, ou use \"Esqueci minha senha\".";
    case "weak_password":
      return "Senha fraca. Use uma senha mais longa, misturando letras e números.";
    case "same_password":
      return "A nova senha precisa ser diferente da atual.";
    case "email_address_invalid":
      return "E-mail inválido.";
    case "over_email_send_rate_limit":
    case "over_request_rate_limit":
      return "Muitas tentativas seguidas. Espere alguns minutos e tente de novo.";
    case "signup_disabled":
      return "Novos cadastros estão desativados no momento.";
    default:
      console.error("[auth]", error.code, error.message);
      return fallback;
  }
}

/** Where this request came from, so e-mail links point back to the same site (prod or local). */
async function requestOrigin(): Promise<string> {
  const h = await headers();
  const origin = h.get("origin");
  if (origin) return origin;
  const host = h.get("x-forwarded-host") ?? h.get("host");
  const proto = h.get("x-forwarded-proto") ?? "https";
  return `${proto}://${host}`;
}

export async function signIn(_prevState: AuthState, formData: FormData): Promise<AuthState> {
  const email = String(formData.get("email") ?? "");
  const password = String(formData.get("password") ?? "");

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) return { error: authErrorMessage(error, "E-mail ou senha inválidos") };

  redirect("/dashboard");
}

export async function signUp(_prevState: AuthState, formData: FormData): Promise<AuthState> {
  const name = String(formData.get("name") ?? "");
  const email = String(formData.get("email") ?? "");
  const password = String(formData.get("password") ?? "");

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signUp({ email, password, options: { data: { name } } });
  if (error) return { error: authErrorMessage(error, "Não foi possível criar a conta. Tente de novo.") };
  if (!data.user) return { error: "Não foi possível criar a conta. Tente de novo." };

  // profiles row is created by the on_auth_user_created DB trigger (supabase/migrations/0003_profile_trigger.sql),
  // not here — a client-side insert right after signUp() hits RLS whenever email confirmation is required.

  if (!data.session) {
    return { success: "Conta criada! Confirme seu e-mail pelo link que enviamos e depois entre." };
  }

  // First-time flow now starts with the auto-created "Carteira" balance confirmation, not
  // category picking (AI_CONTEXT.md "Onboarding — conta padrão", reordered 2026-08-24 at the
  // user's request) — /onboarding/account redirects into /onboarding itself once done.
  redirect("/onboarding/account");
}

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/login");
}

/**
 * "Esqueci minha senha": e-mails a link that goes through /auth/callback (which turns it into a
 * session) and on to /reset-password. Same answer whether or not the e-mail has an account, so the
 * form can't be used to find out who uses the app.
 */
export async function requestPasswordReset(_prevState: AuthState, formData: FormData): Promise<AuthState> {
  const email = String(formData.get("email") ?? "").trim();
  if (!email) return { error: "Digite o e-mail da sua conta" };

  const supabase = await createClient();
  const { error } = await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: `${await requestOrigin()}/auth/callback?next=/reset-password`,
  });
  if (error) return { error: authErrorMessage(error, "Não foi possível enviar o e-mail agora. Tente de novo.") };

  return {
    success:
      "Se esse e-mail tiver conta, enviamos um link pra criar uma senha nova. Abra o link neste mesmo aparelho e navegador.",
  };
}

/** Sets a new password for the signed-in user: after a reset link, or "Trocar senha" in Configurações. */
export async function updatePassword(_prevState: AuthState, formData: FormData): Promise<AuthState> {
  const password = String(formData.get("password") ?? "");
  const confirmPassword = String(formData.get("confirmPassword") ?? "");
  if (password.length < MIN_PASSWORD_LENGTH) return { error: `A senha precisa ter pelo menos ${MIN_PASSWORD_LENGTH} caracteres` };
  if (password !== confirmPassword) return { error: "As duas senhas não são iguais" };

  const supabase = await createClient();
  const { error } = await supabase.auth.updateUser({ password });
  if (error) return { error: authErrorMessage(error, "Não foi possível trocar a senha agora. Tente de novo.") };

  return { success: "Senha alterada." };
}
