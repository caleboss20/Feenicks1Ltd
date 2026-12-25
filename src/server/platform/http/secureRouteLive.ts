import "server-only";

import { cookies } from "next/headers";
import { readServerConfig } from "@/server/platform/config/serverConfig";
import { isTrustedDeviceFor, TRUSTED_DEVICE_COOKIE } from "@/server/platform/security/trustedDevice";
import { supabaseAsServer, supabaseAsUser } from "@/server/db/supabaseClients";
import { takeRateLimitToken } from "@/server/platform/security/rateLimit";
import { COMMON_MESSAGES, ExpectedProblem, HTTP_STATUS } from "./apiAnswer";
import { createSecureRoute, staffMayEnter, type AssuranceLevel, type AuthenticatedUser, type StaffRole } from "./secureRoute";

/**
 * The real `secureRoute`, connected to Supabase. API routes import this one:
 *
 *   import { secureRoute } from "@/server/platform/http/secureRouteLive";
 *   export const POST = secureRoute({ name: "…", auth: "required", input: …, handle: … });
 *
 * secureRoute.ts holds the checks; this file only plugs in the live
 * connections (session, two-step level, PIN time, rate-limit counter, error log).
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

async function assuranceLevel(userId: string): Promise<{ current: AssuranceLevel; next: AssuranceLevel }> {
  const supabase = await supabaseAsUser();
  if (!supabase) throw new ExpectedProblem(HTTP_STATUS.serviceUnavailable, COMMON_MESSAGES.notAvailable);
  // Reads the level from the session that currentUser() has just confirmed.
  const { data, error } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  if (error || !data) return { current: null, next: null }; // unknown → treated as "no" by secureRoute
  const level = { current: asLevel(data.currentLevel), next: asLevel(data.nextLevel) };

  // Two-step on but not done in this session: a remembered device counts as done
  // (decision of 25 Dec 2026), if its sealed note is good (trustedDevice.ts).
  if (level.current === "aal1" && level.next === "aal2" && (await isRememberedDevice(userId))) {
    return { current: "aal2", next: "aal2" };
  }
  return level;
}

/** True if this browser holds a good "remember this device" note for this user. */
export async function isRememberedDevice(userId: string): Promise<boolean> {
  const secret = readServerConfig().trustedDeviceSecret;
  const note = (await cookies()).get(TRUSTED_DEVICE_COOKIE)?.value;
  const server = supabaseAsServer();
  if (!secret || !note || !server) return false; // anything missing → not remembered (fail closed)

  // The "forget my devices" time is server-only, so it is read with the secret key.
  const { data, error } = await server
    .from("security_settings")
    .select("trusted_devices_reset_at")
    .eq("user_id", userId)
    .maybeSingle();
  if (error || !data) return false;
  return isTrustedDeviceFor(note, {
    userId,
    secret,
    forgottenBefore: data.trusted_devices_reset_at ? new Date(data.trusted_devices_reset_at) : null,
  });
}

/** Only the two levels we know; anything else counts as unknown (null), which secureRoute refuses. */
function asLevel(level: string | null): AssuranceLevel {
  return level === "aal1" || level === "aal2" ? level : null;
}

/**
 * When the PIN was last entered. Read AS THE USER: row-level security lets
 * them read only their own row, and never the PIN hash itself.
 */
async function pinVerifiedAt(userId: string): Promise<Date | null> {
  const supabase = await supabaseAsUser();
  if (!supabase) throw new ExpectedProblem(HTTP_STATUS.serviceUnavailable, COMMON_MESSAGES.notAvailable);
  const { data, error } = await supabase
    .from("security_settings")
    .select("pin_verified_at")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw new Error(`Reading the PIN time failed: ${error.message}`);
  return data?.pin_verified_at ? new Date(data.pin_verified_at) : null;
}

const STAFF_ROLES: readonly StaffRole[] = ["support", "kyc_reviewer", "finance_maker", "finance_checker", "admin"];

/**
 * The staff roles a user holds. The staff_roles table has no user access at
 * all, so it is read with the secret key. Unknown roles are ignored; any
 * error means "no roles" (fail closed).
 */
async function staffRoles(userId: string): Promise<StaffRole[]> {
  const server = supabaseAsServer();
  if (!server) return [];
  const { data, error } = await server.from("staff_roles").select("role").eq("user_id", userId);
  if (error || !data) return [];
  return data.map((row) => row.role).filter((role): role is StaffRole => STAFF_ROLES.includes(role));
}

/**
 * For staff PAGES (staffPage.ts): true only if the visitor is logged in
 * (confirmed with Supabase), holds one of the roles and passed two-step in
 * this login. The same rule as staff API routes. Any error means false (fail closed).
 */
export async function isStaffWith(allowed: readonly StaffRole[]): Promise<boolean> {
  try {
    const user = await currentUser();
    if (!user) return false;
    const [level, roles] = await Promise.all([assuranceLevel(user.id), staffRoles(user.id)]);
    return staffMayEnter(roles, level, allowed);
  } catch {
    return false;
  }
}

function logUnexpectedError({ reference, route, error }: { reference: string; route: string; error: unknown }) {
  // Only the error's name and message: never request bodies, which can hold
  // passwords, PINs or codes (OWASP A09). A monitoring service replaces this later.
  const summary = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  console.error(`[api] ref=${reference} route=${route} ${summary}`);
}

export const secureRoute = createSecureRoute({
  currentUser,
  assuranceLevel,
  pinVerifiedAt,
  staffRoles,
  takeRateLimitToken,
  logUnexpectedError,
});
