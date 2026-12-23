import "server-only";

import { supabaseAsUser } from "@/server/db/supabaseClients";
import { takeRateLimitToken } from "@/server/platform/security/rateLimit";
import { COMMON_MESSAGES, ExpectedProblem, HTTP_STATUS } from "./apiAnswer";
import { createSecureRoute, type AuthenticatedUser } from "./secureRoute";

/**
 * The real `secureRoute`, connected to Supabase. API routes import this one:
 *
 *   import { secureRoute } from "@/server/platform/http/secureRouteLive";
 *   export const POST = secureRoute({ name: "…", auth: "required", input: …, handle: … });
 *
 * secureRoute.ts holds the checks; this file only plugs in the live
 * connections (session, rate-limit counter, error log).
 */

async function currentUser(): Promise<AuthenticatedUser | null> {
  const supabase = await supabaseAsUser();
  if (!supabase) throw new ExpectedProblem(HTTP_STATUS.serviceUnavailable, COMMON_MESSAGES.notAvailable);
  // getUser() asks Supabase to confirm the session is real and not revoked,
  // rather than only trusting what the cookie says (OWASP A07).
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) return null;
  return { id: data.user.id, email: data.user.email ?? null };
}

function logUnexpectedError({ reference, route, error }: { reference: string; route: string; error: unknown }) {
  // Only the error's name and message: never request bodies, which can hold
  // passwords, PINs or codes (OWASP A09). A monitoring service replaces this later.
  const summary = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  console.error(`[api] ref=${reference} route=${route} ${summary}`);
}

export const secureRoute = createSecureRoute({ currentUser, takeRateLimitToken, logUnexpectedError });
