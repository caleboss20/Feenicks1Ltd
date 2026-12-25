import { getFromApi } from "@/lib/apiClient";
import { ACCOUNT_STEPS, type AccountStep } from "./accountProgress";
import type { CurrentAccount, CurrentAccountState } from "./useCurrentAccount";

/**
 * Who is logged in, when demo mode is OFF: asked from our server
 * (GET /api/me) instead of the demo store in this browser.
 *
 * In simple words: the screens ask "who is here?" many times. This file asks
 * the server once, keeps the answer, and tells the screens when it changes.
 * After anything that changes it (log-in, PIN, lock, log-out), the service
 * files call `refreshCurrentAccount()`.
 *
 * The login lives in an httpOnly cookie, so this file never sees a session or
 * a token. The server sends only the person's own, non-secret details.
 *
 * Details the server doesn't keep yet (name, phone, picture, investor
 * profile, chosen package) come back empty: they arrive with KYC and the
 * profile (build steps 3 and later).
 */

/** What GET /api/me sends (identity.service.ts → readMyAccount). */
type MeAnswer = {
  account: {
    email: string | null;
    step: AccountStep;
    twoFactorMethod: CurrentAccount["twoFactorMethod"];
    /** When the PIN was entered (ms), or null while locked. */
    pinEnteredAt: number | null;
  };
};

const LOADING: CurrentAccountState = { status: "loading" };
const SIGNED_OUT: CurrentAccountState = { status: "signed-out" };

let state: CurrentAccountState = LOADING;
let pending: Promise<void> | null = null;
const listeners = new Set<() => void>();

function setState(next: CurrentAccountState) {
  state = next;
  for (const listener of listeners) listener();
}

function toCurrentAccount(answer: MeAnswer["account"]): CurrentAccount {
  return {
    email: answer.email ?? "",
    fullName: null,
    firstName: null,
    username: null,
    phone: null,
    avatarUrl: null,
    hasBiometrics: false,
    riskLevel: null,
    twoFactorMethod: answer.twoFactorMethod,
    investorSegment: null,
    chosenPackageId: null,
    step: (ACCOUNT_STEPS as readonly string[]).includes(answer.step) ? answer.step : "verify-email",
    hasFinishedOnboarding: false,
    isUnlocked: answer.pinEnteredAt !== null,
    unlockedAt: answer.pinEnteredAt,
  };
}

/** Asks the server again. Any failure counts as "not logged in" (fail closed). */
export function refreshCurrentAccount(): Promise<void> {
  pending ??= getFromApi<MeAnswer>("/api/me")
    .then((answer) => setState(answer.ok ? { status: "signed-in", account: toCurrentAccount(answer.account) } : SIGNED_OUT))
    .finally(() => {
      pending = null;
    });
  return pending;
}

/** After log-out: nobody is here, no need to ask. */
export function forgetCurrentAccount() {
  setState(SIGNED_OUT);
}

export function subscribeToLiveAccount(listener: () => void) {
  listeners.add(listener);
  if (state === LOADING) void refreshCurrentAccount();
  return () => {
    listeners.delete(listener);
  };
}

export const readLiveAccount = () => state;
export const readLiveAccountOnServer = () => LOADING;
