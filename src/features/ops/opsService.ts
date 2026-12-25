import { getFromApi, postToApi, type ApiFailure } from "@/lib/apiClient";

/**
 * Staff review of ID checks: the only door between the staff screens and
 * the server (`/api/ops/kyc…`).
 *
 * In simple words: the screens ask this file for the waiting list, one check
 * and the decision; this file calls the API. The API checks on every call
 * that the person is a reviewer with two-step done, so these screens can't
 * see or do anything the server wouldn't allow anyway.
 *
 * No demo version: staff pages exist only with the real server (in demo mode
 * the page answers "not found").
 */

export type WaitingCheck = {
  id: string;
  submittedAt: string | null;
  document: string | null;
  nationality: string | null;
  selfieSource: "camera" | "upload" | null;
};

export type CheckForReview = {
  id: string;
  status: string;
  document: string | null;
  nationality: string | null;
  selfieSource: "camera" | "upload" | null;
  submittedAt: string | null;
  customer: { fullName: string | null; dateOfBirth: string | null; gender: string | null } | null;
  provider: { name: string; status: string | null; reason: string | null; checkedAt: string | null } | null;
  /** Private links that stop working after `photoLinksExpireInSeconds`. */
  photos: { front: string | null; back: string | null; photoPage: string | null; selfie: string | null };
  photoLinksExpireInSeconds: number;
};

export type Review = { decision: "approved"; note?: string } | { decision: "rejected"; reason: string; note?: string };

type Result<T> = { ok: true; value: T } | ApiFailure;

export async function listWaitingChecks(): Promise<Result<WaitingCheck[]>> {
  const answer = await getFromApi<{ waiting: WaitingCheck[] }>("/api/ops/kyc");
  if (!answer.ok) return answer;
  return { ok: true, value: Array.isArray(answer.waiting) ? answer.waiting : [] };
}

/** Opening a check is written in the audit log on the server, every time. */
export async function openCheck(id: string): Promise<Result<CheckForReview>> {
  const answer = await getFromApi<{ check: CheckForReview }>(`/api/ops/kyc/${encodeURIComponent(id)}`);
  if (!answer.ok) return answer;
  return { ok: true, value: answer.check };
}

export async function decideCheck(id: string, review: Review): Promise<{ ok: true } | ApiFailure> {
  const answer = await postToApi(`/api/ops/kyc/${encodeURIComponent(id)}/review`, review);
  return answer.ok ? { ok: true } : answer;
}

/* ── Staff log-in ─────────────────────────────────────────────────────── */

export type StaffLogInStep = "set-up-two-step" | "two-step";

/** Password first. Customer accounts get the same answer as a wrong password. */
export async function staffLogIn(email: string, password: string): Promise<Result<StaffLogInStep>> {
  const answer = await postToApi<{ nextStep: StaffLogInStep }>("/api/ops/auth/login", { email, password });
  if (!answer.ok) return answer;
  return { ok: true, value: answer.nextStep === "set-up-two-step" ? "set-up-two-step" : "two-step" };
}

export async function staffTwoStepStatus(): Promise<Result<{ hasAuthenticator: boolean }>> {
  const answer = await getFromApi<{ hasAuthenticator: boolean }>("/api/ops/auth/two-step");
  if (!answer.ok) return answer;
  return { ok: true, value: { hasAuthenticator: answer.hasAuthenticator === true } };
}

/** First log-in: the secret for the authenticator app, as a QR code link and as text. */
export async function startStaffTwoStepSetup(): Promise<Result<{ secret: string; otpAuthUri: string }>> {
  const answer = await postToApi<{ secret: string; otpAuthUri: string }>("/api/ops/auth/two-step/setup");
  if (!answer.ok) return answer;
  return { ok: true, value: { secret: answer.secret, otpAuthUri: answer.otpAuthUri } };
}

export async function confirmStaffTwoStepSetup(code: string): Promise<{ ok: true } | ApiFailure> {
  const answer = await postToApi("/api/ops/auth/two-step/confirm", { code });
  return answer.ok ? { ok: true } : answer;
}

export async function verifyStaffTwoStep(code: string): Promise<{ ok: true } | ApiFailure> {
  const answer = await postToApi("/api/ops/auth/two-step/verify", { code });
  return answer.ok ? { ok: true } : answer;
}

/** Ends the staff session (the same log-out route as the customer app). */
export async function staffLogOut(): Promise<void> {
  await postToApi("/api/auth/logout");
}

/** The browser logs staff out after this long without activity (the server refuses after it too). */
export const STAFF_IDLE_MS = 15 * 60 * 1000;

/** A rejection reason is shown to the customer, so it must say something (the server checks too). */
export const MIN_REASON_LENGTH = 5;
export const MAX_REASON_LENGTH = 300;
export const MAX_NOTE_LENGTH = 1000;
