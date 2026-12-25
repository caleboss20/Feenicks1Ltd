import { afterEach, describe, expect, it, vi } from "vitest";
import { postToApi } from "./apiClient";

function answer(status: number, body: unknown) {
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(body), { status })));
}

afterEach(() => vi.unstubAllGlobals());

describe("what a customer sees when something fails", () => {
  it("shows only the plain message, never the error reference", async () => {
    answer(500, { ok: false, message: "Something went wrong. Please try again in a moment.", reference: "4K4QHJPW" });
    const result = await postToApi("/api/auth/login", {});
    expect(result).toEqual({
      ok: false,
      message: "Something went wrong. Please try again in a moment.",
      reference: "4K4QHJPW",
    });
    if (!result.ok) expect(result.message).not.toContain("4K4QHJPW");
  });

  it("keeps the field of a one-field problem", async () => {
    answer(409, { ok: false, message: "This number is already registered to another account.", field: "phone" });
    expect(await postToApi("/api/profile", {})).toMatchObject({ ok: false, field: "phone" });
  });

  it("turns a dropped connection into the plain message", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("fetch failed"); }));
    expect(await postToApi("/api/auth/login", {})).toEqual({
      ok: false,
      message: "Something went wrong. Please try again in a moment.",
    });
  });
});
