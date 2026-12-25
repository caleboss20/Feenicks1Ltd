import "server-only";

import { stepAfterProfile, type AccountStep } from "@/features/auth/accountProgress";
import type { InvestmentGoalId } from "@/features/kyc/investmentGoals";
import { getAcceptedDocuments, type IdentityDocumentId } from "@/features/kyc/identityDocuments";
import type { ProfileValues } from "@/features/kyc/profileValidation";
import type { InvestorSegment } from "@/features/investor-profile/investorSegments";
import { writeAudit } from "@/server/platform/audit/auditLog";
import { ExpectedProblem, HTTP_STATUS } from "@/server/platform/http/apiAnswer";
import type { AuthenticatedUser, UploadedPhoto } from "@/server/platform/http/secureRoute";
import { advanceAccountStep, readMyAccount, readStepOf } from "@/server/modules/identity";
import { smileIdSettings } from "./kyc.provider";
import * as repository from "./kyc.repository";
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
  type IdPart,
} from "./kyc.rules";

/**
 * KYC service: what happens at each KYC step, in order: check the step and
 * the rules, then store, then write the audit log.
 *
 * In simple words: the customer says why they invest, picks their ID,
 * photographs it, takes a selfie and fills in their profile. Each step is
 * allowed only once the one before is done, and only for the logged-in
 * person's own account. The finished ID check waits for a person on staff
 * (or, later, the KYC provider). Money waits for an approved check (step 4).
 *
 * Must never: trust anything the phone worked out (the risk score, which
 * photos are "done", the step), log personal details or photos, or let a
 * customer see a storage path.
 */

export const KYC_MESSAGES = {
  wrongStep: "Please finish the earlier steps first.",
  alreadyChecking: "Your ID is already being checked. We'll let you know when it's done.",
  alreadyVerified: "Your ID is already verified.",
  documentNotAccepted: "This ID can't be used with your nationality. Choose another one.",
  noCheckStarted: "Please choose your ID document first.",
  wrongDocument: "This photo is for a different ID. Start again with the ID you chose.",
  missingPhotos: "Please photograph every side of your ID first.",
  phoneTaken: "This number is already registered to another account. Use a different number.",
  answerEverything: "Please answer every question.",
  notWaiting: "This check was already decided.",
  checkNotFound: "We couldn't find this check.",
  ownCheck: "You can't review your own ID check.",
  useLiveCamera: "Please take your selfie with the camera in the app.",
  profileFirst: "Please fill in your profile first.",
  selfieAgain: "We couldn't send your selfie. Please take it again.",
  sessionEnded: "Your camera session has ended. Please take your selfie again.",
} as const;

export type RequestFacts = { requestId: string };

export async function requireStep(userId: string, allowed: (step: AccountStep) => boolean): Promise<AccountStep> {
  const step = await readStepOf(userId);
  if (!allowed(step)) throw new ExpectedProblem(HTTP_STATUS.forbidden, KYC_MESSAGES.wrongStep);
  return step;
}

const asUser = (userId: string) => ({ type: "user" as const, id: userId });

/* ── Customer steps ──────────────────────────────────────────────────────── */

/** "Why are you investing?" An empty list means skipped. */
export async function saveInvestmentGoals(userId: string, goals: InvestmentGoalId[], facts: RequestFacts) {
  await requireStep(userId, mayChooseGoalsAt);
  await repository.saveInvestmentGoals(userId, goals);
  await advanceAccountStep(userId, "kyc-profile");
  await writeAudit({ action: "kyc.goals-saved", actor: asUser(userId), requestId: facts.requestId, details: { count: goals.length } });
}

/** Nationality and the ID document: starts (or changes) the ID check. */
export async function chooseIdDocument(userId: string, nationality: string, document: IdentityDocumentId, facts: RequestFacts) {
  await requireStep(userId, mayVerifyIdentityAt);
  if (!getAcceptedDocuments(nationality).includes(document)) {
    throw new ExpectedProblem(HTTP_STATUS.badRequest, KYC_MESSAGES.documentNotAccepted);
  }
  const open = await repository.readOpenSubmission(userId);
  if (open?.status === "pending-review") throw new ExpectedProblem(HTTP_STATUS.conflict, KYC_MESSAGES.alreadyChecking);
  if (open?.status === "approved") throw new ExpectedProblem(HTTP_STATUS.conflict, KYC_MESSAGES.alreadyVerified);

  if (!open) {
    await repository.startSubmission(userId, nationality, document);
  } else if (open.document !== document || open.nationality !== nationality) {
    await repository.changeSubmissionDocument(open.id, nationality, document);
    await repository.removePhotos(repository.KYC_BUCKET, Object.values(open.paths).filter((path): path is string => Boolean(path)));
  }
  await writeAudit({ action: "kyc.document-chosen", actor: asUser(userId), requestId: facts.requestId, details: { document } });
}

/** One side of the ID. Retaking a side replaces the photo. */
export async function addIdPhoto(userId: string, document: IdentityDocumentId, part: IdPart, photo: UploadedPhoto, facts: RequestFacts) {
  await requireStep(userId, mayVerifyIdentityAt);
  const open = await collectingSubmission(userId);
  if (open.document !== document || !documentHasPart(document, part)) {
    throw new ExpectedProblem(HTTP_STATUS.badRequest, KYC_MESSAGES.wrongDocument);
  }
  const path = kycPhotoPath(userId, open.id, part, photo.type);
  await repository.storePhoto(repository.KYC_BUCKET, path, photo.bytes, photo.type);
  await repository.savePartPath(open.id, part, path);
  const previous = open.paths[part];
  if (previous && previous !== path) await repository.removePhotos(repository.KYC_BUCKET, [previous]);
  await writeAudit({
    action: "kyc.id-photo-added",
    actor: asUser(userId),
    target: { type: "kyc-submission", id: open.id },
    requestId: facts.requestId,
    details: { part, bytes: photo.bytes.length },
  });
}

/**
 * Staff review only (KYC_PROVIDER=manual): the selfie completes the check and
 * waits for staff. With Smile ID the selfie comes through kyc.verification.ts.
 * The customer carries on with their profile meanwhile; money waits for an
 * approved check.
 */
export async function addSelfie(userId: string, source: "camera" | "upload", photo: UploadedPhoto, facts: RequestFacts) {
  await requireStep(userId, mayVerifyIdentityAt);
  // With Smile ID on, the selfie must come through its live camera (strict mode,
  // no uploads): a plain photo here would skip the liveness check.
  if (smileIdSettings()) throw new ExpectedProblem(HTTP_STATUS.conflict, KYC_MESSAGES.useLiveCamera);
  const open = await collectingSubmission(userId);
  if (missingParts(open.document, open.paths).length > 0) {
    throw new ExpectedProblem(HTTP_STATUS.badRequest, KYC_MESSAGES.missingPhotos);
  }
  const path = kycPhotoPath(userId, open.id, "selfie", photo.type);
  await repository.storePhoto(repository.KYC_BUCKET, path, photo.bytes, photo.type);
  if (!(await repository.sendForReview(open.id, path, source))) {
    throw new ExpectedProblem(HTTP_STATUS.conflict, KYC_MESSAGES.alreadyChecking);
  }

  await advanceAccountStep(userId, "create-pin");
  await writeAudit({
    action: "kyc.submitted",
    actor: asUser(userId),
    target: { type: "kyc-submission", id: open.id },
    requestId: facts.requestId,
    details: { document: open.document, selfieSource: source, provider: "manual" },
  });
}

export async function collectingSubmission(userId: string) {
  const open = await repository.readOpenSubmission(userId);
  if (!open) throw new ExpectedProblem(HTTP_STATUS.badRequest, KYC_MESSAGES.noCheckStarted);
  if (open.status === "pending-review") throw new ExpectedProblem(HTTP_STATUS.conflict, KYC_MESSAGES.alreadyChecking);
  if (open.status === "approved") throw new ExpectedProblem(HTTP_STATUS.conflict, KYC_MESSAGES.alreadyVerified);
  return open;
}

/** "Fill Your Profile": one phone number, one account. The picture is optional. */
export async function saveProfile(userId: string, profile: ProfileValues, picture: UploadedPhoto | null, facts: RequestFacts) {
  await requireStep(userId, mayFillProfileAt);
  if (await repository.isPhoneUsedByAnother(userId, profile.phone)) {
    throw new ExpectedProblem(HTTP_STATUS.conflict, KYC_MESSAGES.phoneTaken, "phone");
  }
  // The app sends the picture as a small JPEG; anything else is refused.
  if (picture && picture.type !== "image/jpeg") {
    throw new ExpectedProblem(HTTP_STATUS.unsupportedMediaType, "Please choose a JPEG picture.");
  }

  const oldPicture = picture ? await repository.readAvatarPath(userId) : null;
  const newPicture = picture ? avatarPath(userId) : null;
  if (picture && newPicture) await repository.storePhoto(repository.AVATAR_BUCKET, newPicture, picture.bytes, picture.type);

  // Another account may take the number between the check and the save: the unique index decides.
  if ((await repository.saveProfileDetails(userId, profile, newPicture)) === "phone-taken") {
    if (newPicture) await repository.removePhotos(repository.AVATAR_BUCKET, [newPicture]);
    throw new ExpectedProblem(HTTP_STATUS.conflict, KYC_MESSAGES.phoneTaken, "phone");
  }
  if (oldPicture && oldPicture !== newPicture) await repository.removePhotos(repository.AVATAR_BUCKET, [oldPicture]);

  // Next: the ID check. Someone who sent it before the order changed
  // (decision 19) goes straight on to the PIN.
  const open = await repository.readOpenSubmission(userId);
  await advanceAccountStep(userId, stepAfterProfile(open !== null && open.status !== "collecting"));
  await writeAudit({
    action: "kyc.profile-saved",
    actor: asUser(userId),
    requestId: facts.requestId,
    details: { withPicture: Boolean(picture) },
  });
}

/** The investor-profile questionnaire. The score is worked out here, never taken from the phone. */
export async function saveRiskProfile(userId: string, segment: InvestorSegment, answers: Record<string, unknown>, facts: RequestFacts) {
  await requireStep(userId, mayStartInvestingAt);
  const scored = scoreRiskAnswers(answers);
  if (!scored) throw new ExpectedProblem(HTTP_STATUS.badRequest, KYC_MESSAGES.answerEverything);
  await repository.addRiskProfile(userId, { segment, ...scored });
  await writeAudit({
    action: "kyc.risk-profile-saved",
    actor: asUser(userId),
    requestId: facts.requestId,
    details: { level: scored.level, score: scored.score, segment },
  });
  return { level: scored.level, score: scored.score };
}

export async function markOnboardingFinished(userId: string) {
  await requireStep(userId, mayStartInvestingAt);
  await repository.markOnboardingFinished(userId);
}

/** GET /api/me: identity's part (step, two-step, PIN state) plus the profile. Nothing secret. */
export async function readMe(user: AuthenticatedUser) {
  const [account, details] = await Promise.all([
    readMyAccount(user),
    repository.userClient().then((asUserClient) => repository.readMyDetails(asUserClient, user.id)),
  ]);
  const avatarUrl = details.avatarPath
    ? await repository.temporaryLink(repository.AVATAR_BUCKET, details.avatarPath, repository.AVATAR_LINK_SECONDS)
    : null;
  return {
    ...account,
    fullName: details.fullName,
    gender: details.gender,
    phone: details.phone,
    avatarUrl,
    riskLevel: details.riskLevel,
    investorSegment: details.segment,
    hasFinishedOnboarding: details.onboardingFinished,
  };
}

/* ── Staff: reviewing ID checks ──────────────────────────────────────────── */

const asStaff = (userId: string) => ({ type: "staff" as const, id: userId });

export async function listReviewQueue() {
  return repository.listWaitingSubmissions();
}

/**
 * One check, with links to its photos that stop working after 60 seconds.
 * Looking at someone's ID is written in the audit log every time.
 */
export async function openForReview(staffId: string, submissionId: string, facts: RequestFacts) {
  const submission = await repository.readSubmissionForReview(submissionId);
  if (!submission) throw new ExpectedProblem(HTTP_STATUS.notFound, KYC_MESSAGES.checkNotFound);
  if (submission.userId === staffId) throw new ExpectedProblem(HTTP_STATUS.forbidden, KYC_MESSAGES.ownCheck);

  const link = (path: string | null) =>
    path ? repository.temporaryLink(repository.KYC_BUCKET, path, repository.STAFF_PHOTO_LINK_SECONDS) : Promise.resolve(null);
  const [front, back, photoPage, selfie] = await Promise.all([
    link(submission.paths.front),
    link(submission.paths.back),
    link(submission.paths["photo-page"]),
    link(submission.selfiePath),
  ]);

  await writeAudit({
    action: "ops.kyc-opened",
    actor: asStaff(staffId),
    target: { type: "kyc-submission", id: submission.id },
    requestId: facts.requestId,
  });
  return {
    id: submission.id,
    status: submission.status,
    document: submission.document,
    nationality: submission.nationality,
    selfieSource: submission.selfieSource,
    submittedAt: submission.submittedAt,
    customer: submission.customer,
    provider: submission.provider,
    photos: { front, back, photoPage, selfie },
    photoLinksExpireInSeconds: repository.STAFF_PHOTO_LINK_SECONDS,
  };
}

export async function decide(
  staffId: string,
  submissionId: string,
  review: { decision: "approved" | "rejected"; note?: string; reason?: string },
  facts: RequestFacts,
) {
  const submission = await repository.readSubmissionForReview(submissionId);
  if (!submission) throw new ExpectedProblem(HTTP_STATUS.notFound, KYC_MESSAGES.checkNotFound);
  if (submission.userId === staffId) throw new ExpectedProblem(HTTP_STATUS.forbidden, KYC_MESSAGES.ownCheck);

  const result = await repository.reviewSubmission(submissionId, staffId, review.decision, review.note, review.reason);
  if (result === "not-waiting") throw new ExpectedProblem(HTTP_STATUS.conflict, KYC_MESSAGES.notWaiting);

  await writeAudit({
    action: review.decision === "approved" ? "ops.kyc-approved" : "ops.kyc-rejected",
    actor: asStaff(staffId),
    target: { type: "kyc-submission", id: submissionId },
    requestId: facts.requestId,
    details: { customer: result },
  });
}
