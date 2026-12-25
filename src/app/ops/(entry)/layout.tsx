import { OpsHeader } from "@/features/ops/OpsHeader";

/** Staff log-in pages: the header without "Log out". */
export default function OpsEntryLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <>
      <OpsHeader />
      <main className="mx-auto max-w-6xl px-6 py-12">{children}</main>
    </>
  );
}
