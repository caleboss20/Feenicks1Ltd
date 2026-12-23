import "server-only";

import { createServerClient } from "@supabase/ssr";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { readServerConfig } from "@/server/platform/config/serverConfig";
import { SESSION_ONLY_COOKIE, sessionCookieOptions } from "./sessionCookies";

/**
 * The two ways our server talks to Supabase. Only files in src/server use them.
 *
 * In simple words:
 *   - supabaseAsUser()   acts AS the logged-in person. Row-level security
 *                        applies, so it can only see that person's own rows.
 *                        Use this whenever possible.
 *   - supabaseAsServer() acts as our server with the SECRET key, which skips
 *                        row-level security. Only for jobs a user must never be
 *                        able to do themselves: writing the ledger and the audit
 *                        log, counting rate limits.
 *
 * Both return null while the project's keys aren't set, so the app (and its
 * demo mode) keeps working before the backend is configured. Routes then
 * answer "not available yet".
 *
 * Must never: be imported by a screen or component (the ESLint border rule
 * in eslint.config.mjs refuses it), or pass the secret key anywhere else.
 */

/** Supabase as the logged-in user, reading and refreshing the session from httpOnly cookies. */
export async function supabaseAsUser(): Promise<SupabaseClient | null> {
  const { supabase } = readServerConfig();
  if (!supabase) return null;
  const cookieStore = await cookies();
  return createServerClient(supabase.url, supabase.publishableKey, {
    cookies: {
      getAll: () => cookieStore.getAll(),
      setAll: (cookiesToSet) => {
        // "Remember me" not ticked → the login cookie ends with the browser (sessionCookies.ts).
        const sessionOnly = cookieStore.has(SESSION_ONLY_COOKIE);
        try {
          for (const { name, value, options } of cookiesToSet) {
            cookieStore.set(name, value, sessionCookieOptions(options, sessionOnly));
          }
        } catch {
          // Called from a place that can't set cookies (a Server Component).
          // Safe to ignore: proxy.ts refreshes the session cookie on every request.
        }
      },
    },
  });
}

/**
 * Supabase with the publishable key and NO cookies: for a one-off check whose
 * session must not become the browser's login, such as the password-reset
 * code (identity.service.ts keeps that session in its own short cookie).
 */
export function supabaseWithoutCookies(): SupabaseClient | null {
  const { supabase } = readServerConfig();
  if (!supabase) return null;
  return createClient(supabase.url, supabase.publishableKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

let serverClient: SupabaseClient | null = null;

/** Supabase with the secret key. Skips row-level security: keep its use small and deliberate. */
export function supabaseAsServer(): SupabaseClient | null {
  const { supabase, supabaseSecretKey } = readServerConfig();
  if (!supabase || !supabaseSecretKey) return null;
  serverClient ??= createClient(supabase.url, supabaseSecretKey, {
    // The server has no "logged-in user" of its own: never store or refresh a session.
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  return serverClient;
}
