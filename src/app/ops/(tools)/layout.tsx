import { OpsHeader } from "@/features/ops/OpsHeader";
import { StaffSessionBar } from "@/features/ops/StaffSessionBar";

/** Staff tools: the header with "Log out", and the 15-minute idle log-out. */
export default function OpsToolsLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <>
      <OpsHeader action={<StaffSessionBar />} />
      <main className="mx-auto max-w-6xl px-6 py-8">{children}</main>
    </>
  );
}
