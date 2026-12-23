import "server-only";

import { randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { AccountStep } from "@/features/auth/accountProgress";
import { SESSION_ONLY_COOKIE, sessionOnlyMarkerOptions } from "@/server/db/sessionCookies";
import { writeAudit } from "@/server/platform/audit/auditLog";
import { COMMON_MESSAGES, ExpectedProblem, HTTP_STATUS } from "@/server/platform/http/apiAnswer";
import type { RateLimitRule } from "@/server/platform/http/secureRoute";
import { takeRateLimitToken } from "@/server/platform/security/rateLimit";
import * as repository from "./identity.repository";
import { hashPin, pinMatches } from "./identity.pinHash";
import {
  contactFingerprint,
  isPinLocked,
  mayCompleteSetupAt,
  mayCreatePinAt,
  PASSWORD_RESET_PASS_SECONDS,
  PIN_MAX_WRONG_TRIES,
  pinProblem,
  sameSecret,
  TWO_STEP_CHALLENGE_SECONDS,
} from "./identity.rules";

/**
 * Identity service: the steps of each account action, in order.
 *
 *   sign up → verify email → log in → (two-step code) → PIN → finish setup
 *   log out · forgot password (request code → check code → new password)
 *
 * Supabase Auth does the hard parts (password hashing, sessions, email
 * codes, the authenticator-app check). We add: the account's step, the PIN,
 * extra rate limits per email address, and an audit line for every action.
 *
 * Security rules followed here (docs/3-security-owasp.md):
 *   - The same answer whether or not an email has an account (sign-up, code
 *     re-send, password reset), so nobody can find out who is a customer.
 *   - The same message for every failed log-in.
 *   - Every action writes an audit line; secrets are never in its details.
 *
 * Must never: write SQL (that's identity.repository.ts) or decide a rule
 * itself (that's identity.rules.ts).
 */

/** The request facts every step needs for its audit line. */
export type RequestFacts = { requestId: string; isHttps: boolean };

/* ── Messages (kept the same as the demo, so the screens read the same) ── */

export const IDENTITY_MESSAGES = {
  wrongCredentials: "Incorrect email or password. Check them and try again.",
  wrongEmailCode: "That code isn't right. Check your email and try again.",
  wrongAppCode: "That code isn't right. Use the newest code from your app.",
  wrongSetupCode: "That code isn't right. Codes change every 30 seconds, so use the newest one.",
  weakPassword: "This password is too easy to guess. Choose a different one.",
  wrongPin: "Wrong PIN. Please try again.",
  pinLocked: "Your PIN is locked after 5 wrong tries. Use Forgot PIN to choose a new one.",
  noPinYet: "You haven't created a PIN yet.",
  pinAlreadySet: "You already have a PIN. Use Forgot PIN to change it.",
  earlierStepsFirst: "Please finish the earlier steps first.",
  smsNotYet: "Text-message codes aren't available yet. Please use email.",
  resetExpired: "This reset link has expired. Please ask for a new code.",
  twoStepAlreadyOn: "Two-step verification is already on.",
} as const;

/** Extra rate limits per email address or phone number, on top of secureRoute's per-IP ones. */
export const CONTACT_LIMITS = {
  logIn: { max: 5, perSeconds: 15 * 60, by: "ip" },
  sendCode: { max: 3, perSeconds: 60 * 60, by: "ip" },
  checkCode: { max: 5, perSeconds: 15 * 60, by: "ip" },
} as const satisfies Record<string, RateLimitRule>;

/** Counts a try for this email/phone (stored as a fingerprint, never the address itself). */
async function limitPerContact(name: string, contact: string, rule: RateLimitRule): Promise<void> {
  const allowed = await takeRateLimitToken(`${name}:contact:${contactFingerprint(contact)}`, rule);
  if (!allowed) throw new ExpectedProblem(HTTP_STATUS.tooManyRequests, COMMON_MESSAGES.tooManyTries);
}

/** Supabase's own "too many emails" answer becomes our usual "too many tries". */
function isSupabaseRateLimit(error: { status?: number; code?: string } | null): boolean {
  return Boolean(error && (error.status === 429 || error.code?.startsWith("over_")));
}

/* ── "Remember me" ────────────────────────────────────────────────────── */

/** Ticked → the login cookie lasts; not ticked → it ends when the browser closes (sessionCookies.ts). */
async function applyRememberChoice(remember: boolean, facts: RequestFacts): Promise<void> {
  const cookieStore = await cookies();
  if (remember) cookieStore.delete(SESSION_ONLY_COOKIE);
  else cookieStore.set(SESSION_ONLY_COOKIE, "1", sessionOnlyMarkerOptions(facts.isHttps));
}

/* ── Sign up and email verification ───────────────────────────────────── */

export async function signUp(
  input: { email: string; password: string; remember: boolean; referralCode?: string | null },
  facts: RequestFacts,
): Promise<void> {
  await limitPerContact("auth.sign-up", input.email, CONTACT_LIMITS.sendCode);
  await applyRememberChoice(input.remember, facts);

  // Supabase stores only a hash of the password and emails the 6-digit code.
  const { data, error } = await (await repository.userClient()).auth.signUp({
    email: input.email,
    password: input.password,
  });
  if (error?.code === "weak_password") throw new ExpectedProblem(HTTP_STATUS.badRequest, IDENTITY_MESSAGES.weakPassword);
  if (isSupabaseRateLimit(error)) throw new ExpectedProblem(HTTP_STATUS.tooManyRequests, COMMON_MESSAGES.tooManyTries);
  // An existing email is NOT an error to the caller (see the note at the top).
  if (error && error.code !== "user_already_exists") throw new Error(`Sign-up failed: ${error.message}`);

  // Supabase answers an already-used email with a pretend user that has no identities.
  const isNewAccount = Boolean(data?.user && (data.user.identities?.length ?? 0) > 0);
  if (isNewAccount && data.user) {
    if (input.referralCode) await repository.saveReferralCode(data.user.id, input.referralCode);
    await writeAudit({
      action: "auth.sign-up",
      actor: { type: "user", id: data.user.id },
      requestId: facts.requestId,
      details: { referred: Boolean(input.referralCode) },
    });
  } else {
    await writeAudit({
      action: "auth.sign-up-repeated",
      actor: { type: "system" },
      requestId: facts.requestId,
      details: { contactFingerprint: contactFingerprint(input.email) },
    });
  }
}

/** Sends the sign-up code again. Same answer whether or not the email has an account. */
export async function resendEmailCode(email: string, facts: RequestFacts): Promise<void> {
  await limitPerContact("auth.verify-email-send", email, CONTACT_LIMITS.sendCode);
  const { error } = await (await repository.userClient()).auth.resend({ type: "signup", email });
  if (isSupabaseRateLimit(error)) throw new ExpectedProblem(HTTP_STATUS.tooManyRequests, COMMON_MESSAGES.tooManyTries);
  await writeAudit({
    action: "auth.verify-email-sent",
    actor: { type: "system" },
    requestId: facts.requestId,
    details: { contactFingerprint: contactFingerprint(email) },
  });
}

/** Checks the sign-up code. Right → logged in (session cookie) and the step moves on. */
export async function verifyEmailCode(input: { email: string; code: string }, facts: RequestFacts): Promise<void> {
  await limitPerContact("auth.verify-email", input.email, CONTACT_LIMITS.checkCode);
  const { data, error } = await (await repository.userClient()).auth.verifyOtp({
    email: input.email,
    token: input.code,
    type: "email",
  });
  if (error || !data.user) {
    await writeAudit({
      action: "auth.verify-email-failed",
      actor: { type: "system" },
      requestId: facts.requestId,
      details: { contactFingerprint: contactFingerprint(input.email) },
    });
    throw new ExpectedProblem(HTTP_STATUS.badRequest, IDENTITY_MESSAGES.wrongEmailCode);
  }
  await repository.advanceAccountStep(data.user.id, "kyc-investment-goals");
  await writeAudit({ action: "auth.email-verified", actor: { type: "user", id: data.user.id }, requestId: facts.requestId });
}

/* ── Log in, two-step, log out ────────────────────────────────────────── */

export type LogInOutcome =
  | { status: "signed-in"; email: string; nextStep: AccountStep }
  | {
      status: "two-factor-required";
      challenge: { token: string; method: "authenticator-app"; maskedPhone: string; expiresAt: number; rememberSession: boolean };
    };

export async function logIn(
  input: { email: string; password: string; remember: boolean },
  facts: RequestFacts,
): Promise<LogInOutcome> {
  // 5 tries per email address in 15 minutes, whichever IP they come from (OWASP A07).
  await limitPerContact("auth.log-in", input.email, CONTACT_LIMITS.logIn);
  await applyRememberChoice(input.remember, facts);

  const supabase = await repository.userClient();
  const { data, error } = await supabase.auth.signInWithPassword({ email: input.email, password: input.password });

  // Right password, email not verified yet: carry on at "verify email", as the demo does.
  if (error?.code === "email_not_confirmed") return { status: "signed-in", email: input.email, nextStep: "verify-email" };

  if (error || !data.user) {
    if (error && error.code !== "invalid_credentials" && !isSupabaseRateLimit(error)) {
      throw new Error(`Log-in failed: ${error.message}`);
    }
    await writeAudit({
      action: "auth.log-in-failed",
      actor: { type: "system" },
      requestId: facts.requestId,
      details: { contactFingerprint: contactFingerprint(input.email) },
    });
    // One message for every failure: never "no such email" vs "wrong password".
    throw new ExpectedProblem(HTTP_STATUS.unauthorized, IDENTITY_MESSAGES.wrongCredentials);
  }

  const userId = data.user.id;
  const { data: level } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  if (level?.nextLevel === "aal2" && level.currentLevel !== "aal2") {
    // Password right, two-step on: the session stays at AAL1, which money routes refuse.
    await writeAudit({ action: "auth.log-in-password-ok", actor: { type: "user", id: userId }, requestId: facts.requestId });
    return {
      status: "two-factor-required",
      challenge: {
        // The server finds the user's own authenticator itself; this is only a label.
        token: "aal2",
        method: "authenticator-app",
        maskedPhone: "",
        expiresAt: Date.now() + TWO_STEP_CHALLENGE_SECONDS * 1000,
        rememberSession: input.remember,
      },
    };
  }

  const nextStep = await repository.readAccountStep(supabase, userId);
  await writeAudit({ action: "auth.log-in", actor: { type: "user", id: userId }, requestId: facts.requestId });
  return { status: "signed-in", email: data.user.email ?? input.email, nextStep };
}

/** Checks the authenticator-app code for a log-in. Right → the session becomes AAL2. */
export async function verifyLogInCode(userId: string, code: string, facts: RequestFacts): Promise<AccountStep> {
  const supabase = await repository.userClient();
  const factor = await verifiedAuthenticator(supabase);
  if (!factor) throw new ExpectedProblem(HTTP_STATUS.badRequest, IDENTITY_MESSAGES.wrongAppCode);

  const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: factor.id, code });
  if (error) {
    await writeAudit({ action: "auth.two-step-failed", actor: { type: "user", id: userId }, requestId: facts.requestId });
    throw new ExpectedProblem(HTTP_STATUS.badRequest, IDENTITY_MESSAGES.wrongAppCode);
  }
  await writeAudit({ action: "auth.two-step-passed", actor: { type: "user", id: userId }, requestId: facts.requestId });
  return repository.readAccountStep(supabase, userId);
}

async function verifiedAuthenticator(supabase: SupabaseClient) {
  const { data, error } = await supabase.auth.mfa.listFactors();
  if (error) throw new Error(`Listing two-step factors failed: ${error.message}`);
  return data.totp[0] ?? null; // data.totp holds verified authenticator factors only
}

/** Ends this browser's session (other devices stay logged in). */
export async function logOut(facts: RequestFacts): Promise<void> {
  const supabase = await repository.userClient();
  const { data } = await supabase.auth.getUser();
  await supabase.auth.signOut({ scope: "local" });
  (await cookies()).delete(SESSION_ONLY_COOKIE);
  if (data.user) {
    await writeAudit({ action: "auth.log-out", actor: { type: "user", id: data.user.id }, requestId: facts.requestId });
  }
}

/* ── Forgot password ──────────────────────────────────────────────────── */

/**
 * After a right reset code, the browser gets a short "reset pass" in an
 * httpOnly cookie that only the reset routes receive. Page scripts can't read
 * it. The screen holds only a random label (`resetToken`) that must match it.
 */
const RESET_PASS_COOKIE = "feenicks-password-reset";
const RESET_PASS_PATH = "/api/auth/password-reset";

export async function requestPasswordReset(input: { method: "sms" | "email"; contact: string }, facts: RequestFacts) {
  // SMS waits for an SMS provider (docs/4-decisions.md).
  if (input.method === "sms") throw new ExpectedProblem(HTTP_STATUS.badRequest, IDENTITY_MESSAGES.smsNotYet);
  await limitPerContact("auth.password-reset-request", input.contact, CONTACT_LIMITS.sendCode);
  const { error } = await repository.cookielessClient().auth.resetPasswordForEmail(input.contact.toLowerCase());
  if (isSupabaseRateLimit(error)) throw new ExpectedProblem(HTTP_STATUS.tooManyRequests, COMMON_MESSAGES.tooManyTries);
  // Any other problem is not shown: the answer is the same whether or not the email has an account.
  await writeAudit({
    action: "auth.password-reset-requested",
    actor: { type: "system" },
    requestId: facts.requestId,
    details: { contactFingerprint: contactFingerprint(input.contact) },
  });
}

export async function verifyPasswordResetCode(input: { contact: string; code: string }, facts: RequestFacts): Promise<string> {
  await limitPerContact("auth.password-reset-verify", input.contact, CONTACT_LIMITS.checkCode);
  const { data, error } = await repository.cookielessClient().auth.verifyOtp({
    email: input.contact.toLowerCase(),
    token: input.code,
    type: "recovery",
  });
  if (error || !data.session || !data.user) {
    await writeAudit({
      action: "auth.password-reset-code-failed",
      actor: { type: "system" },
      requestId: facts.requestId,
      details: { contactFingerprint: contactFingerprint(input.contact) },
    });
    throw new ExpectedProblem(HTTP_STATUS.badRequest, IDENTITY_MESSAGES.wrongEmailCode);
  }

  const label = randomBytes(24).toString("base64url");
  (await cookies()).set(RESET_PASS_COOKIE, `${label}.${data.session.access_token}`, {
    httpOnly: true,
    secure: facts.isHttps,
    sameSite: "strict",
    path: RESET_PASS_PATH,
    maxAge: PASSWORD_RESET_PASS_SECONDS,
  });
  await writeAudit({ action: "auth.password-reset-code-ok", actor: { type: "user", id: data.user.id }, requestId: facts.requestId });
  return label;
}

/** Saves the new password, then logs the account out everywhere (a reset means "someone may know the old one"). */
export async function completePasswordReset(input: { resetToken: string; newPassword: string }, facts: RequestFacts) {
  const cookieStore = await cookies();
  const pass = cookieStore.get(RESET_PASS_COOKIE)?.value ?? "";
  const dot = pass.indexOf(".");
  const label = dot > 0 ? pass.slice(0, dot) : "";
  const accessToken = dot > 0 ? pass.slice(dot + 1) : "";
  if (!label || !sameSecret(label, input.resetToken)) {
    throw new ExpectedProblem(HTTP_STATUS.unauthorized, IDENTITY_MESSAGES.resetExpired);
  }

  const server = repository.serverClient();
  // Supabase checks the pass is real and not expired.
  const { data: owner, error: ownerError } = await server.auth.getUser(accessToken);
  if (ownerError || !owner.user) throw new ExpectedProblem(HTTP_STATUS.unauthorized, IDENTITY_MESSAGES.resetExpired);

  const { error } = await server.auth.admin.updateUserById(owner.user.id, { password: input.newPassword });
  if (error?.code === "weak_password") throw new ExpectedProblem(HTTP_STATUS.badRequest, IDENTITY_MESSAGES.weakPassword);
  if (error) throw new Error(`Saving the new password failed: ${error.message}`);

  await server.auth.admin.signOut(accessToken, "global");
  cookieStore.delete({ name: RESET_PASS_COOKIE, path: RESET_PASS_PATH });
  await writeAudit({ action: "auth.password-reset", actor: { type: "user", id: owner.user.id }, requestId: facts.requestId });
}

/* ── PIN ──────────────────────────────────────────────────────────────── */

/**
 * What the PIN steps need from the outside, passed in so tests can use fakes
 * (identity.test.ts). Live code uses `livePinConnections`.
 */
export type PinConnections = {
  readStep: (userId: string) => Promise<AccountStep>;
  readStoredPin: typeof repository.readStoredPin;
  saveNewPin: typeof repository.saveNewPin;
  recordRightPin: typeof repository.recordRightPin;
  recordWrongPin: typeof repository.recordWrongPin;
  advanceAccountStep: typeof repository.advanceAccountStep;
  audit: typeof writeAudit;
  hashPin: typeof hashPin;
  pinMatches: typeof pinMatches;
};

export const livePinConnections: PinConnections = {
  readStep: async (userId) => repository.readAccountStep(await repository.userClient(), userId),
  readStoredPin: repository.readStoredPin,
  saveNewPin: repository.saveNewPin,
  recordRightPin: repository.recordRightPin,
  recordWrongPin: repository.recordWrongPin,
  advanceAccountStep: repository.advanceAccountStep,
  audit: writeAudit,
  hashPin,
  pinMatches,
};

/** Creates the first PIN (registration). Changing it later goes through Forgot PIN. */
export async function createPin(userId: string, pin: string, facts: RequestFacts, use: PinConnections = livePinConnections) {
  const problem = pinProblem(pin);
  if (problem) throw new ExpectedProblem(HTTP_STATUS.badRequest, problem);
  if (!mayCreatePinAt(await use.readStep(userId))) {
    throw new ExpectedProblem(HTTP_STATUS.forbidden, IDENTITY_MESSAGES.earlierStepsFirst);
  }
  if ((await use.readStoredPin(userId)).hasPin) throw new ExpectedProblem(HTTP_STATUS.badRequest, IDENTITY_MESSAGES.pinAlreadySet);

  await use.saveNewPin(userId, await use.hashPin(pin));
  await use.advanceAccountStep(userId, "two-factor");
  await use.audit({ action: "security.pin-created", actor: { type: "user", id: userId }, requestId: facts.requestId });
}

/**
 * Checks the PIN. Right → "entered just now" (money actions need this within
 * 5 minutes). Wrong 5 times in a row → locked until reset.
 */
export async function verifyPin(userId: string, pin: string, facts: RequestFacts, use: PinConnections = livePinConnections) {
  const stored = await use.readStoredPin(userId);
  if (!stored.hasPin || !stored.hash) throw new ExpectedProblem(HTTP_STATUS.badRequest, IDENTITY_MESSAGES.noPinYet);
  if (isPinLocked(stored)) throw new ExpectedProblem(HTTP_STATUS.forbidden, IDENTITY_MESSAGES.pinLocked);

  if (await use.pinMatches(stored.hash, pin)) {
    await use.recordRightPin(userId);
    await use.audit({ action: "security.pin-verified", actor: { type: "user", id: userId }, requestId: facts.requestId });
    return;
  }

  const result = await use.recordWrongPin(userId, PIN_MAX_WRONG_TRIES);
  await use.audit({
    action: result.isLocked ? "security.pin-locked" : "security.pin-wrong",
    actor: { type: "user", id: userId },
    requestId: facts.requestId,
    details: { wrongTriesInARow: result.failedAttempts },
  });
  throw result.isLocked
    ? new ExpectedProblem(HTTP_STATUS.forbidden, IDENTITY_MESSAGES.pinLocked)
    : new ExpectedProblem(HTTP_STATUS.badRequest, IDENTITY_MESSAGES.wrongPin);
}

/* ── Authenticator app (two-step) and finishing setup ─────────────────── */

/** Starts authenticator setup: a new secret from Supabase, shown once as a QR code. */
export async function startAuthenticatorSetup(userId: string, facts: RequestFacts) {
  const supabase = await repository.userClient();
  const { data: factors, error: listError } = await supabase.auth.mfa.listFactors();
  if (listError) throw new Error(`Listing two-step factors failed: ${listError.message}`);
  if (factors.totp.length > 0) throw new ExpectedProblem(HTTP_STATUS.badRequest, IDENTITY_MESSAGES.twoStepAlreadyOn);

  // Unfinished earlier tries are removed first, so only one waits at a time.
  for (const factor of factors.all) {
    if (factor.factor_type === "totp" && factor.status === "unverified") await supabase.auth.mfa.unenroll({ factorId: factor.id });
  }

  const { data, error } = await supabase.auth.mfa.enroll({ factorType: "totp", issuer: "Feenicks1" });
  if (error || !data) throw new Error(`Starting authenticator setup failed: ${error?.message}`);
  await writeAudit({ action: "security.two-factor-setup-started", actor: { type: "user", id: userId }, requestId: facts.requestId });
  return { secret: data.totp.secret, otpAuthUri: data.totp.uri };
}

/** Confirms authenticator setup with a code from the app: two-step is on and registration is finished. */
export async function confirmAuthenticatorSetup(userId: string, code: string, facts: RequestFacts) {
  const supabase = await repository.userClient();
  const { data: factors, error: listError } = await supabase.auth.mfa.listFactors();
  if (listError) throw new Error(`Listing two-step factors failed: ${listError.message}`);
  const pending = factors.all.find((factor) => factor.factor_type === "totp" && factor.status === "unverified");
  if (!pending) throw new ExpectedProblem(HTTP_STATUS.badRequest, IDENTITY_MESSAGES.wrongSetupCode);

  const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: pending.id, code });
  if (error) throw new ExpectedProblem(HTTP_STATUS.badRequest, IDENTITY_MESSAGES.wrongSetupCode);

  await repository.saveTwoFactorMethod(userId, "authenticator-app");
  await repository.advanceAccountStep(userId, "complete");
  await writeAudit({ action: "security.two-factor-on", actor: { type: "user", id: userId }, requestId: facts.requestId });
}

/** Two-step set up or skipped: registration is finished. */
export async function completeAccountSetup(userId: string, facts: RequestFacts) {
  const step = repository.readAccountStep(await repository.userClient(), userId);
  if (!mayCompleteSetupAt(await step)) throw new ExpectedProblem(HTTP_STATUS.forbidden, IDENTITY_MESSAGES.earlierStepsFirst);
  await repository.advanceAccountStep(userId, "complete");
  await writeAudit({ action: "account.setup-complete", actor: { type: "user", id: userId }, requestId: facts.requestId });
}
