import "server-only";

import { isStepAfter, type AccountStep } from "@/features/auth/accountProgress";
import { RISK_QUESTIONS, riskLevelForScore, scoreAnswers, type RiskLevel } from "@/features/investor-profile/riskProfileQuestions";
import { getDocumentSides, type DocumentSide, type IdentityDocumentId } from "@/features/kyc/identityDocuments";
import type { ImageType } from "@/server/platform/security/imageCheck";
import { IMAGE_EXTENSION } from "@/server/platform/security/imageCheck";

/**
 * KYC rules: plain functions, no database, so they are easy to test.
 *
 * In simple words: who may do which KYC step when, which photos an ID check
 * needs, where each photo is stored, and how the investor-profile score is
 * worked out. The screens' own rules (accepted documents, the profile form,
 * the risk questions) are reused from src/features, so the phone and the
 * server always agree; the server just never trusts the phone's result.
 *
 * Must never: talk to the database or storage (kyc.repository.ts does that).
 */

/* ── Which step allows what ──────────────────────────────────────────────── */

/** True if the account has reached `step` (or gone past it). */
export function hasReached(current: AccountStep, step: AccountStep): boolean {
  return current === step || isStepAfter(current, step);
}

/** "Why are you investing?" once the email is verified. */
export const mayChooseGoalsAt = (step: AccountStep) => hasReached(step, "kyc-investment-goals");
/** The ID check once the profile is saved (decision 19: Smile ID needs the name). */
export const mayVerifyIdentityAt = (step: AccountStep) => hasReached(step, "kyc-verify-identity");
/** "Fill Your Profile" once the goals are saved (or skipped). */
export const mayFillProfileAt = (step: AccountStep) => hasReached(step, "kyc-profile");
/** The investor profile and "onboarding finished" after registration. */
export const mayStartInvestingAt = (step: AccountStep) => step === "complete";

/* ── The photos of an ID check ───────────────────────────────────────────── */

export type IdPart = DocumentSide["id"];

/** The table column that holds each part's storage path. */
export const PART_COLUMN = {
  front: "id_front_path",
  back: "id_back_path",
  "photo-page": "id_photo_page_path",
} as const satisfies Record<IdPart, string>;

/** True if `part` is one this document has (a passport has no "back"). */
export function documentHasPart(document: IdentityDocumentId, part: IdPart): boolean {
  return getDocumentSides(document).some((side) => side.id === part);
}

/** The parts still missing before the selfie can be sent. */
export function missingParts(
  document: IdentityDocumentId,
  stored: Partial<Record<IdPart, string | null>>,
): IdPart[] {
  return getDocumentSides(document)
    .map((side) => side.id)
    .filter((part) => !stored[part]);
}

/**
 * Where a photo is stored in the private "kyc-documents" bucket:
 * <user id>/<submission id>/<part>.<jpg|png|webp>. Built only from ids we
 * made ourselves, never from anything the user typed (no "../" tricks).
 */
export function kycPhotoPath(userId: string, submissionId: string, part: IdPart | "selfie", type: ImageType): string {
  return `${userId}/${submissionId}/${part === "selfie" ? "selfie" : `id-${part}`}.${IMAGE_EXTENSION[type]}`;
}

/** Where a profile picture is stored in the private "avatars" bucket. */
export function avatarPath(userId: string, now = Date.now()): string {
  return `${userId}/avatar-${now}.jpg`;
}

/* ── The investor profile ────────────────────────────────────────────────── */

/**
 * Checks a questionnaire and works out the score ON THE SERVER: every
 * question answered exactly once, with an option that exists, and nothing
 * else. Returns null if anything is wrong.
 */
export function scoreRiskAnswers(answers: Record<string, unknown>): { answers: Record<string, number>; score: number; level: RiskLevel } | null {
  const known = new Set(RISK_QUESTIONS.map((question) => question.id));
  if (Object.keys(answers).some((id) => !known.has(id as never))) return null;

  const clean: Record<string, number> = {};
  for (const question of RISK_QUESTIONS) {
    const chosen = answers[question.id];
    if (typeof chosen !== "number" || !Number.isInteger(chosen) || chosen < 0 || chosen >= question.options.length) {
      return null;
    }
    clean[question.id] = chosen;
  }
  const score = scoreAnswers(clean);
  return { answers: clean, score, level: riskLevelForScore(score) };
}

/** "Kofi Mensah Owusu" → given names "Kofi Mensah", last name "Owusu". Null if there aren't two parts. */
export function splitFullName(fullName: string | null): { givenNames: string; lastName: string } | null {
  const parts = (fullName ?? "").trim().split(/\s+/).filter(Boolean);
  if (parts.length < 2) return null;
  return { givenNames: parts.slice(0, -1).join(" "), lastName: parts[parts.length - 1] };
}
