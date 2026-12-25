import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { KycReviewScreen } from "@/features/ops/KycReviewScreen";
import { KYC_REVIEWERS, requireStaffPage } from "@/server/platform/http/staffPage";

/**
 * Route: `/ops/kyc/<id>` (staff: one ID check, to approve or reject).
 * Reviewers with two-step done only; anyone else gets "not found".
 */
export const metadata: Metadata = { title: "Review an ID check" };

const CHECK_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function OpsKycCheckPage({ params }: { params: Promise<{ id: string }> }) {
  await requireStaffPage(KYC_REVIEWERS);
  const { id } = await params;
  if (!CHECK_ID.test(id)) notFound();
  return <KycReviewScreen id={id} />;
}
