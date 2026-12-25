"use client";

/**
 * Staff: one ID check (`/ops/kyc/<id>`).
 *
 *   ← Back to the list
 *   Ghana Card · Ghana                         sent 25 Dec, 14:05
 *   ┌ Customer ──────────┐ ┌ Front ──┐ ┌ Back ───┐ ┌ Selfie ─┐
 *   │ name, birth, gender│ │  photo  │ │  photo  │ │  photo  │
 *   └────────────────────┘ └─────────┘ └─────────┘ └─────────┘
 *   Note for staff (optional)      Reason for the customer (to reject)
 *   [ Reject ]  [ Approve ]
 *
 * In simple words: the reviewer compares the photos with the details, then
 * approves or rejects with a reason the customer will read. Both ask "are you
 * sure?" first. The server checks again that the person is a reviewer, that
 * the check is still waiting, and that it isn't their own.
 *
 * The photo links stop working after about a minute (a leaked link is soon
 * useless). Photos already on screen stay; "Reload photos" gets fresh links.
 */

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { LoadingSpinner } from "@/components/ui/LoadingSpinner";
import { ROUTES } from "@/config/routes";
import {
  decideCheck,
  MAX_NOTE_LENGTH,
  MAX_REASON_LENGTH,
  MIN_REASON_LENGTH,
  openCheck,
  type CheckForReview,
} from "./opsService";
import { countryLabel, dateLabel, dateTimeLabel, documentLabel, genderLabel, selfieLabel } from "./opsLabels";
import { OpsPageHeader } from "./OpsPageHeader";

type Asking = "approved" | "rejected" | null;

export function KycReviewScreen({ id }: { id: string }) {
  const router = useRouter();
  const [check, setCheck] = useState<CheckForReview | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [note, setNote] = useState("");
  const [reason, setReason] = useState("");
  const [asking, setAsking] = useState<Asking>(null);
  const [isDeciding, setIsDeciding] = useState(false);

  const load = useCallback(async () => {
    setIsLoading(true);
    const result = await openCheck(id);
    if (result.ok) {
      setCheck(result.value);
      setProblem(null);
    } else {
      setProblem(result.message);
    }
    setIsLoading(false);
  }, [id]);

  useEffect(() => {
    // Loading data from the server when the page opens.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const reasonIsLongEnough = reason.trim().length >= MIN_REASON_LENGTH;
  const isWaiting = check?.status === "pending-review";

  const decide = async () => {
    if (!asking) return;
    setIsDeciding(true);
    const result = await decideCheck(
      id,
      asking === "approved"
        ? { decision: "approved", ...(note.trim() ? { note: note.trim() } : {}) }
        : { decision: "rejected", reason: reason.trim(), ...(note.trim() ? { note: note.trim() } : {}) },
    );
    setIsDeciding(false);
    setAsking(null);
    if (result.ok) {
      router.push(ROUTES.opsKyc);
    } else {
      setProblem(result.message);
    }
  };

  return (
    <>
      <Link href={ROUTES.opsKyc} className="mb-4 inline-block text-sm font-medium text-brand-700 hover:underline">
        ← Back to the list
      </Link>

      {check === null && isLoading && (
        <div className="flex justify-center py-16">
          <LoadingSpinner label="Opening the ID check" />
        </div>
      )}

      {problem && (
        <p role="alert" className="mb-4 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">
          {problem}
        </p>
      )}

      {check && (
        <>
          <OpsPageHeader
            title={`${documentLabel(check.document)} · ${countryLabel(check.nationality)}`}
            subtitle={`Sent ${dateTimeLabel(check.submittedAt)} · Selfie: ${selfieLabel(check.selfieSource)}`}
            action={
              <Button variant="soft" onClick={() => void load()} isLoading={isLoading} loadingLabel="Reloading">
                Reload photos
              </Button>
            }
          />

          {!isWaiting && (
            <p className="mb-4 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-800">
              This check isn&apos;t waiting for review any more.
            </p>
          )}

          <div className="grid gap-4 lg:grid-cols-[minmax(0,18rem)_1fr]">
            <section className="rounded-2xl bg-white p-5 ring-1 ring-black/5" aria-labelledby="customer-heading">
              <h2 id="customer-heading" className="mb-3 font-semibold">
                Customer
              </h2>
              <dl className="space-y-3 text-sm">
                <Detail label="Full name" value={check.customer?.fullName ?? "Not given"} />
                <Detail label="Date of birth" value={dateLabel(check.customer?.dateOfBirth ?? null)} />
                <Detail label="Gender" value={genderLabel(check.customer?.gender ?? null)} />
                <Detail label="Nationality" value={countryLabel(check.nationality)} />
                {check.provider && (
                  <Detail
                    label={`Automatic check (${check.provider.name})`}
                    value={[check.provider.status, check.provider.reason].filter(Boolean).join(": ") || "No answer yet"}
                  />
                )}
              </dl>
            </section>

            <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3" aria-label="Photos">
              <Photo label="Front" src={check.photos.front} />
              <Photo label="Back" src={check.photos.back} />
              <Photo label="Photo page" src={check.photos.photoPage} />
              <Photo label="Selfie" src={check.photos.selfie} />
            </section>
          </div>

          {isWaiting && (
            <section className="mt-6 rounded-2xl bg-white p-5 ring-1 ring-black/5" aria-labelledby="decision-heading">
              <h2 id="decision-heading" className="mb-4 font-semibold">
                Decision
              </h2>
              <div className="grid gap-4 md:grid-cols-2">
                <label className="block text-sm">
                  <span className="mb-1 block font-medium">Reason for the customer (needed to reject)</span>
                  <textarea
                    value={reason}
                    onChange={(event) => setReason(event.target.value)}
                    maxLength={MAX_REASON_LENGTH}
                    rows={3}
                    placeholder="e.g. The photo of the back of the card is blurred. Please take it again."
                    className="w-full rounded-xl bg-neutral-100 px-4 py-3 focus:bg-brand-50 focus:outline-2 focus:outline-brand-400"
                  />
                  <span className="mt-1 block text-xs text-neutral-500">The customer will read this.</span>
                </label>
                <label className="block text-sm">
                  <span className="mb-1 block font-medium">Note for staff (optional)</span>
                  <textarea
                    value={note}
                    onChange={(event) => setNote(event.target.value)}
                    maxLength={MAX_NOTE_LENGTH}
                    rows={3}
                    className="w-full rounded-xl bg-neutral-100 px-4 py-3 focus:bg-brand-50 focus:outline-2 focus:outline-brand-400"
                  />
                  <span className="mt-1 block text-xs text-neutral-500">Only staff see this.</span>
                </label>
              </div>
              <div className="mt-5 flex flex-wrap justify-end gap-3">
                <Button
                  variant="secondary"
                  disabled={!reasonIsLongEnough}
                  onClick={() => setAsking("rejected")}
                  title={reasonIsLongEnough ? undefined : "Write a reason for the customer first"}
                >
                  Reject
                </Button>
                <Button onClick={() => setAsking("approved")}>Approve</Button>
              </div>
            </section>
          )}
        </>
      )}

      <ConfirmDialog
        open={asking !== null}
        tone={asking === "rejected" ? "danger" : "default"}
        title={asking === "rejected" ? "Reject this ID check?" : "Approve this ID check?"}
        message={
          asking === "rejected"
            ? "The customer will be asked to try again, with your reason."
            : "The customer's identity will be marked as verified."
        }
        confirmLabel={asking === "rejected" ? "Reject" : "Approve"}
        isConfirming={isDeciding}
        onConfirm={() => void decide()}
        onCancel={() => setAsking(null)}
      />
    </>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-neutral-500">{label}</dt>
      <dd className="font-medium break-words">{value}</dd>
    </div>
  );
}

function Photo({ label, src }: { label: string; src: string | null }) {
  if (!src) return null;
  return (
    <figure className="overflow-hidden rounded-2xl bg-white ring-1 ring-black/5">
      <a href={src} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer" title="Open full size">
        {/* A private link that expires in about a minute: next/image would copy it through its own cache. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={src} alt={label} referrerPolicy="no-referrer" className="aspect-[4/3] w-full bg-neutral-100 object-contain" />
      </a>
      <figcaption className="px-4 py-2 text-sm font-medium">{label}</figcaption>
    </figure>
  );
}
