"use client";

/**
 * Staff: ID checks waiting for review, oldest first (`/ops/kyc`).
 *
 *   ID checks to review                         [Refresh]
 *   ┌──────────────────────────────────────────────────┐
 *   │ Ghana Card · Ghana · Live camera   25 Dec, 14:05 │ → /ops/kyc/<id>
 *   └──────────────────────────────────────────────────┘
 *
 * The list shows no names or photos: those load only when a reviewer opens
 * one check, and each opening is written in the audit log.
 */

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/Button";
import { LoadingSpinner } from "@/components/ui/LoadingSpinner";
import { opsKycCheckHref } from "@/config/routes";
import { listWaitingChecks, type WaitingCheck } from "./opsService";
import { countryLabel, dateTimeLabel, documentLabel, selfieLabel } from "./opsLabels";
import { OpsPageHeader } from "./OpsPageHeader";

export function KycQueueScreen() {
  const [checks, setChecks] = useState<WaitingCheck[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const load = useCallback(async () => {
    setIsLoading(true);
    const result = await listWaitingChecks();
    if (result.ok) {
      setChecks(result.value);
      setProblem(null);
    } else {
      setProblem(result.message);
    }
    setIsLoading(false);
  }, []);

  useEffect(() => {
    // Loading data from the server when the page opens.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  return (
    <>
      <OpsPageHeader
        title="ID checks to review"
        subtitle="Oldest first. Open one to see the photos and decide."
        action={
          <Button variant="soft" onClick={() => void load()} isLoading={isLoading} loadingLabel="Refreshing">
            Refresh
          </Button>
        }
      />

      {problem && (
        <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">
          {problem}
        </p>
      )}

      {checks === null && isLoading && (
        <div className="flex justify-center py-16">
          <LoadingSpinner label="Loading the ID checks" />
        </div>
      )}

      {checks !== null && checks.length === 0 && (
        <p className="rounded-2xl bg-white px-6 py-12 text-center text-sm text-neutral-500 ring-1 ring-black/5">
          Nothing to review right now.
        </p>
      )}

      {checks !== null && checks.length > 0 && (
        <ul className="divide-y divide-black/5 overflow-hidden rounded-2xl bg-white ring-1 ring-black/5">
          {checks.map((check) => (
            <li key={check.id}>
              <Link
                href={opsKycCheckHref(check.id)}
                className="flex flex-wrap items-center justify-between gap-2 px-5 py-4 hover:bg-brand-50 focus-visible:bg-brand-50 focus-visible:outline-none"
              >
                <span className="font-medium">
                  {documentLabel(check.document)}
                  <span className="font-normal text-neutral-500">
                    {" "}
                    · {countryLabel(check.nationality)} · {selfieLabel(check.selfieSource)}
                  </span>
                </span>
                <span className="text-sm text-neutral-500">{dateTimeLabel(check.submittedAt)}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
