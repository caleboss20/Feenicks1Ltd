"use client";

/**
 * Staff log-in, step 2 (`/ops/two-step`): the authenticator code.
 *
 *   First log-in:  scan the QR code with an authenticator app (or type the
 *                  key), then type the 6-digit code it shows → two-step is on.
 *   Every log-in:  type the 6-digit code. Nothing is remembered: staff type
 *                  it every time.
 *
 * After the code the staff tools open (`/ops/kyc`). The server only then
 * starts the staff session, which ends after 15 minutes without activity.
 */

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { LoadingSpinner } from "@/components/ui/LoadingSpinner";
import { QrCode } from "@/components/ui/QrCode";
import { VerificationCodeInput } from "@/components/ui/VerificationCodeInput";
import { ROUTES } from "@/config/routes";
import {
  confirmStaffTwoStepSetup,
  startStaffTwoStepSetup,
  staffTwoStepStatus,
  verifyStaffTwoStep,
} from "./opsService";

type Stage =
  | { kind: "loading" }
  | { kind: "set-up"; secret: string; otpAuthUri: string }
  | { kind: "verify" }
  | { kind: "failed"; message: string };

const CODE_LENGTH = 6;

export function StaffTwoStepScreen() {
  const router = useRouter();
  const [stage, setStage] = useState<Stage>({ kind: "loading" });
  const [code, setCode] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [isSending, setIsSending] = useState(false);
  // Starting setup twice at once would make two authenticators and the two
  // requests would fight over the session (React runs effects twice in
  // development). So the page asks the server only once.
  const hasStarted = useRef(false);

  const load = useCallback(async () => {
    if (hasStarted.current) return;
    hasStarted.current = true;
    const status = await staffTwoStepStatus();
    if (!status.ok) {
      // Not logged in as staff (any more): start again.
      router.replace(ROUTES.opsLogIn);
      return;
    }
    if (status.value.hasAuthenticator) {
      setStage({ kind: "verify" });
      return;
    }
    const setup = await startStaffTwoStepSetup();
    setStage(setup.ok ? { kind: "set-up", ...setup.value } : { kind: "failed", message: setup.message });
  }, [router]);

  useEffect(() => {
    // Asking the server which step this is when the page opens.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const send = async (value: string) => {
    if (value.length !== CODE_LENGTH || isSending) return;
    setIsSending(true);
    setProblem(null);
    const result = stage.kind === "set-up" ? await confirmStaffTwoStepSetup(value) : await verifyStaffTwoStep(value);
    setIsSending(false);
    if (result.ok) {
      router.replace(ROUTES.opsKyc);
    } else {
      setProblem(result.message);
      setCode("");
    }
  };

  return (
    <div className="mx-auto max-w-sm">
      <h1 className="font-display text-2xl font-semibold">
        {stage.kind === "set-up" ? "Set up your authenticator" : "Enter your code"}
      </h1>

      {stage.kind === "loading" && (
        <div className="flex justify-center py-16">
          <LoadingSpinner label="Loading" />
        </div>
      )}

      {stage.kind === "failed" && (
        <p role="alert" className="mt-6 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">
          {stage.message}
        </p>
      )}

      {stage.kind === "set-up" && (
        <>
          <p className="mt-1 text-sm text-neutral-500">
            Staff always use two-step. Scan this with an authenticator app (Google Authenticator, Microsoft
            Authenticator or 1Password), then type the 6-digit code it shows.
          </p>
          <div className="mt-6 flex justify-center rounded-2xl bg-white p-4 ring-1 ring-black/5">
            <QrCode value={stage.otpAuthUri} label="QR code for your authenticator app" className="size-48" />
          </div>
          <p className="mt-3 text-center text-xs text-neutral-500">
            Can&apos;t scan? Type this key: <span className="font-mono break-all select-all">{stage.secret}</span>
          </p>
        </>
      )}

      {stage.kind === "verify" && (
        <p className="mt-1 text-sm text-neutral-500">Open your authenticator app and type the 6-digit code for Feenicks1 staff.</p>
      )}

      {(stage.kind === "set-up" || stage.kind === "verify") && (
        <div className="mt-6 space-y-4">
          <VerificationCodeInput
            length={CODE_LENGTH}
            value={code}
            onChange={setCode}
            onComplete={(value) => void send(value)}
            hasError={Boolean(problem)}
            label="Authenticator code"
            autoFocus
          />
          {problem && (
            <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">
              {problem}
            </p>
          )}
          <Button size="lg" fullWidth onClick={() => void send(code)} isLoading={isSending} loadingLabel="Checking" disabled={code.length !== CODE_LENGTH}>
            Continue
          </Button>
        </div>
      )}
    </div>
  );
}
