import "server-only";

import { z } from "zod";
import { INVESTMENT_GOALS } from "@/features/kyc/investmentGoals";
import { COUNTRIES, IDENTITY_DOCUMENTS } from "@/features/kyc/identityDocuments";
import { profileSchema } from "@/features/kyc/profileValidation";

/**
 * KYC input schemas (zod): the exact shape every KYC request must have.
 * Anything else is refused before any work is done (OWASP A05).
 *
 * The profile form reuses the screen's own schema (profileValidation.ts), so
 * the rules can't drift apart.
 */

type GoalId = (typeof INVESTMENT_GOALS)[number]["id"];
const goalIds = INVESTMENT_GOALS.map((goal) => goal.id) as [GoalId, ...GoalId[]];
const documentIds = Object.keys(IDENTITY_DOCUMENTS) as [keyof typeof IDENTITY_DOCUMENTS, ...(keyof typeof IDENTITY_DOCUMENTS)[]];
const countryCodes = new Set(COUNTRIES.map((country) => country.code));

/** PUT /api/kyc/investment-goals. An empty list means "skipped". */
export const investmentGoalsInput = z.object({
  goals: z.array(z.enum(goalIds)).max(goalIds.length).refine((goals) => new Set(goals).size === goals.length),
});

/** PUT /api/kyc/residency */
export const residencyInput = z.object({
  nationality: z.string().length(2).refine((code) => countryCodes.has(code)),
  identityDocument: z.enum(documentIds),
});

/** POST /api/kyc/id-document (the text fields beside the photo) */
export const idDocumentInput = z.object({
  document: z.enum(documentIds),
  side: z.enum(["front", "back", "photo-page"]),
});

/** POST /api/kyc/selfie (the text field beside the photo) */
export const selfieInput = z.object({
  source: z.enum(["camera", "upload"]),
});

/** PUT /api/profile (the text fields beside the optional profile picture) */
export const profileInput = profileSchema;

/** POST /api/investor-profile. The score is worked out again on the server (kyc.rules.ts). */
export const riskProfileInput = z.object({
  segment: z.enum(["student", "investor", "business-owner"]),
  answers: z.record(z.string().max(40), z.number()).refine((answers) => Object.keys(answers).length <= 20),
});

/** POST /api/ops/kyc/[id]/review */
export const reviewInput = z
  .object({
    decision: z.enum(["approved", "rejected"]),
    /** For staff only. */
    note: z.string().trim().max(1000).optional(),
    /** Shown to the customer; required when rejecting. */
    reason: z.string().trim().max(300).optional(),
  })
  .refine((review) => review.decision === "approved" || (review.reason ?? "").length >= 5, {
    message: "A rejection needs a reason for the customer.",
  });

/** The [id] in /api/ops/kyc/[id] */
export const submissionId = z.uuid();
