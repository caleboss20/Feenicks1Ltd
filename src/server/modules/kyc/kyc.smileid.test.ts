import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import type { SmileIdSettings } from "@/server/platform/config/serverConfig";
import * as schema from "./kyc.schema";
import {
  fetchJobVerdict,
  isGenuineWebhook,
  isJobId,
  mintSessionToken,
  smileIdHost,
  submitCapturedJob,
  summariseWebhook,
  WEBHOOK_MAX_AGE_SECONDS,
  type CapturedJob,
  type Fetcher,
} from "./kyc.smileid";
import { splitFullName } from "./kyc.rules";

/**
 * Smile ID, with fake answers built from Smile ID's documented examples.
 * No test ever calls Smile ID.
 */

const SETTINGS: SmileIdSettings = {
  partnerId: "2290",
  apiKey: "test-api-key-0123456789abcdef",
  environment: "sandbox",
  callbackUrl: "https://feenicks1.example/api/webhooks/smile-id",
  privacyPolicyUrl: "https://feenicks1.example/legal/privacy",
};
const JOB_ID = "job_01h455vb4pex5vsknk084sn02q";
const USER = "11111111-1111-4111-8111-111111111111";
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 1)]).toString("base64");

type Call = { url: string; init: RequestInit };
function fakeSmileId(answers: Array<{ status: number; body: unknown }>): { fetcher: Fetcher; calls: Call[] } {
  const calls: Call[] = [];
  const fetcher: Fetcher = async (url, init) => {
    calls.push({ url, init });
    const answer = answers.shift();
    if (!answer) throw new Error("No more fake answers");
    return new Response(JSON.stringify(answer.body), { status: answer.status, headers: { "content-type": "application/json" } });
  };
  return { fetcher, calls };
}

const capturedJob = (headers: Record<string, string> = { "smileid-token": "t".repeat(40) }): CapturedJob => ({
  headers,
  encryptedPackage: "ab".repeat(64),
  packageNonce: "a".repeat(24),
  packageTag: "b".repeat(32),
  selfieImage: JPEG,
  livenessImages: Array.from({ length: 6 }, () => JPEG),
  frontDocument: JPEG,
});

describe("Smile ID addresses", () => {
  it("uses the test system unless production is set", () => {
    expect(smileIdHost({ environment: "sandbox" })).toBe("https://testapi.smileidentity.com");
    expect(smileIdHost({ environment: "production" })).toBe("https://api.smileidentity.com");
  });

  it("knows Smile ID's job id format", () => {
    expect(isJobId(JOB_ID)).toBe(true);
    expect(isJobId("job_../../etc")).toBe(false);
    expect(isJobId("../v3/token")).toBe(false);
  });
});

describe("the camera session token", () => {
  it("binds the customer's facts on the server and sends the key only as a header", async () => {
    const { fetcher, calls } = fakeSmileId([{ status: 200, body: { token: "eyJ.session.token" } }]);
    const token = await mintSessionToken(
      SETTINGS,
      {
        userId: USER,
        submissionId: "sub-1",
        email: "kofi@example.com",
        country: "GH",
        idType: "IDENTITY_CARD",
        names: { givenNames: "Kofi", lastName: "Mensah" },
        consentAt: new Date("2026-12-26T10:00:00Z"),
      },
      fetcher,
    );
    expect(token).toBe("eyJ.session.token");
    const [call] = calls;
    expect(call.url).toBe("https://testapi.smileidentity.com/v3/token");
    expect(call.init.headers).toEqual({ "smileid-partner-id": "2290", "smileid-api-key": SETTINGS.apiKey });
    const form = call.init.body as FormData;
    expect(form.get("product")).toBe("document_verification");
    const payload = JSON.parse(String(form.get("payload")));
    expect(payload).toMatchObject({
      country: "GH",
      id_type: "IDENTITY_CARD",
      email: "kofi@example.com",
      given_names: "Kofi",
      last_name: "Mensah",
      callback_url: SETTINGS.callbackUrl,
      consent: { granted: true, granted_at: "2026-12-26T10:00:00.000Z", notice_privacy_policy_url: SETTINGS.privacyPolicyUrl },
    });
    // The key never goes in the body or the address.
    expect(call.url).not.toContain(SETTINGS.apiKey);
    expect(String(form.get("payload"))).not.toContain(SETTINGS.apiKey);
  });

  it("fails when Smile ID refuses", async () => {
    const { fetcher } = fakeSmileId([{ status: 401, body: { error: "unauthorized" } }]);
    await expect(
      mintSessionToken(SETTINGS, { userId: USER, submissionId: "s", email: "a@b.c", country: "GH", consentAt: new Date() }, fetcher),
    ).rejects.toThrow(/refused/);
  });
});

describe("sending the captured selfie", () => {
  it("forwards the sealed package unchanged and returns the job id", async () => {
    const { fetcher, calls } = fakeSmileId([
      { status: 202, body: { status: "accepted", message: "Job accepted for processing", job_id: JOB_ID, user_id: USER, created_at: "2026-12-26T10:00:00Z" } },
    ]);
    expect(await submitCapturedJob(SETTINGS, capturedJob(), fetcher)).toEqual({ jobId: JOB_ID, smileUserId: USER });
    const [call] = calls;
    expect(call.url).toBe("https://testapi.smileidentity.com/v3/document_verification");
    expect(call.init.headers).toEqual({ "smileid-partner-id": "2290", "smileid-token": "t".repeat(40) });
    const form = call.init.body as FormData;
    expect(form.get("encrypted_package")).toBe("ab".repeat(64));
    expect(form.getAll("liveness_images")).toHaveLength(6);
    expect(form.get("selfie_image")).toBeInstanceOf(Blob);
  });

  it("refuses a header Smile ID doesn't list (no smuggling our key or other headers)", async () => {
    const { fetcher, calls } = fakeSmileId([]);
    await expect(submitCapturedJob(SETTINGS, capturedJob({ "smileid-token": "t".repeat(40), "smileid-api-key": "x" }), fetcher)).rejects.toThrow();
    expect(calls).toHaveLength(0);
  });

  it("treats anything but 202 with a real job id as a refusal", async () => {
    const { fetcher } = fakeSmileId([{ status: 202, body: { job_id: "not-a-job" } }]);
    await expect(submitCapturedJob(SETTINGS, capturedJob(), fetcher)).rejects.toThrow(/refused/);
  });
});

describe("the job's verdict comes from Smile ID itself", () => {
  it("reads a finished verdict", async () => {
    const { fetcher, calls } = fakeSmileId([
      { status: 200, body: { token: "server.token" } },
      { status: 200, body: { status: "clear", job_id: JOB_ID, user_id: USER, message: "Verification passed" } },
    ]);
    const answer = await fetchJobVerdict(SETTINGS, { jobId: JOB_ID, userId: USER }, fetcher);
    expect(answer.verdict).toBe("clear");
    expect(calls[1].url).toBe(`https://testapi.smileidentity.com/v3/status/${JOB_ID}`);
    expect(calls[1].init.headers).toEqual({ "smileid-partner-id": "2290", "smileid-token": "server.token" });
  });

  it("says processing on 202 and refuses unknown statuses", async () => {
    const processing = fakeSmileId([{ status: 200, body: { token: "t" } }, { status: 202, body: { status: "processing" } }]);
    expect((await fetchJobVerdict(SETTINGS, { jobId: JOB_ID, userId: USER }, processing.fetcher)).verdict).toBe("processing");

    const odd = fakeSmileId([{ status: 200, body: { token: "t" } }, { status: 200, body: { status: "approved" } }]);
    await expect(fetchJobVerdict(SETTINGS, { jobId: JOB_ID, userId: USER }, odd.fetcher)).rejects.toThrow();
  });

  it("never builds an address from a bad job id", async () => {
    const { fetcher, calls } = fakeSmileId([]);
    await expect(fetchJobVerdict(SETTINGS, { jobId: "../token", userId: USER }, fetcher)).rejects.toThrow();
    expect(calls).toHaveLength(0);
  });
});

describe("the webhook signature", () => {
  const now = Date.parse("2026-12-26T10:00:00Z");
  const timestamp = new Date(now - 10_000).toISOString();
  const sign = (value: string, key = SETTINGS.apiKey) =>
    createHmac("sha256", key).update(value + SETTINGS.partnerId + "sid_request").digest("base64");

  it("accepts Smile ID's signature", () => {
    expect(isGenuineWebhook(SETTINGS, { signature: sign(timestamp), timestamp }, now)).toBe(true);
  });

  it("refuses a wrong key, a missing header, or a changed timestamp", () => {
    expect(isGenuineWebhook(SETTINGS, { signature: sign(timestamp, "another-key"), timestamp }, now)).toBe(false);
    expect(isGenuineWebhook(SETTINGS, { signature: null, timestamp }, now)).toBe(false);
    const other = new Date(now - 5_000).toISOString();
    expect(isGenuineWebhook(SETTINGS, { signature: sign(timestamp), timestamp: other }, now)).toBe(false);
  });

  it("refuses an old or future message, even correctly signed (no replays later)", () => {
    const old = new Date(now - (WEBHOOK_MAX_AGE_SECONDS + 1) * 1000).toISOString();
    const future = new Date(now + (WEBHOOK_MAX_AGE_SECONDS + 1) * 1000).toISOString();
    expect(isGenuineWebhook(SETTINGS, { signature: sign(old), timestamp: old }, now)).toBe(false);
    expect(isGenuineWebhook(SETTINGS, { signature: sign(future), timestamp: future }, now)).toBe(false);
  });
});

describe("reading a result message", () => {
  it("keeps only what the reviewer needs: no images or image links", () => {
    const summary = summariseWebhook({
      status: "block",
      reason: "face_verification_failed",
      product: "document_verification",
      partner_params: { job_id: JOB_ID, user_id: USER },
      id_fields: { full_name: "KOFI MENSAH", date_of_birth: "1990-01-01", id_type: "IDENTITY_CARD", country: "GH" },
      antifraud: { fraud_risk: { risk_level: "high" } },
      image_links: { selfie_image: "https://smile.example/selfie.jpg" },
    });
    expect(summary).toEqual({
      jobId: JOB_ID,
      status: "block",
      reason: "face_verification_failed",
      riskLevel: "high",
      document: { fullName: "KOFI MENSAH", dateOfBirth: "1990-01-01", idType: "IDENTITY_CARD", country: "GH", expirationDate: null },
    });
    expect(JSON.stringify(summary)).not.toContain("https://");
  });

  it("turns anything unexpected into nothing", () => {
    expect(summariseWebhook("nonsense").jobId).toBeNull();
    expect(summariseWebhook({ partner_params: { job_id: "../x" } }).jobId).toBeNull();
  });
});

describe("the captured job input", () => {
  it("accepts what Smile ID's camera hands back", () => {
    expect(schema.capturedJobInput.safeParse({ capturedJob: capturedJob() }).success).toBe(true);
  });

  it("refuses extra fields, extra headers, too few liveness frames, or a broken seal", () => {
    const job = capturedJob();
    expect(schema.capturedJobInput.safeParse({ capturedJob: { ...job, product: "aml" } }).success).toBe(false);
    expect(schema.capturedJobInput.safeParse({ capturedJob: { ...job, headers: { ...job.headers, "smileid-api-key": "x" } } }).success).toBe(false);
    expect(schema.capturedJobInput.safeParse({ capturedJob: { ...job, livenessImages: job.livenessImages.slice(0, 3) } }).success).toBe(false);
    expect(schema.capturedJobInput.safeParse({ capturedJob: { ...job, packageTag: "zz" } }).success).toBe(false);
  });

  it("needs the customer's consent to open the camera", () => {
    expect(schema.cameraSessionInput.safeParse({ consent: true }).success).toBe(true);
    expect(schema.cameraSessionInput.safeParse({ consent: false }).success).toBe(false);
    expect(schema.cameraSessionInput.safeParse({}).success).toBe(false);
  });
});

describe("the customer's name for Smile ID", () => {
  it("splits the profile name into given names and last name", () => {
    expect(splitFullName("Kofi Mensah Owusu")).toEqual({ givenNames: "Kofi Mensah", lastName: "Owusu" });
    expect(splitFullName("  Ama   Serwaa ")).toEqual({ givenNames: "Ama", lastName: "Serwaa" });
    expect(splitFullName("Kofi")).toBeNull();
    expect(splitFullName(null)).toBeNull();
  });
});
