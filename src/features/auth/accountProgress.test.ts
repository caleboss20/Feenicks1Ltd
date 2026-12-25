import { describe, expect, it } from "vitest";
import { ROUTES } from "@/config/routes";
import { ACCOUNT_STEPS, getRouteForStep, isStepAfter, stepAfterProfile, stepInNewOrder } from "./accountProgress";

describe("the registration order (decision 19: profile before the ID check)", () => {
  it("puts the profile between the goals and the ID check", () => {
    expect(ACCOUNT_STEPS).toEqual([
      "verify-email",
      "kyc-investment-goals",
      "kyc-profile",
      "kyc-verify-identity",
      "create-pin",
      "two-factor",
      "complete",
    ]);
    expect(isStepAfter("kyc-verify-identity", "kyc-profile")).toBe(true);
    expect(isStepAfter("kyc-profile", "kyc-investment-goals")).toBe(true);
  });

  it("matches the order in the database (migration 7)", async () => {
    const { readFileSync } = await import("node:fs");
    const sql = readFileSync("supabase/migrations/20261225000007_profile_before_id.sql", "utf8");
    const list = sql.match(/array\[([^\]]+)\]/)?.[1] ?? "";
    expect(list.match(/'([^']+)'/g)?.map((step) => step.slice(1, -1))).toEqual([...ACCOUNT_STEPS]);
  });

  it("sends the profile on to the ID check, or to the PIN if the ID was sent already", () => {
    expect(stepAfterProfile(false)).toBe("kyc-verify-identity");
    expect(stepAfterProfile(true)).toBe("create-pin");
  });
});

describe("people part-way through sign-up when the order changed", () => {
  it("sends someone waiting at the ID check without a profile to the profile first", () => {
    expect(stepInNewOrder("kyc-verify-identity", false)).toBe("kyc-profile");
    expect(getRouteForStep(stepInNewOrder("kyc-verify-identity", false))).toBe(ROUTES.kycProfile);
  });

  it("keeps everyone else where they are", () => {
    expect(stepInNewOrder("kyc-verify-identity", true)).toBe("kyc-verify-identity");
    // At the profile with the ID already sent: profile, then straight to the PIN.
    expect(stepInNewOrder("kyc-profile", false)).toBe("kyc-profile");
    for (const step of ["verify-email", "kyc-investment-goals", "create-pin", "two-factor", "complete"] as const) {
      expect(stepInNewOrder(step, false)).toBe(step);
    }
  });

  it("never moves anyone past a step they haven't done", () => {
    for (const step of ACCOUNT_STEPS) {
      for (const hasProfile of [true, false]) {
        expect(isStepAfter(stepInNewOrder(step, hasProfile), step)).toBe(false);
      }
    }
  });
});
