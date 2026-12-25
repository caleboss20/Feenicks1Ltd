import type { Metadata } from "next";
import { StaffLogInScreen } from "@/features/ops/StaffLogInScreen";
import { requireStaffLogInPage } from "@/server/platform/http/staffPage";

/**
 * Route: `/ops/login` (staff log-in, step 1). Not linked from the customer
 * app; only works with the real server.
 */
export const metadata: Metadata = { title: "Log in" };

export default async function OpsLogInPage() {
  await requireStaffLogInPage();
  return <StaffLogInScreen />;
}
