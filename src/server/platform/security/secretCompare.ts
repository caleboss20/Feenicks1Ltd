import "server-only";

import { createHash, timingSafeEqual } from "node:crypto";

/**
 * Comparing secrets safely.
 *
 * In simple words: a normal "a === b" stops at the first different letter, so
 * a clever attacker can time it and guess a secret letter by letter.
 * `sameSecret` always takes the same time (OWASP A04).
 */

/** True if both are exactly the same, compared in constant time. */
export function sameSecret(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

/** SHA-256 fingerprint in hex, e.g. to store a one-time pass without storing the pass. */
export function sha256Hex(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}
