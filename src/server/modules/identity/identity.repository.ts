import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { supabaseAsServer, supabaseAsUser, supabaseWithoutCookies } from "@/server/db/supabaseClients";
import { COMMON_MESSAGES, ExpectedProblem, HTTP_STATUS } from "@/server/platform/http/apiAnswer";
import type { AccountStep } from "@/features/auth/accountProgress";
import { isAccountStep, type PinState } from "./identity.rules";

/**
 * Identity repository: the ONLY file in this module that talks to Supabase,
 * both its database (the `profiles` and `security_settings` tables from
 * supabase/migrations/20261223000002_identity.sql) and Supabase Auth.
 *
 * Two kinds of access, on purpose:
 *   - As the user (row-level security applies): reading their own step.
 *   - As our server (secret key): writing steps, the PIN hash and PIN tries.
 *     Users can never write these rows themselves; there is no write policy.
 *
 * Must never: contain business rules (those are in identity.rules.ts and
 * identity.service.ts), or return the PIN hash outside this module.
 */

/** Supabase as the logged-in user, or "not available yet" while the keys aren't set. */
export async function userClient(): Promise<SupabaseClient> {
  const supabase = await supabaseAsUser();
  if (!supabase) throw notAvailable();
  return supabase;
}

/** Supabase without cookies, for a one-off check (the password-reset code). */
export function cookielessClient(): SupabaseClient {
  const supabase = supabaseWithoutCookies();
  if (!supabase) throw notAvailable();
  return supabase;
}

/** Supabase with the secret key. Skips row-level security: writes only, after our checks. */
export function serverClient(): SupabaseClient {
  const supabase = supabaseAsServer();
  if (!supabase) throw notAvailable();
  return supabase;
}

function notAvailable() {
  return new ExpectedProblem(HTTP_STATUS.serviceUnavailable, COMMON_MESSAGES.notAvailable);
}

/* ── profiles ─────────────────────────────────────────────────────────── */

/** The user's step, read AS THE USER (so RLS proves they can only see their own). */
export async function readAccountStep(asUser: SupabaseClient, userId: string): Promise<AccountStep> {
  const { data, error } = await asUser.from("profiles").select("account_step").eq("user_id", userId).maybeSingle();
  if (error) throw new Error(`Reading the account step failed: ${error.message}`);
  // No row is a broken account (the trigger makes one for every user): stop, don't guess.
  if (!data || !isAccountStep(data.account_step)) throw new Error("Profile row missing or step unknown.");
  return data.account_step;
}

/** Moves the step forward (never back), in the database function advance_account_step. Returns the step now. */
export async function advanceAccountStep(userId: string, to: AccountStep): Promise<AccountStep> {
  const { data, error } = await serverClient().rpc("advance_account_step", { p_user_id: userId, p_to: to });
  if (error) throw new Error(`Advancing the account step failed: ${error.message}`);
  if (!isAccountStep(data)) throw new Error("advance_account_step returned an unknown step.");
  return data;
}

/** Keeps the friend's invite code on the new account. Does nothing if there is no profile row. */
export async function saveReferralCode(userId: string, code: string): Promise<void> {
  const { error } = await serverClient().from("profiles").update({ referred_by_code: code }).eq("user_id", userId);
  if (error) throw new Error(`Saving the referral code failed: ${error.message}`);
}

/* ── security_settings ────────────────────────────────────────────────── */

export type StoredPin = PinState & { hash: string | null };

/** The PIN's hash and tries. Read with the secret key: users can't read pin_hash, not even their own. */
export async function readStoredPin(userId: string): Promise<StoredPin> {
  const { data, error } = await serverClient()
    .from("security_settings")
    .select("pin_hash, pin_failed_attempts, pin_locked_at")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw new Error(`Reading the PIN failed: ${error.message}`);
  if (!data) throw new Error("security_settings row missing.");
  return {
    hash: data.pin_hash,
    hasPin: Boolean(data.pin_hash),
    failedAttempts: data.pin_failed_attempts,
    lockedAt: data.pin_locked_at ? new Date(data.pin_locked_at) : null,
  };
}

/** Saves a new PIN hash: tries back to 0, unlocked, "entered just now", any reset pass removed. */
export async function saveNewPin(userId: string, pinHash: string): Promise<void> {
  const now = new Date().toISOString();
  const { error } = await serverClient()
    .from("security_settings")
    .update({
      pin_hash: pinHash,
      pin_set_at: now,
      pin_failed_attempts: 0,
      pin_locked_at: null,
      pin_verified_at: now,
      // A used Forgot-PIN pass can never be used again.
      pin_reset_token_hash: null,
      pin_reset_expires_at: null,
    })
    .eq("user_id", userId);
  if (error) throw new Error(`Saving the PIN failed: ${error.message}`);
}

/** A right PIN: tries back to 0, and "entered just now" for the 5-minute money check. */
export async function recordRightPin(userId: string): Promise<void> {
  const { error } = await serverClient()
    .from("security_settings")
    .update({ pin_failed_attempts: 0, pin_verified_at: new Date().toISOString() })
    .eq("user_id", userId);
  if (error) throw new Error(`Recording the PIN failed: ${error.message}`);
}

/** A wrong PIN, counted in one step by the database function record_wrong_pin. */
export async function recordWrongPin(userId: string, maxTries: number): Promise<{ failedAttempts: number; isLocked: boolean }> {
  const { data, error } = await serverClient().rpc("record_wrong_pin", { p_user_id: userId, p_max_attempts: maxTries });
  if (error) throw new Error(`Recording a wrong PIN failed: ${error.message}`);
  const row = Array.isArray(data) ? data[0] : data;
  if (!row) throw new Error("record_wrong_pin returned nothing.");
  return { failedAttempts: row.failed_attempts, isLocked: row.is_locked };
}

export async function saveTwoFactorMethod(userId: string, method: "authenticator-app"): Promise<void> {
  const { error } = await serverClient().from("security_settings").update({ two_factor_method: method }).eq("user_id", userId);
  if (error) throw new Error(`Saving the two-step method failed: ${error.message}`);
}

/** Staff passed two-step: their 15-minute activity clock starts (migration 8). */
export async function startStaffActivity(userId: string): Promise<void> {
  const { error } = await serverClient().rpc("start_staff_activity", { p_user_id: userId });
  if (error) throw new Error(`Starting the staff session failed: ${error.message}`);
}

/** Log-out (or a new staff log-in): the activity clock is removed, so staff routes refuse until two-step again. */
export async function endStaffActivity(userId: string): Promise<void> {
  const { error } = await serverClient().rpc("end_staff_activity", { p_user_id: userId });
  if (error) throw new Error(`Ending the staff session failed: ${error.message}`);
}

/** Locks the app on the server: the PIN must be entered again (also ends "PIN in the last 5 minutes"). */
export async function clearPinEntered(userId: string): Promise<void> {
  const { error } = await serverClient().from("security_settings").update({ pin_verified_at: null }).eq("user_id", userId);
  if (error) throw new Error(`Locking the app failed: ${error.message}`);
}

/* ── Remembered devices ───────────────────────────────────────────────── */

/** "Forget my devices": every remembered-device note written before now stops working. */
export async function forgetRememberedDevices(userId: string): Promise<void> {
  const { error } = await serverClient()
    .from("security_settings")
    .update({ trusted_devices_reset_at: new Date().toISOString() })
    .eq("user_id", userId);
  if (error) throw new Error(`Forgetting devices failed: ${error.message}`);
}

/* ── Forgot PIN ───────────────────────────────────────────────────────── */

/** Keeps the fingerprint of a new one-time Forgot-PIN pass and when it expires. */
export async function savePinResetPass(userId: string, passHash: string, expiresAt: Date): Promise<void> {
  const { error } = await serverClient()
    .from("security_settings")
    .update({ pin_reset_token_hash: passHash, pin_reset_expires_at: expiresAt.toISOString() })
    .eq("user_id", userId);
  if (error) throw new Error(`Saving the PIN reset pass failed: ${error.message}`);
}

/** The Forgot-PIN pass fingerprint, its expiry, and the current PIN hash (to refuse the same PIN). */
export async function readPinResetPass(
  userId: string,
): Promise<{ passHash: string | null; expiresAt: Date | null; currentPinHash: string | null }> {
  const { data, error } = await serverClient()
    .from("security_settings")
    .select("pin_reset_token_hash, pin_reset_expires_at, pin_hash")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw new Error(`Reading the PIN reset pass failed: ${error.message}`);
  if (!data) throw new Error("security_settings row missing.");
  return {
    passHash: data.pin_reset_token_hash,
    expiresAt: data.pin_reset_expires_at ? new Date(data.pin_reset_expires_at) : null,
    currentPinHash: data.pin_hash,
  };
}

/* ── GET /api/me ──────────────────────────────────────────────────────── */

export type OwnAccount = {
  email: string | null;
  step: AccountStep;
  twoFactorMethod: "sms" | "authenticator-app" | "biometric" | null;
  pinEnteredAt: Date | null;
};

/**
 * The logged-in person's own account, read AS THE USER: row-level security
 * returns only their rows, and the PIN hash can't be selected at all.
 * Only the columns listed here are read; nothing secret.
 */
export async function readOwnAccount(asUser: SupabaseClient, userId: string, email: string | null): Promise<OwnAccount> {
  const [profile, security] = await Promise.all([
    asUser.from("profiles").select("account_step").eq("user_id", userId).maybeSingle(),
    asUser.from("security_settings").select("two_factor_method, pin_verified_at").eq("user_id", userId).maybeSingle(),
  ]);
  if (profile.error) throw new Error(`Reading the profile failed: ${profile.error.message}`);
  if (security.error) throw new Error(`Reading security settings failed: ${security.error.message}`);
  if (!profile.data || !isAccountStep(profile.data.account_step) || !security.data) {
    throw new Error("Profile or security row missing.");
  }
  return {
    email,
    step: profile.data.account_step,
    twoFactorMethod: security.data.two_factor_method,
    pinEnteredAt: security.data.pin_verified_at ? new Date(security.data.pin_verified_at) : null,
  };
}
