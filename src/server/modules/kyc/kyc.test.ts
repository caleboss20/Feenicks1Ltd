import { describe, expect, it } from "vitest";
import { RISK_QUESTIONS } from "@/features/investor-profile/riskProfileQuestions";
import * as schema from "./kyc.schema";
import {
  avatarPath,
  documentHasPart,
  kycPhotoPath,
  mayChooseGoalsAt,
  mayFillProfileAt,
  mayStartInvestingAt,
  mayVerifyIdentityAt,
  missingParts,
  scoreRiskAnswers,
} from "./kyc.rules";

const USER = "11111111-1111-4111-8111-111111111111";
const CHECK = "22222222-2222-4222-8222-222222222222";

describe("which step allows what", () => {
  it("opens each KYC step only once the one before is done", () => {
    expect(mayChooseGoalsAt("verify-email")).toBe(false);
    expect(mayChooseGoalsAt("kyc-investment-goals")).toBe(true);
    // Profile before the ID check (decision 19): Smile ID needs the name.
    expect(mayFillProfileAt("kyc-investment-goals")).toBe(false);
    expect(mayFillProfileAt("kyc-profile")).toBe(true);
    expect(mayFillProfileAt("create-pin")).toBe(true);
    expect(mayVerifyIdentityAt("kyc-investment-goals")).toBe(false);
    expect(mayVerifyIdentityAt("kyc-profile")).toBe(false);
    expect(mayVerifyIdentityAt("kyc-verify-identity")).toBe(true);
    expect(mayStartInvestingAt("two-factor")).toBe(false);
    expect(mayStartInvestingAt("complete")).toBe(true);
  });
});

describe("the photos of an ID check", () => {
  it("knows a passport has one photo page and cards have two sides", () => {
    expect(documentHasPart("passport", "photo-page")).toBe(true);
    expect(documentHasPart("passport", "back")).toBe(false);
    expect(documentHasPart("ghana-card", "back")).toBe(true);
    expect(documentHasPart("ghana-card", "photo-page")).toBe(false);
  });

  it("lists what is still missing before the selfie", () => {
    expect(missingParts("ghana-card", { front: "a" })).toEqual(["back"]);
    expect(missingParts("ghana-card", { front: "a", back: "b" })).toEqual([]);
    expect(missingParts("passport", {})).toEqual(["photo-page"]);
  });

  it("builds storage paths only from our own ids", () => {
    expect(kycPhotoPath(USER, CHECK, "front", "image/jpeg")).toBe(`${USER}/${CHECK}/id-front.jpg`);
    expect(kycPhotoPath(USER, CHECK, "selfie", "image/png")).toBe(`${USER}/${CHECK}/selfie.png`);
    expect(avatarPath(USER, 1798170000000)).toBe(`${USER}/avatar-1798170000000.jpg`);
  });
});

describe("the investor profile is scored on the server", () => {
  const allFirst = Object.fromEntries(RISK_QUESTIONS.map((question) => [question.id, 0]));
  const allLast = Object.fromEntries(RISK_QUESTIONS.map((question) => [question.id, question.options.length - 1]));

  it("scores a complete set of answers", () => {
    const low = scoreRiskAnswers(allFirst);
    const high = scoreRiskAnswers(allLast);
    expect(low?.score).toBeGreaterThanOrEqual(6);
    expect(high?.score).toBeLessThanOrEqual(18);
    expect(low?.score).toBeLessThan(high!.score);
  });

  it("refuses missing, made-up, out-of-range and half answers", () => {
    const { horizon: _skipped, ...missingOne } = allFirst;
    void _skipped;
    expect(scoreRiskAnswers(missingOne)).toBeNull();
    expect(scoreRiskAnswers({ ...allFirst, invented: 1 })).toBeNull();
    expect(scoreRiskAnswers({ ...allFirst, horizon: 99 })).toBeNull();
    expect(scoreRiskAnswers({ ...allFirst, horizon: -1 })).toBeNull();
    expect(scoreRiskAnswers({ ...allFirst, horizon: 0.5 })).toBeNull();
    expect(scoreRiskAnswers({ ...allFirst, horizon: "2" })).toBeNull();
  });
});

describe("KYC input schemas", () => {
  it("accepts known goals once each, and an empty list (skipped)", () => {
    expect(schema.investmentGoalsInput.safeParse({ goals: ["retirement", "other"] }).success).toBe(true);
    expect(schema.investmentGoalsInput.safeParse({ goals: [] }).success).toBe(true);
    expect(schema.investmentGoalsInput.safeParse({ goals: ["retirement", "retirement"] }).success).toBe(false);
    expect(schema.investmentGoalsInput.safeParse({ goals: ["buy-crypto"] }).success).toBe(false);
  });

  it("accepts only real countries and documents", () => {
    expect(schema.residencyInput.safeParse({ nationality: "GH", identityDocument: "ghana-card" }).success).toBe(true);
    expect(schema.residencyInput.safeParse({ nationality: "XX", identityDocument: "ghana-card" }).success).toBe(false);
    expect(schema.residencyInput.safeParse({ nationality: "GH", identityDocument: "library-card" }).success).toBe(false);
  });

  it("checks the profile with the screen's own rules", () => {
    const profile = {
      fullName: "Ama Mensah",
      dateOfBirth: "1990-05-01",
      gender: "female",
      phone: "024 123 4567",
      digitalAddress: "ga-123-4567",
    };
    const parsed = schema.profileInput.safeParse(profile);
    expect(parsed.success && parsed.data.phone).toBe("241234567");
    expect(parsed.success && parsed.data.digitalAddress).toBe("GA-123-4567");
    expect(schema.profileInput.safeParse({ ...profile, dateOfBirth: "2015-01-01" }).success).toBe(false);
    expect(schema.profileInput.safeParse({ ...profile, fullName: "<script>" }).success).toBe(false);
  });

  it("needs a reason for the customer when a check is rejected", () => {
    expect(schema.reviewInput.safeParse({ decision: "approved" }).success).toBe(true);
    expect(schema.reviewInput.safeParse({ decision: "rejected" }).success).toBe(false);
    expect(schema.reviewInput.safeParse({ decision: "rejected", reason: "The photo of your card is blurry." }).success).toBe(true);
    expect(schema.submissionId.safeParse("../../etc").success).toBe(false);
  });
});
