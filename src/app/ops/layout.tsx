import type { Metadata } from "next";
import { LogoWordmark } from "@/components/brand/Logo";

/**
 * Layout for staff pages (`/ops/…`): a plain, wide page for a laptop, apart
 * from the customer app. It never appears in customer screens.
 *
 * NOT the security: each page checks the visitor itself (requireStaffPage),
 * because a layout isn't run again when moving between pages. The API checks
 * again on every request.
 */
export const metadata: Metadata = {
  title: { default: "Staff", template: "%s | Feenicks1 staff" },
  robots: { index: false, follow: false },
  // Photo links must not leak to other sites through the Referer header.
  referrer: "no-referrer",
};

export default function OpsLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <div className="min-h-dvh bg-neutral-50 text-foreground">
      <header className="border-b border-black/5 bg-white">
        <div className="mx-auto flex h-16 max-w-6xl items-center gap-3 px-6">
          <LogoWordmark className="h-7 w-auto" />
          <span className="rounded-full bg-brand-50 px-3 py-1 text-xs font-semibold text-brand-700">Staff</span>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-6 py-8">{children}</main>
    </div>
  );
}
