import { describe, expect, it } from "vitest";
import { answerFailure, answerSuccess, newReference } from "./apiAnswer";

describe("API answers", () => {
  it("builds the same { ok } shapes the app's service files already use", async () => {
    expect(await answerSuccess({ withdrawal: { id: "WD1" } }).json()).toEqual({ ok: true, withdrawal: { id: "WD1" } });
    expect(await answerFailure(400, "Enter at least GH₵ 1.").json()).toEqual({ ok: false, message: "Enter at least GH₵ 1." });
    expect(await answerFailure(500, "Something went wrong.", "K7Q2M9XD").json()).toEqual({
      ok: false,
      message: "Something went wrong.",
      reference: "K7Q2M9XD",
    });
  });

  it("makes short references without look-alike characters (0/O, 1/I/L)", () => {
    for (let i = 0; i < 200; i += 1) expect(newReference()).toMatch(/^[23456789A-HJ-NP-Z]{8}$/);
  });
});
