import "server-only";

import { notFound, redirect } from "next/navigation";
import { accountKind, staffPageAccess } from "./secureRouteLive";
import { supabaseAsUser } from "@/server/db/supabaseClients";
import type { StaffRole } from "./secureRoute";

/**
 * The door checks for staff pages (`src/app/ops/…`).
 *
 * In simple words: call one at the top of every staff page.
 *   - requireStaffPage(roles): the staff tools. A staff account with the role,
 *     two-step done in this login and active in the last 15 minutes sees the
 *     page. A staff account that must log in (again) goes to /ops/login.
 *     A customer, or staff without the role, gets "not found" (404).
 *   - requireStaffAccountLoggedIn(): the two-step step of the staff log-in.
 *     Only a staff account that has typed its password gets there.
 *   - requireStaffLogInPage(): the staff log-in page. Not found in demo mode
 *     (staff pages exist only with the real server).
 *
 * Why in every page and not in the layout: Next.js doesn't run a layout again
 * when you move between pages, so a check there could be skipped
 * (node_modules/next/dist/docs/01-app/02-guides/authentication.md, "Layouts
 * and auth checks"). The API routes the pages call check again anyway.
 *
 * Staff pages are the only screens allowed to import this file (eslint.config.mjs).
 */

/** Where staff log in. Kept here too, so server code doesn't import the screens' route list. */
export const STAFF_LOG_IN_PATH = "/ops/login";

export async function requireStaffPage(allowed: readonly StaffRole[]): Promise<void> {
  const access = await staffPageAccess(allowed);
  if (access === "log-in") redirect(STAFF_LOG_IN_PATH);
  if (access !== "ok") notFound();
}

export async function requireStaffAccountLoggedIn(): Promise<void> {
  const supabase = await supabaseAsUser().catch(() => null);
  if (!supabase) notFound();
  const { data } = await supabase.auth.getUser();
  if (!data.user) redirect(STAFF_LOG_IN_PATH);
  if ((await accountKind(data.user.id)) !== "staff") redirect(STAFF_LOG_IN_PATH);
}

export async function requireStaffLogInPage(): Promise<void> {
  const supabase = await supabaseAsUser().catch(() => null);
  if (!supabase) notFound();
}

/** Who may review ID checks (the same list as the /api/ops/kyc routes). */
export const KYC_REVIEWERS: readonly StaffRole[] = ["kyc_reviewer", "admin"];
