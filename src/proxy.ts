import { NextResponse, type NextRequest } from "next/server";

import { SESSION_COOKIE_NAME } from "@/lib/auth/session";

/**
 * Route protection pre-check.
 *
 * Next.js 16 renamed `middleware.ts` to `proxy.ts` and the exported function
 * from `middleware` to `proxy`. Same mechanism, new name.
 *
 * ⚠️ This is a UX optimization, NOT the security boundary.
 *
 * It reads a marker cookie that carries no token and no user data, purely so a
 * signed-out visitor gets redirected before the dashboard shell paints,
 * instead of seeing a flash of protected chrome that then vanishes. Anyone can
 * forge that cookie — and it buys them nothing, because every piece of real
 * data still requires a valid Cognito session, verified client-side by
 * `RequireAuth` and (once Person A's API is live) re-verified server-side
 * against the JWT on every request.
 *
 * The honest framing: the cookie answers "should I bother rendering the
 * shell?", never "is this person allowed to see this data?".
 */

const PROTECTED_PREFIXES = ["/dashboard", "/deploy", "/events", "/tokens"];
const AUTH_ROUTES = ["/login", "/signup", "/confirm"];

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const hasSessionMarker = request.cookies.has(SESSION_COOKIE_NAME);

  const isProtected = PROTECTED_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
  const isAuthRoute = AUTH_ROUTES.includes(pathname);

  if (isProtected && !hasSessionMarker) {
    const loginUrl = new URL("/login", request.url);
    // Remember where they were headed so login can return them there rather
    // than dumping everyone on /dashboard.
    if (pathname !== "/dashboard") {
      loginUrl.searchParams.set("next", pathname);
    }
    return NextResponse.redirect(loginUrl);
  }

  if (isAuthRoute && hasSessionMarker) {
    // Sending an already-signed-in user to the dashboard.
    //
    // A stale cookie (session expired, or signed out in another tab) can't
    // loop here: the dashboard mounts, RequireAuth finds no real session,
    // clears the cookie, and redirects back — at which point this branch no
    // longer matches. One extra bounce, then it settles.
    return NextResponse.redirect(new URL("/dashboard", request.url));
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    "/dashboard/:path*",
    "/deploy/:path*",
    "/events/:path*",
    "/tokens/:path*",
    "/login",
    "/signup",
    "/confirm",
  ],
};
