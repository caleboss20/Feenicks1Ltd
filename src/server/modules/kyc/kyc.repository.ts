import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { supabaseAsServer, supabaseAsUser } from "@/server/db/supabaseClients";
import { COMMON_MESSAGES, ExpectedProblem, HTTP_STATUS } from "@/server/platform/http/apiAnswer";
import type { InvestmentGoalId } from "@/features/kyc/investmentGoals";
import type { IdentityDocumentId } from "@/features/kyc/identityDocuments";
import type { ProfileValues } from "@/features/kyc/profileValidation";
import type { RiskLevel } from "@/features/investor-profile/riskProfileQuestions";
import type { InvestorSegment } from "@/features/investor-profile/investorSegments";
import { PART_COLUMN, type IdPart } from "./kyc.rules";

/**
 * KYC repository: the ONLY file in this module that talks to Supabase: the
 * tables from supabase/migrations/20261225000004_kyc.sql and the two private
 * storage buckets.
 *
 * Two kinds of access, on purpose:
 *   - As the user (row-level security applies): reading their own details,
 *     risk profile and where their ID check stands.
 *   - As our server (secret key): every write, the photos, and what staff see.
 *     Users can never write these rows or touch the buckets themselves.
 *
 * Must never: contain business rules (kyc.rules.ts, kyc.service.ts), or hand
 * a photo or a storage path to anyone but staff (and then only as a link
 * that expires after 60 seconds).
 */

export const KYC_BUCKET = "kyc-documents";
export const AVATAR_BUCKET = "avatars";
/** How long a staff member's link to an ID photo works. */
export const STAFF_PHOTO_LINK_SECONDS = 60;
/** How long the app's link to the user's own profile picture works. */
export const AVATAR_LINK_SECONDS = 60 * 60;

/** Postgres's code for "this value is already used" (the unique phone number). */
const UNIQUE_VIOLATION = "23505";

export async function userClient(): Promise<SupabaseClient> {
  const supabase = await supabaseAsUser();
  if (!supabase) throw notAvailable();
  return supabase;
}

export function serverClient(): SupabaseClient {
  const supabase = supabaseAsServer();
  if (!supabase) throw notAvailable();
  return supabase;
}

function notAvailable() {
  return new ExpectedProblem(HTTP_STATUS.serviceUnavailable, COMMON_MESSAGES.notAvailable);
}

function fail(what: string, error: { message: string }): never {
  throw new Error(`${what} failed: ${error.message}`);
}

/* ── customer_details ────────────────────────────────────────────────────── */

export async function saveInvestmentGoals(userId: string, goals: InvestmentGoalId[]): Promise<void> {
  const { error } = await serverClient()
    .from("customer_details")
    .upsert({ user_id: userId, investment_goals: goals, goals_saved_at: new Date().toISOString() }, { onConflict: "user_id" });
  if (error) fail("Saving the investment goals", error);
}

/** True if another account already has this phone number. */
export async function isPhoneUsedByAnother(userId: string, phone: string): Promise<boolean> {
  const { data, error } = await serverClient()
    .from("customer_details")
    .select("user_id")
    .eq("phone", phone)
    .neq("user_id", userId)
    .limit(1);
  if (error) fail("Checking the phone number", error);
  return (data ?? []).length > 0;
}

/** Saves "Fill Your Profile". Returns "phone-taken" if another account got the number first. */
export async function saveProfileDetails(
  userId: string,
  profile: ProfileValues,
  newAvatarPath: string | null,
): Promise<"saved" | "phone-taken"> {
  const row: Record<string, unknown> = {
    user_id: userId,
    full_name: profile.fullName,
    date_of_birth: profile.dateOfBirth,
    gender: profile.gender,
    phone: profile.phone,
    digital_address: profile.digitalAddress,
    details_saved_at: new Date().toISOString(),
  };
  if (newAvatarPath) row.avatar_path = newAvatarPath;
  const { error } = await serverClient().from("customer_details").upsert(row, { onConflict: "user_id" });
  if (error?.code === UNIQUE_VIOLATION) return "phone-taken";
  if (error) fail("Saving the profile", error);
  return "saved";
}

export async function readAvatarPath(userId: string): Promise<string | null> {
  const { data, error } = await serverClient().from("customer_details").select("avatar_path").eq("user_id", userId).maybeSingle();
  if (error) fail("Reading the profile picture", error);
  return data?.avatar_path ?? null;
}

export async function markOnboardingFinished(userId: string): Promise<void> {
  const server = serverClient();
  // Make the row if needed, then set the time only once (calling twice is harmless).
  const { error: rowError } = await server
    .from("customer_details")
    .upsert({ user_id: userId }, { onConflict: "user_id", ignoreDuplicates: true });
  if (rowError) fail("Preparing the customer row", rowError);
  const { error } = await server
    .from("customer_details")
    .update({ onboarding_finished_at: new Date().toISOString() })
    .eq("user_id", userId)
    .is("onboarding_finished_at", null);
  if (error) fail("Saving onboarding finished", error);
}

export type MyDetails = {
  fullName: string | null;
  gender: "male" | "female" | null;
  phone: string | null;
  avatarPath: string | null;
  onboardingFinished: boolean;
  riskLevel: RiskLevel | null;
  segment: InvestorSegment | null;
};

/** The user's own details and latest risk profile, read AS THE USER (RLS). */
export async function readMyDetails(asUser: SupabaseClient, userId: string): Promise<MyDetails> {
  const [details, risk] = await Promise.all([
    asUser
      .from("customer_details")
      .select("full_name, gender, phone, avatar_path, onboarding_finished_at")
      .eq("user_id", userId)
      .maybeSingle(),
    asUser
      .from("risk_profiles")
      .select("level, segment")
      .eq("user_id", userId)
      .order("answered_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);
  if (details.error) fail("Reading the customer details", details.error);
  if (risk.error) fail("Reading the risk profile", risk.error);
  return {
    fullName: details.data?.full_name ?? null,
    gender: details.data?.gender ?? null,
    phone: details.data?.phone ?? null,
    avatarPath: details.data?.avatar_path ?? null,
    onboardingFinished: Boolean(details.data?.onboarding_finished_at),
    riskLevel: (risk.data?.level as RiskLevel | undefined) ?? null,
    segment: (risk.data?.segment as InvestorSegment | undefined) ?? null,
  };
}

/* ── risk_profiles ───────────────────────────────────────────────────────── */

export async function addRiskProfile(
  userId: string,
  entry: { segment: InvestorSegment; answers: Record<string, number>; score: number; level: RiskLevel },
): Promise<void> {
  const { error } = await serverClient().from("risk_profiles").insert({ user_id: userId, ...entry });
  if (error) fail("Saving the risk profile", error);
}

/* ── kyc_submissions ─────────────────────────────────────────────────────── */

export type Submission = {
  id: string;
  userId: string;
  nationality: string;
  document: IdentityDocumentId;
  status: "collecting" | "pending-review" | "approved" | "rejected";
  paths: Record<IdPart, string | null>;
  selfiePath: string | null;
};

const SUBMISSION_COLUMNS =
  "id, user_id, nationality, document_type, status, id_front_path, id_back_path, id_photo_page_path, selfie_path";

type SubmissionRow = {
  id: string;
  user_id: string;
  nationality: string;
  document_type: IdentityDocumentId;
  status: Submission["status"];
  id_front_path: string | null;
  id_back_path: string | null;
  id_photo_page_path: string | null;
  selfie_path: string | null;
};

function toSubmission(row: SubmissionRow): Submission {
  return {
    id: row.id,
    userId: row.user_id,
    nationality: row.nationality,
    document: row.document_type,
    status: row.status,
    paths: { front: row.id_front_path, back: row.id_back_path, "photo-page": row.id_photo_page_path },
    selfiePath: row.selfie_path,
  };
}

/** The user's open (collecting, waiting or approved) check, if any. Read with the secret key: paths are server-only. */
export async function readOpenSubmission(userId: string): Promise<Submission | null> {
  const { data, error } = await serverClient()
    .from("kyc_submissions")
    .select(SUBMISSION_COLUMNS)
    .eq("user_id", userId)
    .in("status", ["collecting", "pending-review", "approved"])
    .maybeSingle();
  if (error) fail("Reading the ID check", error);
  return data ? toSubmission(data as SubmissionRow) : null;
}

export async function startSubmission(userId: string, nationality: string, document: IdentityDocumentId): Promise<void> {
  const { error } = await serverClient()
    .from("kyc_submissions")
    .insert({ user_id: userId, nationality, document_type: document });
  // Two starts at once: the unique index lets only one through; the other is "already open".
  if (error?.code === UNIQUE_VIOLATION) return;
  if (error) fail("Starting the ID check", error);
}

/** Changing the document while collecting: the photos taken so far no longer fit, so they are dropped. */
export async function changeSubmissionDocument(submissionId: string, nationality: string, document: IdentityDocumentId): Promise<void> {
  const { error } = await serverClient()
    .from("kyc_submissions")
    .update({ nationality, document_type: document, id_front_path: null, id_back_path: null, id_photo_page_path: null })
    .eq("id", submissionId)
    .eq("status", "collecting");
  if (error) fail("Changing the ID document", error);
}

export async function savePartPath(submissionId: string, part: IdPart, path: string): Promise<void> {
  const { error } = await serverClient()
    .from("kyc_submissions")
    .update({ [PART_COLUMN[part]]: path })
    .eq("id", submissionId)
    .eq("status", "collecting");
  if (error) fail("Saving the ID photo", error);
}

/** Selfie in: the check is complete and waits for review. Only from "collecting", once. */
export async function sendForReview(submissionId: string, selfiePath: string, source: "camera" | "upload"): Promise<boolean> {
  const { data, error } = await serverClient()
    .from("kyc_submissions")
    .update({ selfie_path: selfiePath, selfie_source: source, status: "pending-review", submitted_at: new Date().toISOString() })
    .eq("id", submissionId)
    .eq("status", "collecting")
    .select("id");
  if (error) fail("Sending the ID check for review", error);
  return (data ?? []).length === 1;
}

/* ── Smile ID (decision 17) ─────────────────────────────────────────────── */

/** The customer's full name from their profile, if they have filled it in. */
export async function readFullName(userId: string): Promise<string | null> {
  const { data, error } = await serverClient().from("customer_details").select("full_name").eq("user_id", userId).maybeSingle();
  if (error) fail("Reading the customer's name", error);
  return data?.full_name ?? null;
}

/** Opens a camera session: keeps only the token's fingerprint, when it ends and when the customer agreed. */
export async function openProviderSession(
  submissionId: string,
  session: { tokenHash: string; expiresAt: Date; consentAt: Date },
): Promise<void> {
  const { error } = await serverClient()
    .from("kyc_submissions")
    .update({
      provider_session_hash: session.tokenHash,
      provider_session_expires_at: session.expiresAt.toISOString(),
      provider_consent_at: session.consentAt.toISOString(),
    })
    .eq("id", submissionId)
    .eq("status", "collecting");
  if (error) fail("Opening the camera session", error);
}

/**
 * Uses up a camera session, once: only if the fingerprint matches, it hasn't
 * ended, and the check is still collecting. Two sends at once → only one wins.
 */
export async function claimProviderSession(submissionId: string, tokenHash: string, now: Date): Promise<boolean> {
  const { data, error } = await serverClient()
    .from("kyc_submissions")
    .update({ provider_session_hash: null, provider_session_expires_at: null })
    .eq("id", submissionId)
    .eq("status", "collecting")
    .eq("provider_session_hash", tokenHash)
    .gt("provider_session_expires_at", now.toISOString())
    .select("id");
  if (error) fail("Using the camera session", error);
  return (data ?? []).length === 1;
}

/** Smile ID accepted the job: keep its id, so its result can find this check. */
export async function saveProviderJob(submissionId: string, provider: string, jobId: string): Promise<void> {
  const { error } = await serverClient()
    .from("kyc_submissions")
    .update({ provider, provider_reference: jobId, provider_status: "processing" })
    .eq("id", submissionId);
  if (error) fail("Saving the provider's job", error);
}

export type ProviderJob = { submissionId: string; userId: string; status: Submission["status"]; providerStatus: string | null };

export async function findSubmissionByJob(provider: string, jobId: string): Promise<ProviderJob | null> {
  const { data, error } = await serverClient()
    .from("kyc_submissions")
    .select("id, user_id, status, provider_status")
    .eq("provider", provider)
    .eq("provider_reference", jobId)
    .maybeSingle();
  if (error) fail("Finding the check of a provider job", error);
  return data ? { submissionId: data.id, userId: data.user_id, status: data.status, providerStatus: data.provider_status } : null;
}

/** The provider's verdict, for the reviewer. Staff still decide (decision 17). */
export async function saveProviderVerdict(
  submissionId: string,
  verdict: { status: string; reason: string | null; result: Record<string, unknown> },
): Promise<void> {
  const { error } = await serverClient()
    .from("kyc_submissions")
    .update({
      provider_status: verdict.status,
      provider_reason: verdict.reason,
      provider_result: verdict.result,
      provider_checked_at: new Date().toISOString(),
    })
    .eq("id", submissionId);
  if (error) fail("Saving the provider's verdict", error);
}

/* ── webhook_events ──────────────────────────────────────────────────────── */

/** Keeps a provider's message once. "duplicate": we already have it (providers resend). */
export async function recordWebhookEvent(
  provider: string,
  eventKey: string,
  payload: Record<string, unknown>,
): Promise<"new" | "duplicate"> {
  const { error } = await serverClient().from("webhook_events").insert({ provider, event_key: eventKey, payload });
  if (error?.code === UNIQUE_VIOLATION) return "duplicate";
  if (error) fail("Keeping the provider's message", error);
  return "new";
}

export async function markWebhookProcessed(provider: string, eventKey: string, outcome: string): Promise<void> {
  const { error } = await serverClient()
    .from("webhook_events")
    .update({ processed_at: new Date().toISOString(), outcome })
    .eq("provider", provider)
    .eq("event_key", eventKey);
  if (error) fail("Marking the provider's message done", error);
}

/* ── Staff: the review queue ─────────────────────────────────────────────── */

export type WaitingSubmission = {
  id: string;
  submittedAt: string;
  document: IdentityDocumentId;
  nationality: string;
  selfieSource: "camera" | "upload";
};

/** Checks waiting for review, oldest first (at most 50 at a time). */
export async function listWaitingSubmissions(): Promise<WaitingSubmission[]> {
  const { data, error } = await serverClient()
    .from("kyc_submissions")
    .select("id, submitted_at, document_type, nationality, selfie_source")
    .eq("status", "pending-review")
    .order("submitted_at", { ascending: true })
    .limit(50);
  if (error) fail("Listing the review queue", error);
  return (data ?? []).map((row) => ({
    id: row.id,
    submittedAt: row.submitted_at,
    document: row.document_type,
    nationality: row.nationality,
    selfieSource: row.selfie_source,
  }));
}

export type SubmissionForReview = Submission & {
  selfieSource: "camera" | "upload" | null;
  submittedAt: string | null;
  /** The provider's verdict (null with staff review only). */
  provider: { name: string; status: string | null; reason: string | null; checkedAt: string | null; result: unknown } | null;
  customer: { fullName: string | null; dateOfBirth: string | null; gender: string | null } | null;
};

export async function readSubmissionForReview(id: string): Promise<SubmissionForReview | null> {
  const server = serverClient();
  const { data, error } = await server
    .from("kyc_submissions")
    .select(`${SUBMISSION_COLUMNS}, selfie_source, submitted_at, provider, provider_status, provider_reason, provider_checked_at, provider_result`)
    .eq("id", id)
    .maybeSingle();
  if (error) fail("Reading the ID check", error);
  if (!data) return null;
  const { data: customer, error: customerError } = await server
    .from("customer_details")
    .select("full_name, date_of_birth, gender")
    .eq("user_id", data.user_id)
    .maybeSingle();
  if (customerError) fail("Reading the customer details", customerError);
  return {
    ...toSubmission(data as SubmissionRow),
    selfieSource: data.selfie_source,
    submittedAt: data.submitted_at,
    provider: data.provider
      ? {
          name: data.provider,
          status: data.provider_status,
          reason: data.provider_reason,
          checkedAt: data.provider_checked_at,
          result: data.provider_result,
        }
      : null,
    customer: customer
      ? { fullName: customer.full_name, dateOfBirth: customer.date_of_birth, gender: customer.gender }
      : null,
  };
}

/** Decides a check in the database function (one step, only once, never your own). Returns the customer's id. */
export async function reviewSubmission(
  id: string,
  reviewerId: string,
  decision: "approved" | "rejected",
  note: string | undefined,
  reason: string | undefined,
): Promise<string | "not-waiting"> {
  const { data, error } = await serverClient().rpc("review_kyc_submission", {
    p_submission_id: id,
    p_reviewer: reviewerId,
    p_decision: decision,
    p_note: note ?? null,
    p_reason: reason ?? null,
  });
  if (error?.message.includes("not waiting for review")) return "not-waiting";
  if (error) fail("Deciding the ID check", error);
  return data as string;
}

/* ── Storage ─────────────────────────────────────────────────────────────── */

export async function storePhoto(bucket: string, path: string, bytes: Uint8Array, type: string): Promise<void> {
  const { error } = await serverClient().storage.from(bucket).upload(path, bytes, { contentType: type, upsert: true });
  if (error) fail("Storing the photo", error);
}

/** Removes photos that were replaced. A failure here only leaves a stray file, so it doesn't stop the request. */
export async function removePhotos(bucket: string, paths: string[]): Promise<void> {
  if (paths.length === 0) return;
  const { error } = await serverClient().storage.from(bucket).remove(paths);
  if (error) console.error(`[kyc] removing replaced photos failed: ${error.message}`);
}

/** A link to a private photo that stops working after `seconds`. */
export async function temporaryLink(bucket: string, path: string, seconds: number): Promise<string | null> {
  const { data, error } = await serverClient().storage.from(bucket).createSignedUrl(path, seconds);
  if (error || !data) return null;
  return data.signedUrl;
}
