import { DEMO_DELAY_MS, IS_DEMO_MODE, wait } from "@/config/demoMode";
import * as demo from "@/demo/demoAccounts";
import { notifySessionAccount } from "@/demo/demoNotifications";
import { putToApi, sendFormToApi, type ApiResult } from "@/lib/apiClient";
import { makeSquareThumbnail } from "@/lib/imageThumbnail";
import { shrinkPhoto, squarePicture } from "@/lib/shrinkPhoto";
import { ROUTES } from "@/config/routes";
import { isStepAfter, stepAfterProfile } from "@/features/auth/accountProgress";
import { readLiveAccount, refreshCurrentAccount } from "@/features/auth/liveAccount";
import type { CountryCode, DocumentSide, IdentityDocumentId } from "./identityDocuments";
import type { InvestmentGoalId } from "./investmentGoals";
import type { ProfileValues } from "./profileValidation";

/**
 * KYC service: the single place the identity-verification screens talk to
 * the server. Screens never `fetch` directly.
 *
 * In DEMO MODE (see config/demoMode.ts) every call succeeds, and the
 * account's progress is saved in this browser (src/demo) so a user who
 * logs out can carry on where they left off. The real server records
 * progress itself as it receives each step.
 *
 * With demo mode OFF, each call goes to our server (src/server/modules/kyc).
 * Photos are shrunk first (lib/shrinkPhoto.ts). The ID check then waits for
 * a person on staff (or, later, the KYC provider); the customer carries on
 * with their profile meanwhile, and money waits for the approval.
 */

/** `field`: the form field the problem is about, so the screen can show it there. */
export type KycResult = { ok: true } | { ok: false; message: string; field?: "phone" };

/** One phone number, one account (demoAccounts.isPhoneTakenByAnother). */
export const PHONE_TAKEN_MESSAGE =
  "This number is already registered to another account. Use a different number.";

/** The server's answer as a KycResult (keeping `field: "phone"` when it says so). */
function asKycResult(answer: ApiResult): KycResult {
  if (answer.ok) return { ok: true };
  return answer.field === "phone" ? { ok: false, message: answer.message, field: "phone" } : { ok: false, message: answer.message };
}

/** After a step the server records, ask it again who is here (the step moved on). */
async function refreshedIfOk(result: KycResult): Promise<KycResult> {
  if (result.ok) await refreshCurrentAccount();
  return result;
}

/**
 * Saves the user's investment goals (used to recommend suitable plans).
 * An empty list means they skipped the question.
 */
export async function saveInvestmentGoals(goals: InvestmentGoalId[]): Promise<KycResult> {
  // Live: PUT /api/kyc/investment-goals  { goals } → step "kyc-profile"
  if (IS_DEMO_MODE) {
    await wait(DEMO_DELAY_MS);
    demo.advanceSessionStep("kyc-profile");
    return { ok: true };
  }
  return refreshedIfOk(asKycResult(await putToApi("/api/kyc/investment-goals", { goals })));
}

/** Saves the user's nationality and the ID document they'll verify with. */
export async function saveResidency(
  nationality: CountryCode,
  identityDocument: IdentityDocumentId,
): Promise<KycResult> {
  // Live: PUT /api/kyc/residency  { nationality, identityDocument }: starts (or changes) the ID check
  if (IS_DEMO_MODE) {
    await wait(DEMO_DELAY_MS);
    return { ok: true };
  }
  return asKycResult(await putToApi("/api/kyc/residency", { nationality, identityDocument }));
}

/** How long the (pretend) scan of one ID side takes in demo mode. */
const DEMO_SCAN_MS = 6000;

/**
 * Uploads one side of the ID and has it checked (readable, not expired,
 * matches the chosen document type).
 */
export async function verifyIdDocumentSide(
  document: IdentityDocumentId,
  side: DocumentSide["id"],
  photo: File,
): Promise<KycResult> {
  // Live: POST /api/kyc/id-document (multipart: document, side, photo). The server checks
  //   it is really an image and stores it privately; a person on staff (later the KYC
  //   provider) checks the card itself.
  if (IS_DEMO_MODE) {
    void document;
    void side;
    void photo;
    await wait(DEMO_SCAN_MS);
    return { ok: true };
  }
  const form = new FormData();
  form.set("document", document);
  form.set("side", side);
  form.set("photo", await shrinkPhoto(photo), "id.jpg");
  return asKycResult(await sendFormToApi("/api/kyc/id-document", "POST", form));
}

/** How long the (pretend) face match takes in demo mode. */
const DEMO_FACE_MATCH_MS = 6000;

/**
 * How the selfie was taken:
 *   "camera" = live in the app (preferred)
 *   "upload" = chosen from the device, offered ONLY when the camera doesn't work
 *
 * Product decision: uploads are allowed as a fallback because the backend
 * verifies the face against the ID document. The server should treat
 * uploads with extra care (stricter match threshold, liveness on the
 * image, or manual review), which is why the source is sent along.
 */
export type SelfieSource = "camera" | "upload";

/**
 * Compares the selfie with the photo on the ID document (face match +
 * liveness check, i.e. a real person, not a photo of a photo).
 */
export async function verifySelfieMatch(
  selfie: Blob,
  idPhoto: Blob,
  source: SelfieSource,
): Promise<KycResult> {
  // Live: POST /api/kyc/selfie (multipart: source, photo). The server compares it with
  //   the ID photo IT stored (idPhoto is never sent: the phone isn't trusted for that).
  //   Today a person on staff checks the match; later the KYC provider (decision 17,
  //   e.g. Smile ID against the NIA Ghana Card record), stricter when source = "upload".
  if (!IS_DEMO_MODE) {
    void idPhoto;
    const form = new FormData();
    form.set("source", source);
    form.set("photo", await shrinkPhoto(selfie), "selfie.jpg");
    return refreshedIfOk(asKycResult(await sendFormToApi("/api/kyc/selfie", "POST", form)));
  }
  await wait(DEMO_FACE_MATCH_MS);
  // ID and selfie sent: next time, carry on from the PIN.
  demo.updateSessionAccount({ idCheckSentAt: new Date().toISOString() });
  demo.advanceSessionStep("create-pin");
  notifySessionAccount({
    kind: "account",
    title: "ID check complete",
    body: "Your selfie matched your ID. Thank you for verifying.",
  });
  return { ok: true };
}

/**
 * Where "Fill Your Profile" leads, once it is saved: the ID check, or (for
 * someone who sent their ID before the order changed, decision 19) the
 * "You're all set" screen and then the PIN. Follows the account's step.
 */
export function screenAfterProfile(): string {
  const step = IS_DEMO_MODE
    ? (() => {
        const email = demo.getSessionEmail();
        return email ? demo.findAccount(email)?.step : undefined;
      })()
    : (() => {
        const state = readLiveAccount();
        return state.status === "signed-in" ? state.account.step : undefined;
      })();
  return step && isStepAfter(step, "kyc-verify-identity") ? ROUTES.kycAllSet : ROUTES.kycVerifyIdentity;
}

/** Saves the user's profile details (and optional profile photo). */
export async function saveProfile(
  profile: ProfileValues,
  photo: Blob | null,
): Promise<KycResult> {
  // Live: PUT /api/profile (multipart: profile fields + optional photo) → step
  //   "kyc-verify-identity" (or "create-pin" if the ID was sent before, decision 19).
  //   Phone stored as 9 digits (without +233); the reviewer compares the legal name
  //   and date of birth with the ID. One number, one account: a UNIQUE index on the
  //   phone, and 409 { field: "phone" } when another account has it.
  if (IS_DEMO_MODE) {
    await wait(DEMO_DELAY_MS);
    const email = demo.getSessionEmail();
    if (email && demo.isPhoneTakenByAnother(profile.phone, email)) {
      return { ok: false, field: "phone", message: PHONE_TAKEN_MESSAGE };
    }
    // Keep a small thumbnail of the photo for the dashboard avatar.
    const avatarDataUrl = photo ? await makeSquareThumbnail(photo) : null;
    demo.updateSessionAccount({
      fullName: profile.fullName,
      gender: profile.gender,
      phone: profile.phone,
      ...(avatarDataUrl ? { avatarDataUrl } : {}),
    });
    demo.advanceSessionStep(stepAfterProfile(Boolean(email && demo.findAccount(email)?.idCheckSentAt)));
    return { ok: true };
  }
  const form = new FormData();
  form.set("fullName", profile.fullName);
  form.set("dateOfBirth", profile.dateOfBirth);
  form.set("gender", profile.gender);
  form.set("phone", profile.phone);
  form.set("digitalAddress", profile.digitalAddress);
  const picture = photo ? await squarePicture(photo) : null;
  if (picture) form.set("photo", picture, "picture.jpg");
  return refreshedIfOk(asKycResult(await sendFormToApi("/api/profile", "PUT", form)));
}
