import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

/** Refreshes the Supabase auth session on every request. Called from src/proxy.ts. */
export async function updateSession(request: NextRequest) {
  const { pathname, searchParams } = request.nextUrl;

  // An auth e-mail link (password reset, signup confirmation) lands on the Site URL "/" — with a
  // ?code=, or ?error_code= when it expired — whenever the redirect it asked for isn't in Supabase's
  // "Redirect URLs" list. Hand it to the callback instead of losing it on the way to /dashboard.
  if (pathname === "/" && (searchParams.has("code") || searchParams.has("token_hash") || searchParams.has("error_code"))) {
    const url = request.nextUrl.clone();
    url.pathname = "/auth/callback";
    return NextResponse.redirect(url);
  }

  let response = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options)
          );
        },
      },
    }
  );

  const {
    data: { user },
  } = await supabase.auth.getUser();

  // Logged-out-only screens: a signed-in user is sent to the app instead.
  const isAuthRoute = pathname.startsWith("/login") ||
    pathname.startsWith("/signup") ||
    pathname.startsWith("/forgot-password");
  // Turns an e-mail link into a session, so it must run without one. (/reset-password is NOT
  // public: it needs the session the callback just created, or the user's own.)
  const isAuthCallback = pathname.startsWith("/auth/callback");
  const isPublicAsset = pathname.startsWith("/_next") ||
    pathname.startsWith("/favicon");

  if (!user && !isAuthRoute && !isAuthCallback && !isPublicAsset) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    return NextResponse.redirect(url);
  }

  if (user && isAuthRoute) {
    const url = request.nextUrl.clone();
    url.pathname = "/dashboard";
    return NextResponse.redirect(url);
  }

  return response;
}
