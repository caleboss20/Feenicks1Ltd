import "server-only";

import { answerSuccess, COMMON_MESSAGES, ExpectedProblem, HTTP_STATUS } from "@/server/platform/http/apiAnswer";
import { MAX_PHOTO_BYTES, type RateLimitRule } from "@/server/platform/http/secureRoute";
import { secureRoute } from "@/server/platform/http/secureRouteLive";
import * as schema from "./kyc.schema";
import * as service from "./kyc.service";

/**
 * KYC routes. Each is a secureRoute (same site, checked input, login,
 * two-step by default, rate limit, safe errors), so this file only says what
 * to do. Photo routes use the `photo` option: the upload is read only after
 * the login and rate-limit checks, and must really be an image.
 *
 * Staff routes (`/api/ops/kyc…`) use the `staff` option: kyc_reviewer or
 * admin only, with two-step on and passed.
 */

const MINUTE = 60;
const HOUR = 60 * MINUTE;

const LIMITS = {
  goals: { max: 20, perSeconds: HOUR, by: "user" },
  residency: { max: 20, perSeconds: HOUR, by: "user" },
  idPhoto: { max: 20, perSeconds: HOUR, by: "user" },
  selfie: { max: 10, perSeconds: HOUR, by: "user" },
  // Also slows down anyone testing which phone numbers are customers.
  profile: { max: 10, perSeconds: 15 * MINUTE, by: "user" },
  riskProfile: { max: 10, perSeconds: HOUR, by: "user" },
  onboarding: { max: 30, perSeconds: MINUTE, by: "user" },
  me: { max: 120, perSeconds: MINUTE, by: "user" },
  reviewQueue: { max: 120, perSeconds: MINUTE, by: "user" },
  reviewOpen: { max: 60, perSeconds: MINUTE, by: "user" },
  reviewDecide: { max: 60, perSeconds: MINUTE, by: "user" },
} as const satisfies Record<string, RateLimitRule>;

const REVIEWERS = ["kyc_reviewer", "admin"] as const;

const factsOf = (requestId: string): service.RequestFacts => ({ requestId });

/** The [id] of /api/ops/kyc/[id], checked to be a real id. */
async function submissionIdOf(routeContext: unknown): Promise<string> {
  const params = await (routeContext as { params?: Promise<{ id?: string }> } | undefined)?.params;
  const parsed = schema.submissionId.safeParse(params?.id);
  if (!parsed.success) throw new ExpectedProblem(HTTP_STATUS.badRequest, COMMON_MESSAGES.badInput);
  return parsed.data;
}

/* ── Customer ────────────────────────────────────────────────────────────── */

/** GET /api/me: the logged-in person's own account and profile. Nothing secret. */
export const meRoute = secureRoute({
  name: "account.me",
  auth: "required",
  rateLimit: LIMITS.me,
  handle: async ({ user }) => answerSuccess({ account: await service.readMe(user!) }),
});

/** PUT /api/kyc/investment-goals */
export const investmentGoalsRoute = secureRoute({
  name: "kyc.investment-goals",
  auth: "required",
  input: schema.investmentGoalsInput,
  rateLimit: LIMITS.goals,
  handle: async ({ user, input, requestId }) => {
    await service.saveInvestmentGoals(user!.id, input.goals, factsOf(requestId));
    return answerSuccess({});
  },
});

/** PUT /api/kyc/residency */
export const residencyRoute = secureRoute({
  name: "kyc.residency",
  auth: "required",
  input: schema.residencyInput,
  rateLimit: LIMITS.residency,
  handle: async ({ user, input, requestId }) => {
    await service.chooseIdDocument(user!.id, input.nationality, input.identityDocument, factsOf(requestId));
    return answerSuccess({});
  },
});

/** POST /api/kyc/id-document (photo upload: document, side, photo) */
export const idDocumentRoute = secureRoute({
  name: "kyc.id-document",
  auth: "required",
  photo: { maxBytes: MAX_PHOTO_BYTES, required: true },
  input: schema.idDocumentInput,
  rateLimit: LIMITS.idPhoto,
  handle: async ({ user, input, photo, requestId }) => {
    await service.addIdPhoto(user!.id, input.document, input.side, photo!, factsOf(requestId));
    return answerSuccess({});
  },
});

/** POST /api/kyc/selfie (photo upload: source, photo) */
export const selfieRoute = secureRoute({
  name: "kyc.selfie",
  auth: "required",
  photo: { maxBytes: MAX_PHOTO_BYTES, required: true },
  input: schema.selfieInput,
  rateLimit: LIMITS.selfie,
  handle: async ({ user, input, photo, requestId }) => {
    await service.addSelfie(user!.id, input.source, photo!, factsOf(requestId));
    return answerSuccess({});
  },
});

/** PUT /api/profile (profile fields, and an optional picture) */
export const profileRoute = secureRoute({
  name: "kyc.profile",
  auth: "required",
  photo: { maxBytes: 512 * 1024, required: false },
  input: schema.profileInput,
  rateLimit: LIMITS.profile,
  handle: async ({ user, input, photo, requestId }) => {
    await service.saveProfile(user!.id, input, photo, factsOf(requestId));
    return answerSuccess({});
  },
});

/** POST /api/investor-profile → { level, score }, worked out on the server */
export const riskProfileRoute = secureRoute({
  name: "kyc.risk-profile",
  auth: "required",
  input: schema.riskProfileInput,
  rateLimit: LIMITS.riskProfile,
  handle: async ({ user, input, requestId }) =>
    answerSuccess(await service.saveRiskProfile(user!.id, input.segment, input.answers, factsOf(requestId))),
});

/** POST /api/me/onboarding-finished (safe to call more than once) */
export const onboardingFinishedRoute = secureRoute({
  name: "kyc.onboarding-finished",
  auth: "required",
  rateLimit: LIMITS.onboarding,
  handle: async ({ user }) => {
    await service.markOnboardingFinished(user!.id);
    return answerSuccess({});
  },
});

/* ── Staff ───────────────────────────────────────────────────────────────── */

/** GET /api/ops/kyc: ID checks waiting for review, oldest first */
export const reviewQueueRoute = secureRoute({
  name: "ops.kyc-queue",
  auth: "required",
  staff: [...REVIEWERS],
  rateLimit: LIMITS.reviewQueue,
  handle: async () => answerSuccess({ waiting: await service.listReviewQueue() }),
});

/** GET /api/ops/kyc/[id]: one check, with 60-second photo links (audited) */
export const reviewOpenRoute = secureRoute({
  name: "ops.kyc-open",
  auth: "required",
  staff: [...REVIEWERS],
  rateLimit: LIMITS.reviewOpen,
  handle: async ({ user, routeContext, requestId }) =>
    answerSuccess({ check: await service.openForReview(user!.id, await submissionIdOf(routeContext), factsOf(requestId)) }),
});

/** POST /api/ops/kyc/[id]/review { decision, note?, reason? } */
export const reviewDecideRoute = secureRoute({
  name: "ops.kyc-decide",
  auth: "required",
  staff: [...REVIEWERS],
  input: schema.reviewInput,
  rateLimit: LIMITS.reviewDecide,
  handle: async ({ user, input, routeContext, requestId }) => {
    await service.decide(user!.id, await submissionIdOf(routeContext), input, factsOf(requestId));
    return answerSuccess({});
  },
});
