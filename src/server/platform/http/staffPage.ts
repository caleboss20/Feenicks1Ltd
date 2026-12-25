import "server-only";

import { notFound } from "next/navigation";
import { isStaffWith } from "./secureRouteLive";
import type { StaffRole } from "./secureRoute";

/**
 * The door check for staff pages (`src/app/ops/…`).
 *
 * In simple words: call it at the top of every staff page. If the visitor is
 * not staff with the right role and two-step done, the page answers "not
 * found" (404), as if it didn't exist, so outsiders can't even tell it's there.
 *
 * Why in every page and not in the layout: Next.js doesn't run a layout again
 * when you move between pages, so a check there could be skipped
 * (node_modules/next/dist/docs/01-app/02-guides/authentication.md, "Layouts
 * and auth checks"). The API routes the page calls check again on every request.
 *
 * Staff pages are the only screens allowed to import this file (eslint.config.mjs).
 */
export async function requireStaffPage(allowed: readonly StaffRole[]): Promise<void> {
  if (!(await isStaffWith(allowed))) notFound();
}

/** Who may review ID checks (the same list as the /api/ops/kyc routes). */
export const KYC_REVIEWERS: readonly StaffRole[] = ["kyc_reviewer", "admin"];
