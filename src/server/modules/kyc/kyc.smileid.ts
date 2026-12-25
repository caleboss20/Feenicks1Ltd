import "server-only";

import { createHmac } from "node:crypto";
import type { SmileIdSettings } from "@/server/platform/config/serverConfig";
import { sameSecret } from "@/server/platform/security/secretCompare";

/**
 * Smile ID's V3 API, as our server uses it (decision 17). The only file that
 * talks to Smile ID.
 *
 * In simple words: Smile ID checks an ID and a live selfie for us. Our server
 *   1. makes a short-lived token so Smile ID's camera can run in the app,
 *   2. sends Smile ID the sealed selfie package the camera hands back,
 *   3. checks that a result message really comes from Smile ID, and
 *   4. asks Smile ID itself for the verdict of a job (never trusting the
 *      message body for the verdict: its signature doesn't cover the body).
 *
 * Docs: https://docs.usesmileid.com (API Reference: Access, Document
 * Verification, Verification Status; Verification Webhooks; Web SDK
 * "Submitting from Your Backend").
 *
 * The HTTP call is passed in (`Fetcher`), so tests use fakes and never call
 * Smile ID. Must never: log the API key, the token, images or personal data.
 */

export type Fetcher = (url: string, init: RequestInit) => Promise<Response>;

/** The product we use: document authenticity + face match + liveness (Ghana covered). */
export const SMILE_PRODUCT = "document_verification";

/** Smile ID tokens stop working 15 minutes after they are made. */
export const SMILE_TOKEN_SECONDS = 15 * 60;

/** How old a result message may be. Older (or from the future) → refused. */
export const WEBHOOK_MAX_AGE_SECONDS = 5 * 60;

/** Verdicts Smile ID gives once a job is finished. */
export type SmileVerdict = "clear" | "attention" | "block" | "error";

export class SmileIdError extends Error {
  constructor(
    message: string,
    /** Smile ID's HTTP status, so callers can tell "their side" (5xx) from "this job" (4xx). */
    readonly status: number,
  ) {
    super(message);
    this.name = "SmileIdError";
  }
}

export function smileIdHost(settings: Pick<SmileIdSettings, "environment">): string {
  return settings.environment === "production" ? "https://api.smileidentity.com" : "https://testapi.smileidentity.com";
}

/** What we bind into a camera session's token, so the browser can't change it. */
export type SessionBinding = {
  /** Our customer's id (a UUID, not personal data). Smile ID uses it to spot repeat users. */
  userId: string;
  /** Our ID check's id, returned to us with the result. */
  submissionId: string;
  email: string;
  /** Issuing country of the document, e.g. "GH". */
  country: string;
  /** Smile ID's document type, or undefined to let it recognise the document. */
  idType?: string;
  /** From the customer's profile when it exists; otherwise Smile ID's camera asks. */
  names?: { givenNames: string; lastName: string };
  /** When the customer agreed on our consent screen. */
  consentAt: Date;
};

/**
 * POST /v3/token: a token for one camera session. Everything we know is bound
 * into it on the server (Smile ID injects these values and ignores the
 * browser's), so a customer can't swap the email, country or callback.
 */
export async function mintSessionToken(settings: SmileIdSettings, binding: SessionBinding, fetcher: Fetcher): Promise<string> {
  const payload: Record<string, unknown> = {
    country: binding.country,
    email: binding.email,
    callback_url: settings.callbackUrl,
    consent: {
      granted: true,
      granted_at: binding.consentAt.toISOString(),
      notice_language: "EN",
      notice_privacy_policy_url: settings.privacyPolicyUrl,
    },
  };
  if (binding.idType) payload.id_type = binding.idType;
  if (binding.names) {
    payload.given_names = binding.names.givenNames;
    payload.last_name = binding.names.lastName;
  }

  // Multipart, as Smile ID asks; objects go as JSON text (their rule for form fields).
  const form = new FormData();
  form.set("product", SMILE_PRODUCT);
  form.set("user_id", binding.userId);
  form.set("partner_params", JSON.stringify({ submission_id: binding.submissionId }));
  form.set("payload", JSON.stringify(payload));

  const response = await fetcher(`${smileIdHost(settings)}/v3/token`, {
    method: "POST",
    headers: { "smileid-partner-id": settings.partnerId, "smileid-api-key": settings.apiKey },
    body: form,
  });
  const body = await readJson(response);
  const token = body && typeof body.token === "string" ? body.token : null;
  if (!response.ok || !token) throw new SmileIdError(`Smile ID refused the session token (${response.status}).`, response.status);
  return token;
}

/** A partner token for our own server-to-server calls (e.g. reading a job's verdict). */
async function mintServerToken(settings: SmileIdSettings, userId: string, fetcher: Fetcher): Promise<string> {
  const form = new FormData();
  form.set("user_id", userId);
  const response = await fetcher(`${smileIdHost(settings)}/v3/token`, {
    method: "POST",
    headers: { "smileid-partner-id": settings.partnerId, "smileid-api-key": settings.apiKey },
    body: form,
  });
  const body = await readJson(response);
  const token = body && typeof body.token === "string" ? body.token : null;
  if (!response.ok || !token) throw new SmileIdError(`Smile ID refused a server token (${response.status}).`, response.status);
  return token;
}

/** What Smile ID's camera hands back (already checked by kyc.schema.ts). Images are base64 JPEGs. */
export type CapturedJob = {
  headers: Record<string, string>;
  encryptedPackage: string;
  packageNonce: string;
  packageTag: string;
  selfieImage: string;
  livenessImages: string[];
  frontDocument?: string;
  backDocument?: string;
};

/** The only headers a captured job may carry (Smile ID's list). */
export const CAPTURED_JOB_HEADERS = ["smileid-source-sdk", "smileid-source-sdk-version", "smileid-token"] as const;

/**
 * POST /v3/document_verification with the sealed package, exactly as the
 * camera made it (Smile ID refuses changed images). Returns Smile ID's job id.
 */
export async function submitCapturedJob(
  settings: SmileIdSettings,
  job: CapturedJob,
  fetcher: Fetcher,
): Promise<{ jobId: string; smileUserId: string }> {
  const headers: Record<string, string> = { "smileid-partner-id": settings.partnerId };
  for (const [name, value] of Object.entries(job.headers)) {
    const lower = name.toLowerCase();
    if (!(CAPTURED_JOB_HEADERS as readonly string[]).includes(lower)) throw new Error("Unexpected header in the captured job.");
    headers[lower] = value;
  }

  const form = new FormData();
  const image = (base64: string, name: string) => form.append(name, jpeg(base64), `${name}.jpg`);
  image(job.selfieImage, "selfie_image");
  job.livenessImages.forEach((frame, index) => form.append("liveness_images", jpeg(frame), `liveness_${index + 1}.jpg`));
  if (job.frontDocument) image(job.frontDocument, "document");
  if (job.backDocument) image(job.backDocument, "document_back");
  form.append("encrypted_package", job.encryptedPackage);
  form.append("package_nonce", job.packageNonce);
  form.append("package_tag", job.packageTag);

  const response = await fetcher(`${smileIdHost(settings)}/v3/${SMILE_PRODUCT}`, { method: "POST", headers, body: form });
  const body = await readJson(response);
  const jobId = body && typeof body.job_id === "string" ? body.job_id : null;
  const smileUserId = body && typeof body.user_id === "string" ? body.user_id : "";
  if (response.status !== 202 || !jobId || !isJobId(jobId)) {
    throw new SmileIdError(`Smile ID refused the selfie job (${response.status}).`, response.status);
  }
  return { jobId, smileUserId };
}

function jpeg(base64: string): Blob {
  return new Blob([new Uint8Array(Buffer.from(base64, "base64"))], { type: "image/jpeg" });
}

/** Smile ID's job id format (TypeID with the "job_" prefix). */
export function isJobId(value: string): boolean {
  return /^job_[0-9a-hjkmnp-tv-z]{26}$/.test(value);
}

/**
 * GET /v3/status/{jobId}: Smile ID's own answer for a job. This, not the
 * webhook body, decides the verdict. `processing` while not finished.
 */
export async function fetchJobVerdict(
  settings: SmileIdSettings,
  job: { jobId: string; userId: string },
  fetcher: Fetcher,
): Promise<{ verdict: SmileVerdict | "processing"; details: Record<string, unknown> }> {
  if (!isJobId(job.jobId)) throw new Error("Not a Smile ID job id.");
  const token = await mintServerToken(settings, job.userId, fetcher);
  const response = await fetcher(`${smileIdHost(settings)}/v3/status/${job.jobId}`, {
    method: "GET",
    headers: { "smileid-partner-id": settings.partnerId, "smileid-token": token },
  });
  const body = (await readJson(response)) ?? {};
  if (response.status === 202) return { verdict: "processing", details: body };
  const status = typeof body.status === "string" ? body.status : null;
  if (response.status !== 200 || !isVerdict(status)) {
    throw new SmileIdError(`Smile ID couldn't give the job's verdict (${response.status}).`, response.status);
  }
  return { verdict: status, details: body };
}

function isVerdict(value: unknown): value is SmileVerdict {
  return value === "clear" || value === "attention" || value === "block" || value === "error";
}

/**
 * Is this result message really from Smile ID? Smile ID signs
 * timestamp + partner ID + "sid_request" with our API key (HMAC-SHA256,
 * base64). The signature does NOT cover the body, so callers must still ask
 * Smile ID for the verdict (fetchJobVerdict). Old or future timestamps are
 * refused, so a signature seen once can't be reused later.
 */
export function isGenuineWebhook(
  settings: Pick<SmileIdSettings, "partnerId" | "apiKey">,
  headers: { signature: string | null; timestamp: string | null },
  nowMs: number,
): boolean {
  const { signature, timestamp } = headers;
  if (!signature || !timestamp || signature.length > 200 || timestamp.length > 64) return false;

  const sentAt = Date.parse(timestamp);
  if (Number.isNaN(sentAt) || Math.abs(nowMs - sentAt) > WEBHOOK_MAX_AGE_SECONDS * 1000) return false;

  // Computed on the raw header value, as Smile ID requires.
  const expected = createHmac("sha256", settings.apiKey)
    .update(timestamp + settings.partnerId + "sid_request")
    .digest("base64");
  return sameSecret(expected, signature);
}

/** The parts of a result message we keep for the reviewer (never images or image links). */
export type WebhookSummary = {
  jobId: string | null;
  status: string | null;
  reason: string | null;
  riskLevel: string | null;
  document: {
    fullName: string | null;
    dateOfBirth: string | null;
    idType: string | null;
    country: string | null;
    expirationDate: string | null;
  } | null;
};

/** Reads a result message defensively: anything unexpected becomes null. */
export function summariseWebhook(body: unknown): WebhookSummary {
  const record = isRecord(body) ? body : {};
  const partnerParams = isRecord(record.partner_params) ? record.partner_params : {};
  const idFields = isRecord(record.id_fields) ? record.id_fields : null;
  const antifraud = isRecord(record.antifraud) ? record.antifraud : {};
  const fraudRisk = isRecord(antifraud.fraud_risk) ? antifraud.fraud_risk : {};
  const jobId = text(partnerParams.job_id) ?? text(record.job_id);
  return {
    jobId: jobId && isJobId(jobId) ? jobId : null,
    status: text(record.status),
    reason: text(record.reason),
    riskLevel: text(fraudRisk.risk_level),
    document: idFields
      ? {
          fullName: text(idFields.full_name),
          dateOfBirth: text(idFields.date_of_birth),
          idType: text(idFields.id_type),
          country: text(idFields.country),
          expirationDate: text(idFields.expiration_date),
        }
      : null,
  };
}

function text(value: unknown, max = 200): string | null {
  return typeof value === "string" && value.length > 0 ? value.slice(0, max) : null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function readJson(response: Response): Promise<Record<string, unknown> | null> {
  try {
    const body: unknown = await response.json();
    return isRecord(body) ? body : null;
  } catch {
    return null;
  }
}
