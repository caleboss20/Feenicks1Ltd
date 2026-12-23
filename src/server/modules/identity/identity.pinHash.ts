import "server-only";

import { hash, verify } from "@node-rs/argon2";

/**
 * PIN hashing with Argon2id.
 *
 * In simple words: we never keep the 4 digits. We keep a scrambled version
 * (a "hash") that can't be turned back into the PIN. To check a PIN, we
 * scramble what was typed the same way and compare. Argon2id is a slow,
 * memory-hungry scrambler on purpose: a 4-digit PIN has only 10,000
 * possibilities, so a fast scrambler could be cracked in a split second if the
 * database ever leaked. Each hash also gets its own random "salt", so two
 * people with the same PIN get different hashes.
 *
 * Settings: OWASP's Password Storage Cheat Sheet recommends at least 19 MiB of
 * memory, 2 passes and 1 lane for Argon2id. That is what we use (the
 * library's own defaults today, written out so they can't change quietly).
 *
 * Must never: log, return or store the PIN itself.
 */

/** OWASP minimum for Argon2id: 19 MiB of memory, 2 passes, 1 lane. */
const ARGON2ID_SETTINGS = {
  algorithm: 2, // 2 = Argon2id in @node-rs/argon2
  memoryCost: 19 * 1024, // in KiB
  timeCost: 2,
  parallelism: 1,
} as const;

/** Makes a new hash, e.g. "$argon2id$v=19$m=19456,t=2,p=1$…". */
export function hashPin(pin: string): Promise<string> {
  return hash(pin, ARGON2ID_SETTINGS);
}

/** True if the PIN matches the stored hash. A broken hash counts as "no" (fail closed). */
export async function pinMatches(storedHash: string, pin: string): Promise<boolean> {
  try {
    return await verify(storedHash, pin);
  } catch {
    return false;
  }
}
