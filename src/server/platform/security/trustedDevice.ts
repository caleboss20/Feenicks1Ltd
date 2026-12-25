import "server-only";

import { createHmac } from "node:crypto";
import { sameSecret } from "./secretCompare";

/**
 * "Remember this device" for two-step login (decision of 25 Dec 2026).
 *
 * In simple words: after a right two-step code with "Remember this device"
 * ticked, the browser gets a sealed note: "this browser belongs to user 123,
 * written on 25 Dec, good until 24 Jan". The seal (an HMAC signature) is made
 * with a secret only our server knows, so the note can't be forged or moved to
 * another account. While the note is good, log-in on that browser skips the
 * code. Supabase has no such feature, so we keep the note ourselves.
 *
 * A note stops working when:
 *   - 30 days have passed (REMEMBER_DEVICE_DAYS, the same as the screen says)
 *   - the user signs out their other devices, or resets their password: the
 *     server notes the time, and every note written before it is refused
 *   - the secret is missing or changed: then no note is accepted (fail closed)
 *
 * The cookie is httpOnly (page scripts can't read it), Secure, SameSite=Strict,
 * and sent only to /api.
 *
 * Must never: accept a note without checking the seal, the user, the date and
 * the "forget devices" time. This file only seals and reads notes; the
 * callers check the "forget devices" time from the database.
 */

export const TRUSTED_DEVICE_COOKIE = "feenicks-trusted-device";
export const REMEMBER_DEVICE_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;
/** Version of the note's format, so it can change later without confusion. */
const FORMAT = "v1";

export type TrustedDeviceNote = { userId: string; issuedAt: number; expiresAt: number };

function seal(body: string, secret: string): string {
  return createHmac("sha256", secret).update(`${FORMAT}.${body}`).digest("base64url");
}

/** Writes a sealed note for this user, good for 30 days from `now`. */
export function createTrustedDeviceNote(userId: string, secret: string, now: number = Date.now()): string {
  const note: TrustedDeviceNote = { userId, issuedAt: now, expiresAt: now + REMEMBER_DEVICE_DAYS * DAY_MS };
  const body = Buffer.from(JSON.stringify(note)).toString("base64url");
  return `${FORMAT}.${body}.${seal(body, secret)}`;
}

/**
 * Reads a note and says whether it lets THIS user skip the code now.
 * `forgottenBefore`: the user's "forget my devices" time, or null.
 */
export function isTrustedDeviceFor(
  cookieValue: string | undefined,
  expected: { userId: string; secret: string | null; forgottenBefore: Date | null; now?: number },
): boolean {
  if (!cookieValue || !expected.secret) return false;
  const [format, body, signature, ...extra] = cookieValue.split(".");
  if (format !== FORMAT || !body || !signature || extra.length > 0) return false;
  if (!sameSecret(signature, seal(body, expected.secret))) return false;

  let note: Partial<TrustedDeviceNote>;
  try {
    note = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
  } catch {
    return false;
  }
  const now = expected.now ?? Date.now();
  return (
    note.userId === expected.userId &&
    typeof note.issuedAt === "number" &&
    typeof note.expiresAt === "number" &&
    note.expiresAt > now &&
    note.issuedAt <= now &&
    (expected.forgottenBefore === null || note.issuedAt > expected.forgottenBefore.getTime())
  );
}

/** The cookie's settings. */
export function trustedDeviceCookieOptions(isHttps: boolean) {
  return {
    httpOnly: true,
    secure: isHttps,
    sameSite: "strict" as const,
    path: "/api",
    maxAge: REMEMBER_DEVICE_DAYS * 24 * 60 * 60,
  };
}
