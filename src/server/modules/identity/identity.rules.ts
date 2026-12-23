import "server-only";

import { createHash, timingSafeEqual } from "node:crypto";
import { ACCOUNT_STEPS, isStepAfter, type AccountStep } from "@/features/auth/accountProgress";
import { getPinWeakness, PIN_LENGTH } from "@/features/security/pinValidation";

/**
 * Identity rules: pure questions about accounts, answered without the
 * database or the network. "Is this PIN allowed?", "Is the PIN locked?",
 * "May this step happen now?".
 *
 * Uses the same rules as the screens (accountProgress.ts, pinValidation.ts),
 * so the app and the server can never disagree.
 *
 * Must never: read or write the database, or call Supabase. That belongs in
 * identity.repository.ts.
 */

/** Wrong PINs in a row before the PIN locks (docs/2-backend-architecture.md, 2.3). */
export const PIN_MAX_WRONG_TRIES = 5;

/** A log-in waiting for its two-step code must be finished within 10 minutes (same as the screen). */
export const TWO_STEP_CHALLENGE_SECONDS = 10 * 60;

/** How long the password-reset pass (after a correct code) stays usable: 10 minutes. */
export const PASSWORD_RESET_PASS_SECONDS = 10 * 60;

/**
 * Why a PIN can't be used, or null if it's fine. The server checks again
 * even though the screen already did: the phone can be changed by its owner
 * (OWASP A06).
 */
export function pinProblem(pin: string): string | null {
  if (!new RegExp(`^\\d{${PIN_LENGTH}}$`).test(pin)) return `Your PIN must be ${PIN_LENGTH} digits.`;
  // The birth date isn't known to the server yet (KYC, build step 3), so only
  // the other weakness checks run here for now.
  return getPinWeakness(pin);
}

/** The PIN's state as the rules need it. */
export type PinState = {
  hasPin: boolean;
  failedAttempts: number;
  lockedAt: Date | null;
};

/** Locked after 5 wrong tries in a row, until the PIN is reset. */
export function isPinLocked(state: PinState): boolean {
  return state.lockedAt !== null || state.failedAttempts >= PIN_MAX_WRONG_TRIES;
}

/**
 * Creating a PIN is allowed from the "create-pin" step on, so a new account
 * can't skip identity checks by jumping straight to the PIN.
 */
export function mayCreatePinAt(step: AccountStep): boolean {
  return step === "create-pin" || isStepAfter(step, "create-pin");
}

/** "Finish setup" (two-step done or skipped) is allowed from the "two-factor" step on. */
export function mayCompleteSetupAt(step: AccountStep): boolean {
  return step === "two-factor" || step === "complete";
}

export function isAccountStep(value: unknown): value is AccountStep {
  return typeof value === "string" && (ACCOUNT_STEPS as readonly string[]).includes(value);
}

/**
 * The rate-limit name for an email or phone number: a short fingerprint
 * (SHA-256), so the counters table never holds people's contact details.
 * "Ama@X.com " and "ama@x.com" give the same fingerprint.
 */
export function contactFingerprint(contact: string): string {
  return createHash("sha256").update(contact.trim().toLowerCase()).digest("hex").slice(0, 32);
}

/** Compares two short secrets in constant time, so the time taken gives nothing away. */
export function sameSecret(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}
