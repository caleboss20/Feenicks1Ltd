import type { Metadata } from "next";
import { StaffTwoStepScreen } from "@/features/ops/StaffTwoStepScreen";
import { requireStaffAccountLoggedIn } from "@/server/platform/http/staffPage";

/**
 * Route: `/ops/two-step` (staff log-in, step 2: set up or type the
 * authenticator code). Only a staff account that has typed its password.
 */
export const metadata: Metadata = { title: "Two-step" };

export default async function OpsTwoStepPage() {
  await requireStaffAccountLoggedIn();
  return <StaffTwoStepScreen />;
}
