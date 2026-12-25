import { LogoWordmark } from "@/components/brand/Logo";

/** The top bar of staff pages: the logo, a "Staff" badge, and an optional action on the right. */
export function OpsHeader({ action }: { action?: React.ReactNode }) {
  return (
    <header className="border-b border-black/5 bg-white">
      <div className="mx-auto flex h-16 max-w-6xl items-center gap-3 px-6">
        <LogoWordmark tone="brand" className="h-5" />
        <span className="rounded-full bg-brand-50 px-3 py-1 text-xs font-semibold text-brand-700">Staff</span>
        {action && <div className="ml-auto">{action}</div>}
      </div>
    </header>
  );
}
