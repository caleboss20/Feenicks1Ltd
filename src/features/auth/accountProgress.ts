import { ROUTES } from "@/config/routes";

/**
 * How far a user has got through registration, in order. The server
 * stores this for each account and returns it on log-in, so the user
 * carries on exactly where they left off (on any device).
 *
 *   verify-email          signed up, email not verified yet
 *   kyc-investment-goals  email verified → "Why are you investing?"
 *   kyc-profile           goals done → "Fill Your Profile"
 *   kyc-verify-identity   profile saved → ID document + selfie
 *   create-pin            ID and selfie sent → create the security PIN
 *   two-factor            PIN set → choose 2FA (or skip)
 *   complete              all done → enter PIN on each log-in, then the dashboard
 *
 * Steps only move forward. Going back to an earlier screen never moves
 * the account backwards.
 *
 * The profile comes before the ID check (decision 19, 25 Dec 2026): Smile ID
 * needs the customer's name when the selfie is sent. The database keeps the
 * same order (account_step_position, migration 7).
 */
export const ACCOUNT_STEPS = [
  "verify-email",
  "kyc-investment-goals",
  "kyc-profile",
  "kyc-verify-identity",
  "create-pin",
  "two-factor",
  "complete",
] as const;

export type AccountStep = (typeof ACCOUNT_STEPS)[number];

/** True if `step` comes after `than` in the registration order. */
export function isStepAfter(step: AccountStep, than: AccountStep): boolean {
  return ACCOUNT_STEPS.indexOf(step) > ACCOUNT_STEPS.indexOf(than);
}

/**
 * The screen where each step resumes.
 * Note: the ID-document part resumes at its intro ("Let's Verify Your
 * Identity"), because photos taken before leaving are not kept.
 */
const STEP_ROUTES: Record<AccountStep, string> = {
  "verify-email": ROUTES.verifyEmail,
  "kyc-investment-goals": ROUTES.kycInvestmentGoals,
  "kyc-verify-identity": ROUTES.kycVerifyIdentity,
  "kyc-profile": ROUTES.kycProfile,
  "create-pin": ROUTES.createPin,
  "two-factor": ROUTES.twoFactor,
  // Fully registered: confirm it's them with the PIN, then the dashboard.
  complete: ROUTES.enterPin,
};

/**
 * First screen once registration is finished (2FA set up or skipped):
 * the start-investing intro (risk profile → packages), shown only then.
 * Later log-ins go Enter PIN → dashboard.
 */
export const FIRST_SCREEN_AFTER_REGISTRATION = ROUTES.startInvesting;

/**
 * Where "Fill Your Profile" leads. Normally the ID check. Someone who sent
 * their ID and selfie before the order changed (they were waiting at the
 * profile) goes straight on to the PIN.
 */
export function stepAfterProfile(idCheckAlreadySent: boolean): AccountStep {
  return idCheckAlreadySent ? "create-pin" : "kyc-verify-identity";
}

/**
 * A step saved before the order changed, read in the new order. Someone
 * waiting at the ID check without a profile goes to the profile first, so
 * nobody skips it (the database did the same in migration 7).
 */
export function stepInNewOrder(step: AccountStep, hasProfile: boolean): AccountStep {
  return step === "kyc-verify-identity" && !hasProfile ? "kyc-profile" : step;
}

/** Where to send a user right after logging in. */
export function getRouteForStep(step: AccountStep): string {
  return STEP_ROUTES[step];
}
