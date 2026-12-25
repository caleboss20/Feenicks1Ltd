import "server-only";

import { z } from "zod";
import { loginSchema, passwordSchema, signUpSchema } from "@/features/auth/authValidation";
import { resetMethodSchema } from "@/features/forgot-password/passwordResetValidation";

/**
 * What valid input looks like for each identity route (zod).
 *
 * Sign-up, log-in and the new password reuse the screens' own schemas
 * (authValidation.ts), so the password rules are the same on the phone and on
 * the server. Everything here is checked again on the server, whatever the
 * phone already checked (OWASP A06).
 *
 * Must never: trust a value because the screen checked it.
 */

/** A one-time code from an email or an authenticator app: 6 to 10 digits. */
const oneTimeCode = z.string().regex(/^\d{6,10}$/);

const email = z.string().trim().toLowerCase().pipe(z.email()).pipe(z.string().max(254));

/** The friend's invite code, as made by referralService.ts ("F1" and up to 6 letters or digits). */
const referralCode = z.string().regex(/^F1[A-Z0-9]{1,6}$/);

export const signUpInput = signUpSchema.extend({
  // Long passwords are fine; huge ones only cost us hashing time.
  password: passwordSchema.pipe(z.string().max(72)),
  referralCode: referralCode.nullish(),
});

export const emailOnlyInput = z.object({ email });

export const verifyEmailInput = z.object({ email, code: oneTimeCode });

export const logInInput = loginSchema.extend({ password: z.string().min(1).max(72) });

/** Staff log-in: no "remember me" (a staff session always ends with the browser). */
export const staffLogInInput = z.object({
  email: z.string().trim().toLowerCase().max(254).pipe(z.email()),
  password: z.string().min(1).max(72),
});

export const twoStepCodeInput = z.object({
  /** Kept for the screen's shape; the server finds the user's own factor itself. */
  challengeToken: z.string().max(100).optional(),
  code: z.string().regex(/^\d{6}$/),
  rememberDevice: z.boolean().optional(),
});

export const resetRequestInput = z.object({
  method: resetMethodSchema,
  contact: z.string().trim().min(3).max(254),
});

export const resetVerifyInput = z.object({ contact: z.string().trim().min(3).max(254), code: oneTimeCode });

export const resetCompleteInput = z.object({
  resetToken: z.string().min(16).max(100),
  newPassword: passwordSchema.pipe(z.string().max(72)),
});

/** 4 digits. Weak PINs are refused with a reason by identity.rules.ts, not here. */
export const pinInput = z.object({ pin: z.string().max(10) });

export const authenticatorCodeInput = z.object({ code: z.string().regex(/^\d{6}$/) });

/** Forgot PIN: the 6-digit code from the email. */
export const pinResetCodeInput = z.object({ code: z.string().regex(/^\d{6}$/) });

/** Forgot PIN: the one-time pass (43 characters of base64url) and the new PIN. */
export const pinResetInput = z.object({
  resetToken: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  pin: z.string().max(10),
});
