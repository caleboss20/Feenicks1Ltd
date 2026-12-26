import "server-only";

import type { IdentityDocumentId } from "@/features/kyc/identityDocuments";
import { readServerConfig, type SmileIdSettings } from "@/server/platform/config/serverConfig";
import type { Fetcher } from "./kyc.smileid";

/**
 * Which KYC provider checks IDs, and how our server reaches it.
 *
 * In simple words: by default (KYC_PROVIDER=manual) a person on staff checks
 * every ID. With KYC_PROVIDER=smileid and complete Smile ID settings,
 * Smile ID's camera takes the selfie, Smile ID checks the ID, the face match
 * and liveness, and its verdict is shown to the reviewer. Staff still make
 * the decision (automatic approval waits for rules the backend developer and CEO agree,
 * decision 17).
 */

/** Smile ID's settings, or null while the provider is "manual". */
export function smileIdSettings(): SmileIdSettings | null {
  return readServerConfig().smileId;
}

/** How long we wait for Smile ID. Their webhook must be answered within 35 seconds. */
const SMILE_TIMEOUT_MS = 10_000;

/** The real HTTP call, with a time limit so a slow provider can't hold our server. */
export const smileFetch: Fetcher = (url, init) => fetch(url, { ...init, signal: AbortSignal.timeout(SMILE_TIMEOUT_MS), cache: "no-store" });

/** Smile ID's name for each of our documents (Ghana list, Smile ID "Supported Documents"). */
export const SMILE_ID_TYPES: Record<IdentityDocumentId, string> = {
  "ghana-card": "IDENTITY_CARD",
  "non-citizen-ghana-card": "RESIDENT_ID",
  "drivers-licence": "DRIVERS_LICENSE",
  passport: "PASSPORT",
};
