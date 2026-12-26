import { IS_DEMO_MODE } from "./demoMode";

/**
 * One-time verification code settings, shared by every code screen
 * (email verification after sign-up, password reset, later phone checks).
 */

/**
 * How many digits an email code has. Demo: 4 boxes, as in the design.
 * Live: 6, because Supabase Auth's email codes are 6 to 10 digits long and
 * can't be 4. Decided by the backend developer on 25 Dec 2026 (docs/4-decisions.md).
 */
export const VERIFICATION_CODE_LENGTH = IS_DEMO_MODE ? 4 : 6;

/** Digits in a two-factor (2FA) code, sent by SMS or shown in an authenticator app. */
export const TWO_FACTOR_CODE_LENGTH = 6;

/** Seconds the user must wait before asking for a new code. */
export const RESEND_CODE_AFTER_SECONDS = 60;
