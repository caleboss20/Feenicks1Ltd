import type { Metadata } from "next";
import { KycQueueScreen } from "@/features/ops/KycQueueScreen";
import { KYC_REVIEWERS, requireStaffPage } from "@/server/platform/http/staffPage";

/**
 * Route: `/ops/kyc` (staff: ID checks waiting for review).
 * Reviewers with two-step done only; anyone else gets "not found".
 */
export const metadata: Metadata = { title: "ID checks" };

export default async function OpsKycPage() {
  await requireStaffPage(KYC_REVIEWERS);
  return <KycQueueScreen />;
}
