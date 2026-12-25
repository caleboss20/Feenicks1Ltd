import "server-only";

import type { IdentityDocumentId } from "@/features/kyc/identityDocuments";

/**
 * KYC provider adapter: the one place an outside ID-checking company plugs in.
 *
 * In simple words: today every ID check goes to a person on staff (a
 * kyc_reviewer). When the company chooses a provider (decision 17, e.g.
 * Smile ID for Ghana Card checks against the NIA record, face match and
 * liveness), only this file changes: it sends the photos, and the answer
 * decides whether the check is approved automatically, refused, or still
 * sent to staff. Nothing else in the module needs to know which provider it is.
 *
 * Must never: decide on its own that a check is approved without the
 * provider saying so, or log the photos or the provider's raw answer
 * (they hold personal data).
 */

export type ProviderCheck = {
  submissionId: string;
  userId: string;
  document: IdentityDocumentId;
  /** Where the photos are stored (private bucket "kyc-documents"). */
  photoPaths: { front?: string; back?: string; photoPage?: string; selfie: string };
  /** "upload" selfies get stricter checks (kycService.ts on the phone explains why). */
  selfieSource: "camera" | "upload";
};

export type ProviderOutcome =
  /** A person must look at it (always, for now). */
  | { kind: "needs-review" }
  /** The provider answered; kept in kyc_submissions.provider_result. Staff still decide until rules for automatic approval are agreed. */
  | { kind: "checked"; provider: string; reference: string; result: Record<string, unknown> };

export type KycProvider = {
  name: string;
  check: (submission: ProviderCheck) => Promise<ProviderOutcome>;
};

/** Today: no provider, so every check waits for a person on staff. */
export const manualReviewOnly: KycProvider = {
  name: "manual",
  check: async () => ({ kind: "needs-review" }),
};

/** The provider in use. Swap this when decision 17 is made. */
export const kycProvider: KycProvider = manualReviewOnly;
