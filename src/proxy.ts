import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { SESSION_ONLY_COOKIE, sessionCookieOptions } from "@/server/db/sessionCookies";

/**
 * The proxy: runs before every page and API request (Next.js 16's new name
 * for middleware; it runs on the Node.js server).
 *
 * In simple words: a doorman at the gate. Today it has ONE job: keep the
 * login cookie fresh, so a logged-in person isn't logged out at random.
 * Supabase sessions expire after a while; this quietly swaps an old session
 * for a new one on each visit.
 *
 * What it deliberately does NOT do:
 *   - It is not the security. Next.js's own docs warn against using the proxy
 *     for authorization. Every API route checks the user again itself
 *     (secureRoute), and the database checks again (row-level security).
 *   - It doesn't redirect logged-out visitors yet. In demo mode the session
 *     lives in the browser, where the proxy can't see it, so a redirect here
 *     would lock demo users out. That comes in build step 2, once real
 *     log-ins exist, and only when demo mode is off.
 *
 * Without Supabase keys it does nothing at all.
 */
export async function proxy(request: NextRequest) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !publishableKey) return NextResponse.next({ request });

  // No Supabase cookie means nobody is logged in through Supabase: nothing to refresh.
  if (!request.cookies.getAll().some((cookie) => cookie.name.startsWith("sb-"))) {
    return NextResponse.next({ request });
  }

  let response = NextResponse.next({ request });
  // "Remember me" not ticked → a refreshed cookie still ends with the browser.
  const sessionOnly = request.cookies.has(SESSION_ONLY_COOKIE);
  const supabase = createServerClient(url, publishableKey, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (cookiesToSet) => {
        // Put the refreshed cookies on the request (for this server pass) and on
        // the response (so the browser keeps them).
        for (const { name, value } of cookiesToSet) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of cookiesToSet) {
          response.cookies.set(name, value, sessionCookieOptions(options, sessionOnly));
        }
      },
    },
  });

  // Reading the claims checks the session and refreshes it if it's about to expire.
  await supabase.auth.getClaims();
  return response;
}

export const config = {
  // Skip files that never need a session: Next.js build files, images and the like.
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|avif|mp4|webm|ico|txt|xml|webmanifest)$).*)"],
};
