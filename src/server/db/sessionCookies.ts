import "server-only";

/**
 * "Remember me" for the Supabase login cookie.
 *
 * In simple words: Supabase's login cookie normally lasts a long time, even
 * after the browser is closed. When someone logs in WITHOUT ticking
 * "Remember me", we keep a small marker cookie, and every time the login
 * cookie is written or refreshed we drop its expiry date. A cookie without an
 * expiry date is deleted when the browser closes.
 *
 * Used by supabaseClients.ts (routes) and proxy.ts (refreshes), so both
 * follow the same choice.
 *
 * Must never: hold anything secret. The marker only says "1".
 */

/** The marker's name. Present = "forget this login when the browser closes". */
export const SESSION_ONLY_COOKIE = "feenicks-session-only";

type CookieOptions = { maxAge?: number; expires?: Date | number | string; [option: string]: unknown };

/** The cookie options to use: unchanged when remembered, without an expiry date when not. */
export function sessionCookieOptions<Options extends CookieOptions>(options: Options, sessionOnly: boolean): Options {
  if (!sessionOnly) return options;
  // Copy without the two fields that make a cookie outlive the browser.
  const { maxAge, expires, ...rest } = options;
  void maxAge;
  void expires;
  return rest as Options;
}

/**
 * The marker cookie's own settings: httpOnly (page scripts can't read it),
 * Secure outside local http, SameSite=Lax like the login cookie, and no expiry.
 */
export function sessionOnlyMarkerOptions(isHttps: boolean) {
  return { httpOnly: true, secure: isHttps, sameSite: "lax" as const, path: "/" };
}
