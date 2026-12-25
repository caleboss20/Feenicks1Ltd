import "server-only";

import { advanceAccountStep } from "@/server/modules/identity";
import { writeAudit } from "@/server/platform/audit/auditLog";
import { COMMON_MESSAGES, ExpectedProblem, HTTP_STATUS } from "@/server/platform/http/apiAnswer";
import type { AuthenticatedUser } from "@/server/platform/http/secureRoute";
import { detectImageType } from "@/server/platform/security/imageCheck";
import { sha256Hex } from "@/server/platform/security/secretCompare";
import { SMILE_ID_TYPES, smileFetch, smileIdSettings } from "./kyc.provider";
import * as repository from "./kyc.repository";
import { kycPhotoPath, mayVerifyIdentityAt, missingParts, splitFullName } from "./kyc.rules";
import { collectingSubmission, KYC_MESSAGES, requireStep, type RequestFacts } from "./kyc.service";
import {
  fetchJobVerdict,
  isGenuineWebhook,
  mintSessionToken,
  SMILE_PRODUCT,
  SMILE_TOKEN_SECONDS,
  SmileIdError,
  submitCapturedJob,
  summariseWebhook,
  type CapturedJob,
  type Fetcher,
} from "./kyc.smileid";

/**
 * The automatic ID check with Smile ID (decision 17), in three steps:
 *
 *   1. startCameraSession: the customer agreed on our consent screen; we make
 *      a 15-minute Smile ID token with their email, country, document and
 *      callback bound in, and keep only its fingerprint.
 *   2. sendCapturedSelfie: Smile ID's camera hands back a sealed package
 *      (selfie + liveness frames). We check it belongs to the session we
 *      opened, use the session up (once), keep the selfie for the reviewer and
 *      forward the package to Smile ID unchanged. The check then waits and the
 *      customer goes on to the PIN.
 *   3. receiveSmileIdResult: Smile ID tells our webhook a job is done. We check
 *      its signature, then ASK Smile ID for the verdict (the signature doesn't
 *      cover the message), keep it once, and show it to the reviewer.
 *
 * Staff still decide every check; Smile ID's verdict helps them. Only used
 * when KYC_PROVIDER=smileid; otherwise these answer "not available".
 *
 * Must never: log or store the token, the sealed package or the liveness
 * frames; trust the browser for the product, the user or the verdict.
 */

const PROVIDER = "smileid";

function settingsOrRefuse() {
  const settings = smileIdSettings();
  if (!settings) throw new ExpectedProblem(HTTP_STATUS.serviceUnavailable, COMMON_MESSAGES.notAvailable);
  return settings;
}

/** Step 1: a camera session for the customer's open ID check. */
export async function startCameraSession(user: AuthenticatedUser, facts: RequestFacts, fetcher: Fetcher = smileFetch) {
  const settings = settingsOrRefuse();
  await requireStep(user.id, mayVerifyIdentityAt);
  const open = await collectingSubmission(user.id);
  if (missingParts(open.document, open.paths).length > 0) {
    throw new ExpectedProblem(HTTP_STATUS.badRequest, KYC_MESSAGES.missingPhotos);
  }
  // Smile ID needs the customer's name to match against the ID (decision 19).
  const names = splitFullName(await repository.readFullName(user.id));
  if (!names || !user.email) throw new ExpectedProblem(HTTP_STATUS.conflict, KYC_MESSAGES.profileFirst);

  const consentAt = new Date();
  const token = await mintSessionToken(
    settings,
    {
      userId: user.id,
      submissionId: open.id,
      email: user.email,
      country: open.nationality,
      idType: SMILE_ID_TYPES[open.document],
      names,
      consentAt,
    },
    fetcher,
  );
  await repository.openProviderSession(open.id, {
    tokenHash: sha256Hex(token),
    expiresAt: new Date(consentAt.getTime() + SMILE_TOKEN_SECONDS * 1000),
    consentAt,
  });
  await writeAudit({
    action: "kyc.provider-session-opened",
    actor: { type: "user", id: user.id },
    target: { type: "kyc-submission", id: open.id },
    requestId: facts.requestId,
    details: { provider: PROVIDER, product: SMILE_PRODUCT, consentAt: consentAt.toISOString() },
  });
  // The partner ID is not secret; the token works for this one session only.
  return {
    token,
    partnerId: settings.partnerId,
    environment: settings.environment,
    expiresInSeconds: SMILE_TOKEN_SECONDS,
  };
}

/** Step 2: the sealed selfie package from Smile ID's camera. */
export async function sendCapturedSelfie(userId: string, job: CapturedJob, facts: RequestFacts, fetcher: Fetcher = smileFetch) {
  const settings = settingsOrRefuse();
  await requireStep(userId, mayVerifyIdentityAt);
  const open = await collectingSubmission(userId);

  // The package must carry the token of the session WE opened for this check.
  const token = job.headers["smileid-token"];
  if (!token) throw new ExpectedProblem(HTTP_STATUS.badRequest, KYC_MESSAGES.sessionEnded);
  if (!(await repository.claimProviderSession(open.id, sha256Hex(token), new Date()))) {
    throw new ExpectedProblem(HTTP_STATUS.conflict, KYC_MESSAGES.sessionEnded);
  }

  // Keep the selfie for the reviewer (only a real JPEG).
  const selfie = new Uint8Array(Buffer.from(job.selfieImage, "base64"));
  if (detectImageType(selfie) !== "image/jpeg") throw new ExpectedProblem(HTTP_STATUS.unsupportedMediaType, COMMON_MESSAGES.photoNotAccepted);
  const path = kycPhotoPath(userId, open.id, "selfie", "image/jpeg");
  await repository.storePhoto(repository.KYC_BUCKET, path, selfie, "image/jpeg");

  let jobId: string;
  try {
    ({ jobId } = await submitCapturedJob(settings, job, fetcher));
  } catch (error) {
    // The session is used up: the customer takes the selfie again (a new session).
    await writeAudit({
      action: "kyc.provider-refused",
      actor: { type: "user", id: userId },
      target: { type: "kyc-submission", id: open.id },
      requestId: facts.requestId,
      details: { provider: PROVIDER, status: error instanceof SmileIdError ? error.status : null },
    });
    if (error instanceof SmileIdError) throw new ExpectedProblem(HTTP_STATUS.serviceUnavailable, KYC_MESSAGES.selfieAgain);
    throw error;
  }

  await repository.saveProviderJob(open.id, PROVIDER, jobId);
  if (!(await repository.sendForReview(open.id, path, "camera"))) {
    throw new ExpectedProblem(HTTP_STATUS.conflict, KYC_MESSAGES.alreadyChecking);
  }
  await advanceAccountStep(userId, "create-pin");
  await writeAudit({
    action: "kyc.submitted",
    actor: { type: "user", id: userId },
    target: { type: "kyc-submission", id: open.id },
    requestId: facts.requestId,
    details: { document: open.document, selfieSource: "camera", provider: PROVIDER, jobId, livenessFrames: job.livenessImages.length },
  });
}

export type WebhookHeaders = { signature: string | null; timestamp: string | null };

/**
 * Step 3: a result message on our webhook. Returns what happened, in a few
 * words (kept in webhook_events and the audit log). Answers quickly: Smile ID
 * waits at most 35 seconds and sends again if it gets no 2xx.
 */
export async function receiveSmileIdResult(
  headers: WebhookHeaders,
  body: unknown,
  facts: RequestFacts,
  fetcher: Fetcher = smileFetch,
  nowMs: number = Date.now(),
): Promise<string> {
  const settings = settingsOrRefuse();
  if (!isGenuineWebhook(settings, headers, nowMs)) {
    throw new ExpectedProblem(HTTP_STATUS.unauthorized, COMMON_MESSAGES.notFromOurApp);
  }

  const summary = summariseWebhook(body);
  if (!summary.jobId) return "no job id";
  const check = await repository.findSubmissionByJob(PROVIDER, summary.jobId);
  if (!check) return "not our job";

  // The verdict comes from Smile ID itself, never from the message body.
  const { verdict, details } = await fetchJobVerdict(settings, { jobId: summary.jobId, userId: check.userId }, fetcher);
  if (verdict === "processing") return "still processing";

  const eventKey = `${summary.jobId}:${verdict}`;
  if ((await repository.recordWebhookEvent(PROVIDER, eventKey, { ...summary, verdict })) === "duplicate") {
    return "already handled";
  }
  await repository.saveProviderVerdict(check.submissionId, {
    status: verdict,
    reason: summary.reason,
    result: {
      verdict,
      message: typeof details.message === "string" ? details.message.slice(0, 300) : null,
      // From the message body: shown to the reviewer as Smile ID's notes, not as the verdict.
      reason: summary.reason,
      riskLevel: summary.riskLevel,
      document: summary.document,
    },
  });
  const outcome = `verdict ${verdict}`;
  await repository.markWebhookProcessed(PROVIDER, eventKey, outcome);
  await writeAudit({
    action: "kyc.provider-result",
    actor: { type: "system" },
    target: { type: "kyc-submission", id: check.submissionId },
    requestId: facts.requestId,
    details: { provider: PROVIDER, jobId: summary.jobId, verdict, reason: summary.reason },
  });
  return outcome;
}
