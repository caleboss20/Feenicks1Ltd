import type { Metadata } from "next";

/**
 * Layout for all staff pages (`/ops/…`): plain and wide, for a laptop, apart
 * from the customer app. Nothing in the customer app links here.
 *
 * NOT the security: each page checks the visitor itself (staffPage.ts),
 * because a layout isn't run again when moving between pages. The API checks
 * again on every request.
 *
 *   (entry)/  log-in and two-step: no "Log out" button
 *   (tools)/  the staff tools: "Log out" and the 15-minute idle log-out
 */
export const metadata: Metadata = {
  title: { default: "Staff", template: "%s | Feenicks1 staff" },
  robots: { index: false, follow: false },
  // Photo links must not leak to other sites through the Referer header.
  referrer: "no-referrer",
};

export default function OpsLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <div className="min-h-dvh bg-neutral-50 text-foreground">{children}</div>;
}
