import { NextResponse, type NextRequest } from "next/server";
import type { EmailOtpType } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";

/** Only same-site paths — never let the link send the user to another host. */
function safeNext(next: string | null): string | null {
  return next && next.startsWith("/") && !next.startsWith("//") ? next : null;
}

/**
 * Where Supabase's e-mail links land (password reset; also signup confirmation once the proxy
 * forwards a "/?code=" here). Turns the link into a session and moves on:
 * - `?code=` (PKCE, the default template): needs the verifier cookie the requesting browser got,
 *   so it only works when the link is opened in that same browser.
 * - `?token_hash=&type=` (if the e-mail template is switched to it): works in any browser.
 * A password-recovery link always goes to /reset-password, whatever `next` says.
 */
export async function GET(request: NextRequest) {
  const { searchParams, origin } = request.nextUrl;
  const code = searchParams.get("code");
  const tokenHash = searchParams.get("token_hash");
  const type = searchParams.get("type") as EmailOtpType | null;
  const next = safeNext(searchParams.get("next")) ?? "/dashboard";

  const supabase = await createClient();

  if (code) {
    // Only present when the (experimental, off by default) flow-id option is on; harmless otherwise.
    const flowId = searchParams.get("sb_flow_id");
    const { data, error } = await supabase.auth.exchangeCodeForSession(code, flowId ? { flowId } : undefined);
    if (!error) {
      // auth-js returns this at runtime ("recovery" for a reset link) but its type doesn't declare it.
      const redirectType = (data as { redirectType?: string | null }).redirectType;
      const target = redirectType === "recovery" ? "/reset-password" : next;
      return NextResponse.redirect(new URL(target, origin));
    }
  } else if (tokenHash && type) {
    const { error } = await supabase.auth.verifyOtp({ type, token_hash: tokenHash });
    if (!error) {
      const target = type === "recovery" ? "/reset-password" : next;
      return NextResponse.redirect(new URL(target, origin));
    }
  }

  return NextResponse.redirect(new URL("/login?link=invalido", origin));
}
