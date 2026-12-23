import { DEMO_DELAY_MS, IS_DEMO_MODE, wait } from "@/config/demoMode";
import { ROUTES } from "@/config/routes";
import * as demo from "@/demo/demoAccounts";
import { notify } from "@/demo/demoNotifications";
import { postToApi } from "@/lib/apiClient";
import type { ResetMethod } from "./passwordResetValidation";

/**
 * Password-reset service: the single place the forgot-password screens
 * talk to the server. Screens never `fetch` directly, so connecting the
 * real backend only means changing this file.
 *
 * In DEMO MODE (see config/demoMode.ts) every step succeeds, any 4-digit
 * code is accepted, and the new password is saved on the demo account (found
 * by its email, or by the phone number from its profile) so the user can log
 * in with it.
 *
 * With demo mode off, each step calls /api/auth/password-reset/… (built in
 * src/server/modules/identity). Email codes come from Supabase Auth; SMS
 * waits for an SMS provider. How the server keeps these promises:
 *   - requestResetCode must respond the same way whether or not an account
 *     exists for that email/phone, so attackers can't discover who has an account.
 *   - Codes must expire (e.g. after 10 minutes) and allow only a few attempts.
 *   - The server issues a one-time `resetToken` after a correct code; the
 *     new password is only accepted together with that token.
 */

/** Demo mode only: marks the pretend reset token (see verifyResetCode). */
const DEMO_TOKEN_PREFIX = "demo-reset:";

export type ServiceResult<Data = undefined> =
  | { ok: true; data: Data }
  | { ok: false; message: string };

/** Step 1 (and "Resend code"): send a reset code by SMS or email. */
export async function requestResetCode(
  method: ResetMethod,
  contact: string,
): Promise<ServiceResult> {
  // Live: POST /api/auth/password-reset/request  { method, contact }
  if (IS_DEMO_MODE) {
    await wait(DEMO_DELAY_MS);
    return { ok: true, data: undefined };
  }
  const answer = await postToApi("/api/auth/password-reset/request", { method, contact });
  return answer.ok ? { ok: true, data: undefined } : answer;
}

/** Step 2: check the code; on success the server returns a one-time reset token. */
export async function verifyResetCode(
  contact: string,
  code: string,
): Promise<ServiceResult<{ resetToken: string }>> {
  // Live: POST /api/auth/password-reset/verify  { contact, code }. The real pass is
  //   an httpOnly cookie page scripts can't read; `resetToken` is only its matching label.
  if (IS_DEMO_MODE) {
    void code;
    await wait(DEMO_DELAY_MS);
    // Demo "token" just carries the contact, so step 3 knows which account to update.
    return { ok: true, data: { resetToken: `${DEMO_TOKEN_PREFIX}${contact}` } };
  }
  const answer = await postToApi<{ resetToken: string }>("/api/auth/password-reset/verify", { contact, code });
  return answer.ok ? { ok: true, data: { resetToken: answer.resetToken } } : answer;
}

/** Step 3: save the new password, authorised by the reset token from step 2. */
export async function saveNewPassword(
  resetToken: string,
  newPassword: string,
): Promise<ServiceResult> {
  // Live: POST /api/auth/password-reset/complete  { resetToken, newPassword }.
  //   The server then logs the account out on every device.
  if (IS_DEMO_MODE) {
    await wait(DEMO_DELAY_MS);
    const contact = resetToken.replace(DEMO_TOKEN_PREFIX, "");
    const account = demo.findAccount(contact) ?? demo.findAccountByPhone(contact);
    if (account) {
      await demo.changePassword(account.email, newPassword);
      notify(account.email, {
        kind: "security",
        title: "Password changed",
        body: "Your password was changed. If you didn't do this, contact us straight away.",
        href: ROUTES.support,
      });
    }
    return { ok: true, data: undefined };
  }
  const answer = await postToApi("/api/auth/password-reset/complete", { resetToken, newPassword });
  return answer.ok ? { ok: true, data: undefined } : answer;
}
