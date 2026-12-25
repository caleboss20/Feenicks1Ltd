import { describe, expect, it, vi } from "vitest";
import { ExpectedProblem } from "@/server/platform/http/apiAnswer";
import { hashPin, pinMatches } from "./identity.pinHash";
import { contactFingerprint, isPinLocked, mayCompleteSetupAt, mayCreatePinAt, pinProblem, sameSecret } from "./identity.rules";
import { logInInput, pinInput, resetCompleteInput, signUpInput, verifyEmailInput } from "./identity.schema";
import { sha256Hex } from "@/server/platform/security/secretCompare";
import {
  createPin,
  IDENTITY_MESSAGES,
  resetPinWithPass,
  verifyPin,
  type PinConnections,
  type PinResetConnections,
} from "./identity.service";

/**
 * Tests for the identity module: the pure rules, the input checks, and the
 * PIN steps with fake connections (no Supabase needed). The Supabase Auth
 * calls themselves (sign-up, log-in, codes) are Supabase's own, tested by it;
 * they are checked by hand against the real project (docs/build-log.md).
 */

const AMA = "22222222-2222-2222-2222-222222222222";
const FACTS = { requestId: "K7Q2M9XD", isHttps: true };

describe("identity rules", () => {
  it("refuses weak or wrongly shaped PINs, with a reason", () => {
    expect(pinProblem("1111")).toMatch(/repeating/);
    expect(pinProblem("1234")).toMatch(/sequences/);
    expect(pinProblem("123")).toMatch(/4 digits/);
    expect(pinProblem("12a4")).toMatch(/4 digits/);
    expect(pinProblem("4821")).toBeNull();
  });

  it("locks the PIN at 5 wrong tries, or once a lock time is set", () => {
    expect(isPinLocked({ hasPin: true, failedAttempts: 4, lockedAt: null })).toBe(false);
    expect(isPinLocked({ hasPin: true, failedAttempts: 5, lockedAt: null })).toBe(true);
    expect(isPinLocked({ hasPin: true, failedAttempts: 0, lockedAt: new Date() })).toBe(true);
  });

  it("allows creating a PIN only from the create-pin step on", () => {
    expect(mayCreatePinAt("kyc-profile")).toBe(false);
    expect(mayCreatePinAt("create-pin")).toBe(true);
    expect(mayCreatePinAt("complete")).toBe(true);
    expect(mayCompleteSetupAt("create-pin")).toBe(false);
    expect(mayCompleteSetupAt("two-factor")).toBe(true);
  });

  it("fingerprints an email the same way whatever its case or spaces, without keeping it", () => {
    const fingerprint = contactFingerprint(" Ama@Example.com ");
    expect(fingerprint).toBe(contactFingerprint("ama@example.com"));
    expect(fingerprint).toMatch(/^[0-9a-f]{32}$/);
    expect(fingerprint).not.toContain("ama");
  });

  it("compares secrets exactly", () => {
    expect(sameSecret("abc", "abc")).toBe(true);
    expect(sameSecret("abc", "abd")).toBe(false);
    expect(sameSecret("abc", "abcd")).toBe(false);
  });
});

describe("identity input checks", () => {
  it("applies the same password rules as the sign-up screen", () => {
    expect(signUpInput.safeParse({ email: "ama@example.com", password: "short1", remember: true }).success).toBe(false);
    expect(signUpInput.safeParse({ email: "ama@example.com", password: "goodpass1", remember: true }).success).toBe(true);
  });

  it("accepts only a well-formed invite code", () => {
    const base = { email: "ama@example.com", password: "goodpass1", remember: false };
    expect(signUpInput.safeParse({ ...base, referralCode: "F1AB12" }).success).toBe(true);
    expect(signUpInput.safeParse({ ...base, referralCode: "<script>" }).success).toBe(false);
  });

  it("cleans the email and refuses huge passwords", () => {
    const parsed = logInInput.parse({ email: " Ama@Example.com ", password: "x", remember: true });
    expect(parsed.email).toBe("ama@example.com");
    expect(logInInput.safeParse({ email: "a@b.co", password: "x".repeat(73), remember: true }).success).toBe(false);
  });

  it("accepts only digit codes of 6 to 10", () => {
    expect(verifyEmailInput.safeParse({ email: "a@b.co", code: "123456" }).success).toBe(true);
    expect(verifyEmailInput.safeParse({ email: "a@b.co", code: "1234" }).success).toBe(false);
    expect(verifyEmailInput.safeParse({ email: "a@b.co", code: "12 456" }).success).toBe(false);
  });

  it("needs a real reset token and a strong new password", () => {
    expect(resetCompleteInput.safeParse({ resetToken: "short", newPassword: "goodpass1" }).success).toBe(false);
    expect(resetCompleteInput.safeParse({ resetToken: "x".repeat(32), newPassword: "weak" }).success).toBe(false);
    expect(pinInput.safeParse({ pin: "4821" }).success).toBe(true);
  });
});

describe("PIN hashing (Argon2id)", () => {
  it("never keeps the PIN, gives a new hash each time, and checks it", async () => {
    const first = await hashPin("4821");
    const second = await hashPin("4821");
    expect(first).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
    expect(first).not.toContain("4821");
    expect(first).not.toBe(second); // a new random salt each time
    expect(await pinMatches(first, "4821")).toBe(true);
    expect(await pinMatches(first, "4822")).toBe(false);
    expect(await pinMatches("not a hash", "4821")).toBe(false); // broken hash → "no"
  });
});

/** A fake account store for the PIN steps. */
function fakePinStore(start: { step?: Parameters<PinConnections["advanceAccountStep"]>[1]; hash?: string | null; tries?: number } = {}) {
  const state = { step: start.step ?? "create-pin", hash: start.hash ?? null, tries: start.tries ?? 0, locked: false, verifiedAt: null as Date | null };
  const audit = vi.fn(async () => {});
  const connections: PinConnections = {
    readStep: async () => state.step,
    readStoredPin: async () => ({ hash: state.hash, hasPin: Boolean(state.hash), failedAttempts: state.tries, lockedAt: state.locked ? new Date() : null }),
    saveNewPin: async (_id, pinHash) => {
      state.hash = pinHash;
      state.tries = 0;
      state.verifiedAt = new Date();
    },
    recordRightPin: async () => {
      state.tries = 0;
      state.verifiedAt = new Date();
    },
    recordWrongPin: async (_id, max) => {
      state.tries = Math.min(state.tries + 1, max);
      state.locked = state.tries >= max;
      return { failedAttempts: state.tries, isLocked: state.locked };
    },
    advanceAccountStep: async (_id, to) => {
      state.step = to;
      return to;
    },
    audit,
    hashPin: async (pin) => `$argon2id$fake$${pin.split("").reverse().join("")}`,
    pinMatches: async (stored, pin) => stored === `$argon2id$fake$${pin.split("").reverse().join("")}`,
  };
  return { state, audit, connections };
}

async function problemOf(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof ExpectedProblem) return error.userMessage;
    throw error;
  }
  return "no problem";
}

describe("createPin", () => {
  it("saves only the hash, moves the step to two-factor and writes an audit line", async () => {
    const { state, audit, connections } = fakePinStore();
    await createPin(AMA, "4821", FACTS, connections);
    expect(state.hash).not.toContain("4821");
    expect(state.step).toBe("two-factor");
    expect(audit).toHaveBeenCalledWith(expect.objectContaining({ action: "security.pin-created", actor: { type: "user", id: AMA } }));
    expect(JSON.stringify(audit.mock.calls)).not.toContain("4821");
  });

  it("refuses a weak PIN, a PIN before the create-pin step, and a second PIN", async () => {
    expect(await problemOf(createPin(AMA, "1111", FACTS, fakePinStore().connections))).toMatch(/repeating/);
    expect(await problemOf(createPin(AMA, "4821", FACTS, fakePinStore({ step: "kyc-profile" }).connections))).toBe(IDENTITY_MESSAGES.earlierStepsFirst);
    const { connections } = fakePinStore({ step: "two-factor", hash: "$argon2id$existing" });
    expect(await problemOf(createPin(AMA, "4821", FACTS, connections))).toBe(IDENTITY_MESSAGES.pinAlreadySet);
  });
});

describe("verifyPin", () => {
  it("accepts the right PIN and marks it as entered just now", async () => {
    const { state, connections } = fakePinStore();
    await createPin(AMA, "4821", FACTS, connections);
    state.verifiedAt = null;
    await verifyPin(AMA, "4821", FACTS, connections);
    expect(state.verifiedAt).not.toBeNull();
  });

  it("locks after 5 wrong tries in a row, and then refuses even the right PIN", async () => {
    const { state, audit, connections } = fakePinStore();
    await createPin(AMA, "4821", FACTS, connections);
    for (let attempt = 1; attempt <= 4; attempt++) {
      expect(await problemOf(verifyPin(AMA, "9157", FACTS, connections))).toBe(IDENTITY_MESSAGES.wrongPin);
    }
    expect(await problemOf(verifyPin(AMA, "9157", FACTS, connections))).toBe(IDENTITY_MESSAGES.pinLocked);
    expect(state.tries).toBe(5);
    expect(await problemOf(verifyPin(AMA, "4821", FACTS, connections))).toBe(IDENTITY_MESSAGES.pinLocked);
    expect(audit).toHaveBeenCalledWith(expect.objectContaining({ action: "security.pin-locked" }));
  });

  it("puts the count back to 0 after a right PIN", async () => {
    const { state, connections } = fakePinStore();
    await createPin(AMA, "4821", FACTS, connections);
    await problemOf(verifyPin(AMA, "9157", FACTS, connections));
    await verifyPin(AMA, "4821", FACTS, connections);
    expect(state.tries).toBe(0);
  });

  it("says so when there is no PIN yet", async () => {
    expect(await problemOf(verifyPin(AMA, "4821", FACTS, fakePinStore().connections))).toBe(IDENTITY_MESSAGES.noPinYet);
  });
});

describe("resetPinWithPass (Forgot PIN, last step)", () => {
  const PASS = "p".repeat(43);
  const NOW = Date.parse("2026-12-25T10:00:00Z");
  const fakeHash = (pin: string) => `argon2id-fake-${pin}`;

  function fakeReset(stored: { passHash?: string | null; expiresAt?: Date | null } = {}) {
    const saved: string[] = [];
    const audit = vi.fn(async () => {});
    const use: PinResetConnections = {
      readPinResetPass: async () => ({
        passHash: stored.passHash === undefined ? sha256Hex(PASS) : stored.passHash,
        expiresAt: stored.expiresAt === undefined ? new Date(NOW + 5 * 60_000) : stored.expiresAt,
        currentPinHash: fakeHash("4821"),
      }),
      saveNewPin: async (_id, hash) => {
        saved.push(hash);
      },
      audit,
      hashPin: async (pin) => fakeHash(pin),
      pinMatches: async (hash, pin) => hash === fakeHash(pin),
      now: () => NOW,
    };
    return { use, saved, audit };
  }

  it("saves the new PIN with a good pass (saveNewPin also unlocks and resets the tries)", async () => {
    const { use, saved, audit } = fakeReset();
    await resetPinWithPass(AMA, PASS, "7395", FACTS, use);
    expect(saved).toEqual([fakeHash("7395")]);
    expect(audit).toHaveBeenCalledWith(expect.objectContaining({ action: "security.pin-reset" }));
  });

  it("refuses a wrong, expired or missing pass", async () => {
    expect(await problemOf(resetPinWithPass(AMA, "q".repeat(43), "7395", FACTS, fakeReset().use))).toBe(IDENTITY_MESSAGES.pinResetExpired);
    const expired = fakeReset({ expiresAt: new Date(NOW - 1) }).use;
    expect(await problemOf(resetPinWithPass(AMA, PASS, "7395", FACTS, expired))).toBe(IDENTITY_MESSAGES.pinResetExpired);
    const none = fakeReset({ passHash: null, expiresAt: null }).use;
    expect(await problemOf(resetPinWithPass(AMA, PASS, "7395", FACTS, none))).toBe(IDENTITY_MESSAGES.pinResetExpired);
  });

  it("refuses a weak PIN or the same PIN as before", async () => {
    expect(await problemOf(resetPinWithPass(AMA, PASS, "1234", FACTS, fakeReset().use))).toMatch(/sequences/);
    expect(await problemOf(resetPinWithPass(AMA, PASS, "4821", FACTS, fakeReset().use))).toBe(IDENTITY_MESSAGES.samePinAsBefore);
  });
});
