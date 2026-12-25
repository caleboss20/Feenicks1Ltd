import { describe, expect, it } from "vitest";
import { createTrustedDeviceNote, isTrustedDeviceFor, REMEMBER_DEVICE_DAYS } from "./trustedDevice";

const SECRET = "s".repeat(48);
const KOFI = "11111111-1111-1111-1111-111111111111";
const AMA = "22222222-2222-2222-2222-222222222222";
const NOW = Date.parse("2026-12-25T10:00:00Z");
const DAY = 24 * 60 * 60 * 1000;

const check = (cookie: string, overrides: Partial<Parameters<typeof isTrustedDeviceFor>[1]> = {}) =>
  isTrustedDeviceFor(cookie, { userId: KOFI, secret: SECRET, forgottenBefore: null, now: NOW + DAY, ...overrides });

describe("remember this device", () => {
  const note = createTrustedDeviceNote(KOFI, SECRET, NOW);

  it("accepts Kofi's own sealed note", () => {
    expect(check(note)).toBe(true);
  });

  it("refuses it for another user (a note can't be moved to Ama's account)", () => {
    expect(check(note, { userId: AMA })).toBe(false);
  });

  it("refuses it after 30 days", () => {
    expect(check(note, { now: NOW + REMEMBER_DEVICE_DAYS * DAY + 1 })).toBe(false);
  });

  it("refuses it once the user chose to forget their devices", () => {
    expect(check(note, { forgottenBefore: new Date(NOW + 1000) })).toBe(false);
    expect(check(note, { forgottenBefore: new Date(NOW - 1000) })).toBe(true);
  });

  it("refuses a forged or edited note", () => {
    const [format, body, signature] = note.split(".");
    const edited = Buffer.from(JSON.stringify({ userId: AMA, issuedAt: NOW, expiresAt: NOW + 30 * DAY })).toString("base64url");
    expect(check(`${format}.${edited}.${signature}`, { userId: AMA })).toBe(false);
    expect(check(`${format}.${body}.${signature}x`)).toBe(false);
    expect(check(createTrustedDeviceNote(KOFI, "a-different-secret-that-is-long-enough!", NOW))).toBe(false);
    expect(check("rubbish")).toBe(false);
  });

  it("accepts nothing when the secret isn't set (fail closed)", () => {
    expect(check(note, { secret: null })).toBe(false);
  });
});
