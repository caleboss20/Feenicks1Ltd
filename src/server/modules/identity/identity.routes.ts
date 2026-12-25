import "server-only";

import { answerSuccess, HTTP_STATUS } from "@/server/platform/http/apiAnswer";
import { secureRoute } from "@/server/platform/http/secureRouteLive";
import type { RateLimitRule } from "@/server/platform/http/secureRoute";
import * as schema from "./identity.schema";
import * as service from "./identity.service";

/**
 * Identity routes: the doors from the internet for sign-up, log-in, two-step,
 * password reset, the PIN and finishing setup. Each one is a secureRoute
 * (same site, checked input, login, two-step by default, rate limit, safe
 * errors), then one call to identity.service.ts. The files in src/app/api/... only point here.
 *
 * Answers have the shapes the screens' …Service.ts files already use.
 *
 * Must never: contain business rules. Those are in identity.service.ts and
 * identity.rules.ts.
 */

const MINUTE = 60;
const HOUR = 60 * MINUTE;

/**
 * Per IP address (secureRoute) or per user. Per email address limits are in
 * the service (CONTACT_LIMITS), so a guesser can't get round them by changing
 * networks.
 */
const LIMITS = {
  signUp: { max: 10, perSeconds: HOUR, by: "ip" },
  sendCode: { max: 10, perSeconds: HOUR, by: "ip" },
  checkCode: { max: 20, perSeconds: 15 * MINUTE, by: "ip" },
  logIn: { max: 20, perSeconds: 15 * MINUTE, by: "ip" },
  twoStepCode: { max: 5, perSeconds: 15 * MINUTE, by: "user" },
  logOut: { max: 30, perSeconds: MINUTE, by: "ip" },
  resetComplete: { max: 10, perSeconds: 15 * MINUTE, by: "ip" },
  pin: { max: 5, perSeconds: 15 * MINUTE, by: "user" },
  authenticatorStart: { max: 5, perSeconds: HOUR, by: "user" },
  setupComplete: { max: 10, perSeconds: MINUTE, by: "user" },
  lock: { max: 30, perSeconds: MINUTE, by: "user" },
  forgetDevices: { max: 5, perSeconds: 15 * MINUTE, by: "user" },
  pinResetRequest: { max: 3, perSeconds: HOUR, by: "user" },
  pinResetCheck: { max: 5, perSeconds: 15 * MINUTE, by: "user" },
  staffLogIn: { max: 20, perSeconds: 15 * MINUTE, by: "ip" },
  staffTwoStepStatus: { max: 30, perSeconds: MINUTE, by: "user" },
} as const satisfies Record<string, RateLimitRule>;

/** The facts the service needs about this request. */
function factsOf(request: Request, requestId: string): service.RequestFacts {
  return { requestId, isHttps: new URL(request.url).protocol === "https:" };
}

/** POST /api/auth/sign-up */
export const signUpRoute = secureRoute({
  name: "auth.sign-up",
  auth: "none",
  input: schema.signUpInput,
  rateLimit: LIMITS.signUp,
  handle: async ({ input, request, requestId }) => {
    await service.signUp(input, factsOf(request, requestId));
    return answerSuccess({}, HTTP_STATUS.created);
  },
});

/** POST /api/auth/verify-email/send */
export const sendEmailCodeRoute = secureRoute({
  name: "auth.verify-email-send",
  auth: "none",
  input: schema.emailOnlyInput,
  rateLimit: LIMITS.sendCode,
  handle: async ({ input, request, requestId }) => {
    await service.resendEmailCode(input.email, factsOf(request, requestId));
    return answerSuccess({});
  },
});

/** POST /api/auth/verify-email */
export const verifyEmailRoute = secureRoute({
  name: "auth.verify-email",
  auth: "none",
  input: schema.verifyEmailInput,
  rateLimit: LIMITS.checkCode,
  handle: async ({ input, request, requestId }) => {
    await service.verifyEmailCode(input, factsOf(request, requestId));
    return answerSuccess({});
  },
});

/** POST /api/auth/login */
export const logInRoute = secureRoute({
  name: "auth.log-in",
  auth: "none",
  input: schema.logInInput,
  rateLimit: LIMITS.logIn,
  handle: async ({ input, request, requestId }) => answerSuccess(await service.logIn(input, factsOf(request, requestId))),
});

/** POST /api/auth/login/verify: the authenticator code after the password. Needs the AAL1 session from log-in. */
export const verifyLogInCodeRoute = secureRoute({
  name: "auth.log-in-verify",
  auth: "required",
  // The one route that may skip the two-step check: it IS the two-step check.
  twoStep: "not-checked",
  input: schema.twoStepCodeInput,
  rateLimit: LIMITS.twoStepCode,
  handle: async ({ input, user, request, requestId }) => {
    const nextStep = await service.verifyLogInCode(
      user!.id,
      input.code,
      input.rememberDevice ?? false,
      factsOf(request, requestId),
    );
    return answerSuccess({ nextStep });
  },
});

/** POST /api/auth/logout */
export const logOutRoute = secureRoute({
  name: "auth.log-out",
  auth: "none", // an expired session must still be able to clear its cookies
  rateLimit: LIMITS.logOut,
  handle: async ({ request, requestId }) => {
    await service.logOut(factsOf(request, requestId));
    return answerSuccess({});
  },
});

/** POST /api/auth/password-reset/request */
export const requestPasswordResetRoute = secureRoute({
  name: "auth.password-reset-request",
  auth: "none",
  input: schema.resetRequestInput,
  rateLimit: LIMITS.sendCode,
  handle: async ({ input, request, requestId }) => {
    await service.requestPasswordReset(input, factsOf(request, requestId));
    return answerSuccess({});
  },
});

/** POST /api/auth/password-reset/verify */
export const verifyPasswordResetRoute = secureRoute({
  name: "auth.password-reset-verify",
  auth: "none",
  input: schema.resetVerifyInput,
  rateLimit: LIMITS.checkCode,
  handle: async ({ input, request, requestId }) => {
    const resetToken = await service.verifyPasswordResetCode(input, factsOf(request, requestId));
    return answerSuccess({ resetToken });
  },
});

/** POST /api/auth/password-reset/complete */
export const completePasswordResetRoute = secureRoute({
  name: "auth.password-reset-complete",
  auth: "none",
  input: schema.resetCompleteInput,
  rateLimit: LIMITS.resetComplete,
  handle: async ({ input, request, requestId }) => {
    await service.completePasswordReset(input, factsOf(request, requestId));
    return answerSuccess({});
  },
});

/** POST /api/security/pin: create the first PIN. */
export const createPinRoute = secureRoute({
  name: "security.pin-create",
  auth: "required",
  input: schema.pinInput,
  rateLimit: LIMITS.pin,
  handle: async ({ input, user, request, requestId }) => {
    await service.createPin(user!.id, input.pin, factsOf(request, requestId));
    return answerSuccess({}, HTTP_STATUS.created);
  },
});

/** POST /api/security/pin/verify */
export const verifyPinRoute = secureRoute({
  name: "security.pin-verify",
  auth: "required",
  input: schema.pinInput,
  rateLimit: LIMITS.pin,
  handle: async ({ input, user, request, requestId }) => {
    await service.verifyPin(user!.id, input.pin, factsOf(request, requestId));
    return answerSuccess({});
  },
});

/** POST /api/security/two-factor/authenticator/start: adding a way in needs the PIN in the last 5 minutes. */
export const startAuthenticatorRoute = secureRoute({
  name: "security.authenticator-start",
  auth: "required",
  recentPin: true,
  rateLimit: LIMITS.authenticatorStart,
  handle: async ({ user, request, requestId }) =>
    answerSuccess(await service.startAuthenticatorSetup(user!.id, factsOf(request, requestId))),
});

/** POST /api/security/two-factor/authenticator/confirm */
export const confirmAuthenticatorRoute = secureRoute({
  name: "security.authenticator-confirm",
  auth: "required",
  recentPin: true,
  input: schema.authenticatorCodeInput,
  rateLimit: LIMITS.twoStepCode,
  handle: async ({ input, user, request, requestId }) => {
    await service.confirmAuthenticatorSetup(user!.id, input.code, factsOf(request, requestId));
    return answerSuccess({});
  },
});

/** POST /api/account/setup-complete: two-step set up or skipped. */
export const completeSetupRoute = secureRoute({
  name: "account.setup-complete",
  auth: "required",
  rateLimit: LIMITS.setupComplete,
  handle: async ({ user, request, requestId }) => {
    await service.completeAccountSetup(user!.id, factsOf(request, requestId));
    return answerSuccess({});
  },
});

/** POST /api/security/lock: auto-lock; the PIN is needed again. */
export const lockRoute = secureRoute({
  name: "security.lock",
  auth: "required",
  rateLimit: LIMITS.lock,
  handle: async ({ user, request, requestId }) => {
    await service.lockApp(user!.id, factsOf(request, requestId));
    return answerSuccess({});
  },
});

/** POST /api/security/devices/forget: sign out other devices and forget remembered ones. */
export const forgetDevicesRoute = secureRoute({
  name: "security.devices-forget",
  auth: "required",
  rateLimit: LIMITS.forgetDevices,
  handle: async ({ user, request, requestId }) => {
    await service.forgetOtherDevices(user!.id, factsOf(request, requestId));
    return answerSuccess({});
  },
});

/** POST /api/security/pin/reset/request: emails a code to the account's own address. */
export const requestPinResetRoute = secureRoute({
  name: "security.pin-reset-request",
  auth: "required",
  rateLimit: LIMITS.pinResetRequest,
  handle: async ({ user, request, requestId }) => {
    await service.requestPinResetCode(user!, factsOf(request, requestId));
    return answerSuccess({});
  },
});

/** POST /api/security/pin/reset/verify: right code → a one-time pass for 10 minutes. */
export const verifyPinResetRoute = secureRoute({
  name: "security.pin-reset-verify",
  auth: "required",
  input: schema.pinResetCodeInput,
  rateLimit: LIMITS.pinResetCheck,
  handle: async ({ input, user, request, requestId }) => {
    const resetToken = await service.verifyPinResetCode(user!, input.code, factsOf(request, requestId));
    return answerSuccess({ resetToken });
  },
});

/** POST /api/security/pin/reset: the pass and the new PIN. Unlocks and puts the tries back to 0. */
export const resetPinRoute = secureRoute({
  name: "security.pin-reset",
  auth: "required",
  input: schema.pinResetInput,
  rateLimit: LIMITS.pinResetCheck,
  handle: async ({ input, user, request, requestId }) => {
    await service.resetPinWithPass(user!.id, input.resetToken, input.pin, factsOf(request, requestId));
    return answerSuccess({});
  },
});

/* ── Staff log-in (/ops/login) ────────────────────────────────────────── */

/** POST /api/ops/auth/login { email, password }: staff accounts only (others get "incorrect email or password"). */
export const staffLogInRoute = secureRoute({
  name: "ops.log-in",
  auth: "none",
  input: schema.staffLogInInput,
  rateLimit: LIMITS.staffLogIn,
  handle: async ({ input, request, requestId }) => answerSuccess(await service.staffLogIn(input, factsOf(request, requestId))),
});

/** GET /api/ops/auth/two-step: does this staff account have an authenticator yet? (after the password) */
export const staffTwoStepStatusRoute = secureRoute({
  name: "ops.two-step-status",
  auth: "required",
  audience: "staff",
  // A staff log-in step: the session is still before its code.
  twoStep: "not-checked",
  rateLimit: LIMITS.staffTwoStepStatus,
  handle: async () => answerSuccess(await service.staffTwoStepStatus()),
});

/** POST /api/ops/auth/two-step/setup: first log-in, start adding the authenticator (only while there is none). */
export const staffTwoStepSetupRoute = secureRoute({
  name: "ops.two-step-setup",
  auth: "required",
  audience: "staff",
  twoStep: "not-checked",
  rateLimit: LIMITS.authenticatorStart,
  handle: async ({ user, request, requestId }) =>
    answerSuccess(await service.startStaffTwoStepSetup(user!.id, factsOf(request, requestId))),
});

/** POST /api/ops/auth/two-step/confirm { code }: first log-in, the code from the new authenticator. */
export const staffTwoStepConfirmRoute = secureRoute({
  name: "ops.two-step-confirm",
  auth: "required",
  audience: "staff",
  twoStep: "not-checked",
  input: schema.authenticatorCodeInput,
  rateLimit: LIMITS.twoStepCode,
  handle: async ({ input, user, request, requestId }) => {
    await service.confirmStaffTwoStepSetup(user!.id, input.code, factsOf(request, requestId));
    return answerSuccess({});
  },
});

/** POST /api/ops/auth/two-step/verify { code }: every later log-in. */
export const staffTwoStepVerifyRoute = secureRoute({
  name: "ops.two-step-verify",
  auth: "required",
  audience: "staff",
  twoStep: "not-checked",
  input: schema.authenticatorCodeInput,
  rateLimit: LIMITS.twoStepCode,
  handle: async ({ input, user, request, requestId }) => {
    await service.verifyStaffTwoStep(user!.id, input.code, factsOf(request, requestId));
    return answerSuccess({});
  },
});
