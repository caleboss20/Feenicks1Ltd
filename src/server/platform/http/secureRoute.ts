import "server-only";

import type { z } from "zod";
import { detectImageType, type ImageType } from "@/server/platform/security/imageCheck";
import {
  answerFailure,
  COMMON_MESSAGES,
  ExpectedProblem,
  HTTP_STATUS,
  newReference,
} from "./apiAnswer";

/**
 * secureRoute: the one wrapper every API route is built with, so no route
 * can forget a check (docs/2-backend-architecture.md, section 2.5).
 *
 * In simple words: a route only writes "what to do". secureRoute does the
 * checking around it, in the same order every time:
 *
 *   1. Same site?     changes (POST, PUT, PATCH, DELETE) must come from our own
 *                     site, which blocks other websites forging requests (CSRF).
 *                     Exception: `caller: "provider"` (a provider's webhook, e.g.
 *                     Smile ID's server), which proves itself with a signature instead
 *   2. Input          the body must be JSON, small, and match the route's zod schema
 *   3. Who is it?     the logged-in user, from the secure session cookie
 *   4. Two-step?      ON BY DEFAULT for every logged-in route: a user who turned on
 *                     two-step login must have entered their code in this session
 *                     (Supabase "AAL2"). Only the route that checks that code opts out.
 *   4b. Whose account? customer routes refuse staff accounts and staff routes
 *                     refuse customer accounts (option `audience`, "customers" by default)
 *   5. Staff only?    (option `staff`) a staff account holding one of the listed roles,
 *                     with two-step turned on AND passed in this login (a remembered
 *                     device doesn't count for staff), and active in the last 15 minutes
 *   6. Recent PIN?    (option `recentPin`) the PIN was entered in the last 5 minutes
 *   7. Rate limit     at most N tries in a time window, per user or per IP address
 *   8. Photo          (option `photo`) only now, after all the checks above, is a
 *                     photo upload read: at most `maxBytes`, and really a JPEG, PNG
 *                     or WebP (by its first bytes, never its name). A big JSON body
 *                     (option `maxBodyBytes` above 16 KB) is also read only now
 *   9. Do the work    the route's own `handle` function
 *  10. Errors         expected problems → their plain message; anything else →
 *                     "Something went wrong" (reference K7Q2M9XD in the answer, not on
 *                     screen), details only in our logs
 *
 * Secure by default: a new route that forgets to ask still gets the two-step
 * check, because the safe choice is the one you get without writing anything.
 * Every money route adds `recentPin: true`. Skipping a screen on the phone
 * never skips a check (OWASP A01, A07).
 *
 * The outside connections (session, rate-limit counter, error log) are passed
 * in as `SecureRouteDependencies`, so tests can use fakes. Real routes use
 * `secureRoute` from secureRouteLive.ts.
 */

/** Largest request body we accept. Our requests are small forms; anything bigger is refused (OWASP A06). */
export const MAX_BODY_BYTES = 16 * 1024;

/**
 * How long a correct PIN counts as "recent": 5 minutes (docs/2-backend-architecture.md, 2.3).
 * After that, a money action asks for the PIN again.
 */
export const RECENT_PIN_SECONDS = 5 * 60;

/**
 * Largest photo a route may accept (option `photo`): 3 MB. The app shrinks
 * photos before sending them (about 0.3–1 MB), and Vercel refuses request
 * bodies over 4.5 MB anyway.
 */
export const MAX_PHOTO_BYTES = 3 * 1024 * 1024;

/**
 * Largest JSON body any route may accept (option `maxBodyBytes`): 4 MB, under
 * Vercel's 4.5 MB limit. Only for routes that carry pictures as text (base64),
 * e.g. the Smile ID selfie with its liveness frames.
 */
export const MAX_LARGE_BODY_BYTES = 4 * 1024 * 1024;

/** Staff roles (docs/2-backend-architecture.md, 2.6), as stored in the staff_roles table. */
export type StaffRole = "support" | "kyc_reviewer" | "finance_maker" | "finance_checker" | "admin";

/**
 * The one staff rule, shared by staff API routes and staff pages
 * (staffPage.ts): the person holds one of the allowed roles AND has two-step
 * turned on AND passed in this login. "If enrolled" isn't enough for staff.
 */
export function staffMayEnter({
  kind,
  roles,
  level,
  allowed,
}: {
  kind: AccountKind | null;
  roles: readonly StaffRole[];
  level: { current: AssuranceLevel; next: AssuranceLevel };
  allowed: readonly StaffRole[];
}): boolean {
  const hasRole = roles.some((role) => allowed.includes(role));
  return kind === "staff" && hasRole && level.current === "aal2" && level.next === "aal2";
}

/** Customer (signs up in the app) or staff (made by an admin): profiles.account_kind, migration 8. */
export type AccountKind = "customer" | "staff";

/** A staff session ends after this long without activity (checked on the server, migration 8). */
export const STAFF_IDLE_SECONDS = 15 * 60;

/** A checked photo upload. */
export type UploadedPhoto = {
  bytes: Uint8Array;
  /** The type found in the file's first bytes, never the one the browser claimed. */
  type: ImageType;
};

/** Methods that change something, so they need the same-site check and may carry a body. */
const CHANGING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export type AuthenticatedUser = {
  id: string;
  email: string | null;
};

/** Supabase's session levels: aal1 = password only, aal2 = password and a second factor. */
export type AssuranceLevel = "aal1" | "aal2" | null;

export type RateLimitRule = {
  /** How many tries are allowed in the window. */
  max: number;
  /** The window, in seconds. */
  perSeconds: number;
  /** Count per logged-in user, per IP address, or both (each counted separately). */
  by: "user" | "ip" | "user-and-ip";
};

export type RouteContext<Input> = {
  request: Request;
  /** The checked input (from the JSON body, or the text fields of a photo upload), or undefined. */
  input: Input;
  /** The checked photo, on routes with the `photo` option (null if it was optional and not sent). */
  photo: UploadedPhoto | null;
  /** The logged-in user, or null on routes that don't require login. */
  user: AuthenticatedUser | null;
  /** This request's reference, also used in logs and the audit log. */
  requestId: string;
  /** What Next.js passes as the second argument (e.g. `params` of /api/withdrawals/[id]). */
  routeContext: unknown;
};

export type SecureRouteOptions<Input> = {
  /** A short name used in logs and rate-limit keys, e.g. "withdrawals.request". */
  name: string;
  /** "required": only logged-in users. "none": anyone (keep these few and harmless). */
  auth: "required" | "none";
  /**
   * Who calls it. "browser" (the default): our own site, so changes must pass
   * the same-site check. "provider": another company's server calling our
   * webhook (e.g. Smile ID). It skips the same-site check, so the route MUST
   * check the provider's signature itself before doing anything. Needs auth "none".
   */
  caller?: "browser" | "provider";
  /**
   * Largest JSON body, in bytes. Default 16 KB (MAX_BODY_BYTES). Above that
   * (up to MAX_LARGE_BODY_BYTES) the body is read only after login, two-step,
   * staff and rate-limit checks, so nobody can make us read megabytes for free.
   */
  maxBodyBytes?: number;
  /**
   * Two-step check, on by default when auth is "required": if the user has
   * turned on two-step login (an authenticator app), this session must have
   * passed it (AAL2). "not-checked" is ONLY for the route where the two-step
   * code itself is entered (POST /api/auth/login/verify, and the staff log-in
   * steps under /api/ops/auth, which are for staff accounts only); a code
   * review must refuse it anywhere else.
   */
  twoStep?: "aal2-if-enrolled" | "not-checked";
  /** true: the PIN must have been entered in the last 5 minutes (RECENT_PIN_SECONDS). Needs auth "required". */
  recentPin?: boolean;
  /**
   * Staff-only route: the user must hold one of these roles AND have passed
   * two-step (staff must turn it on). Needs auth "required".
   */
  staff?: StaffRole[];
  /**
   * Whose accounts may call it (when auth is "required"). "customers" (the
   * default): staff accounts are refused, so staff never use customer
   * features. "staff": customer accounts are refused (the staff log-in steps
   * and every route with `staff`).
   */
  audience?: "customers" | "staff";
  /**
   * The request is a photo upload (multipart/form-data) with the photo in the
   * form field "photo" and any other fields checked by `input`. Needs auth
   * "required". `required: false` lets the photo be left out.
   */
  photo?: { maxBytes: number; required: boolean };
  /** The zod schema for the JSON body (or a photo upload's text fields). Leave out for routes without a body. */
  input?: z.ZodType<Input>;
  rateLimit?: RateLimitRule;
  handle: (context: RouteContext<Input>) => Promise<Response>;
};

export type SecureRouteDependencies = {
  /** The logged-in user from the session cookie, or null. Throws ExpectedProblem(503) if the backend isn't set up. */
  currentUser: () => Promise<AuthenticatedUser | null>;
  /**
   * The session's assurance level from Supabase: `current` is what this
   * session has proved, `next` is what the user could reach. A user with two-step
   * on who only typed the password has current "aal1", next "aal2".
   */
  assuranceLevel: (
    userId: string,
    options?: { rememberedDeviceCounts: boolean },
  ) => Promise<{ current: AssuranceLevel; next: AssuranceLevel }>;
  /** Customer or staff (null if it can't be read: refused). */
  accountKind: (userId: string) => Promise<AccountKind | null>;
  /**
   * Staff only: true if the staff member was active in the last
   * STAFF_IDLE_SECONDS, and resets the clock; false = their staff session has ended.
   */
  staffStillActive: (userId: string) => Promise<boolean>;
  /** When this user last entered the right PIN, or null if never (or after a reset). */
  pinVerifiedAt: (userId: string) => Promise<Date | null>;
  /** The staff roles this user holds (none for customers). */
  staffRoles: (userId: string) => Promise<StaffRole[]>;
  /** The time now, in ms. Tests pass a fixed clock. */
  now?: () => number;
  /** Counts one try; returns false if the limit is reached. */
  takeRateLimitToken: (key: string, rule: RateLimitRule) => Promise<boolean>;
  /** Records an unexpected error for developers. Never shown to users. */
  logUnexpectedError: (details: { reference: string; route: string; error: unknown }) => void;
};

export type RouteHandler = (request: Request, routeContext?: unknown) => Promise<Response>;

export function createSecureRoute(dependencies: SecureRouteDependencies) {
  return function secureRoute<Input = undefined>(options: SecureRouteOptions<Input>): RouteHandler {
    // A mistake in how the route is written, caught as soon as the file loads.
    if ((options.twoStep === "aal2-if-enrolled" || options.recentPin || options.staff || options.photo) && options.auth !== "required") {
      throw new Error(`secureRoute ${options.name}: twoStep, recentPin, staff and photo need auth "required".`);
    }
    if (options.staff && (options.staff.length === 0 || options.twoStep === "not-checked")) {
      throw new Error(`secureRoute ${options.name}: a staff route needs at least one role and two-step.`);
    }
    if (options.staff && options.audience === "customers") {
      throw new Error(`secureRoute ${options.name}: a staff route is for staff accounts (audience "staff").`);
    }
    if (options.audience && options.auth !== "required") {
      throw new Error(`secureRoute ${options.name}: audience needs auth "required".`);
    }
    const audience = options.staff ? "staff" : (options.audience ?? "customers");
    if (options.photo && options.photo.maxBytes > MAX_PHOTO_BYTES) {
      throw new Error(`secureRoute ${options.name}: photo.maxBytes is above MAX_PHOTO_BYTES.`);
    }
    if (options.caller === "provider" && options.auth !== "none") {
      throw new Error(`secureRoute ${options.name}: a provider webhook has no logged-in user (auth "none").`);
    }
    const bodyLimit = options.maxBodyBytes ?? MAX_BODY_BYTES;
    if (bodyLimit > MAX_LARGE_BODY_BYTES || (options.maxBodyBytes !== undefined && (!options.input || options.photo))) {
      throw new Error(`secureRoute ${options.name}: maxBodyBytes needs a JSON input and can't be above MAX_LARGE_BODY_BYTES.`);
    }
    // A big body is read last, after the checks; a provider's body is small and read first.
    const readsBodyLate = bodyLimit > MAX_BODY_BYTES && options.caller !== "provider";
    const checksTwoStep = options.auth === "required" && options.twoStep !== "not-checked";
    return async (request, routeContext) => {
      const requestId = newReference();
      try {
        const isChange = CHANGING_METHODS.has(request.method.toUpperCase());
        if (isChange && options.caller !== "provider") assertSameOrigin(request);

        // A photo upload's fields (and any big body) are read later, after the login and
        // rate-limit checks, so nobody can make us read megabytes without being logged in.
        let input =
          options.input && !options.photo && !readsBodyLate
            ? await readInput(request, options.input, bodyLimit)
            : (undefined as Input);

        // Look up the session only when it's needed: public routes (like /api/health)
        // must keep working even before the backend is set up.
        const needsUser = options.auth === "required" || (options.rateLimit !== undefined && options.rateLimit.by !== "ip");
        const user = needsUser ? await dependencies.currentUser() : null;
        if (options.auth === "required" && !user) {
          throw new ExpectedProblem(HTTP_STATUS.unauthorized, COMMON_MESSAGES.notLoggedIn);
        }

        // Customer and staff accounts never use each other's routes. Unknown → refused.
        let kind: AccountKind | null = null;
        if (user && options.auth === "required") {
          kind = await dependencies.accountKind(user.id);
          const wanted: AccountKind = audience === "staff" ? "staff" : "customer";
          if (kind !== wanted) throw new ExpectedProblem(HTTP_STATUS.forbidden, COMMON_MESSAGES.staffOnly);
        }

        if (checksTwoStep) {
          // A remembered device skips the code for customers, never for staff.
          const level = await dependencies.assuranceLevel(user!.id, { rememberedDeviceCounts: kind !== "staff" });
          // Two-step turned on but not done in this session → no. Unknown level → no (fail closed).
          if (level.current === null || (level.next === "aal2" && level.current !== "aal2")) {
            throw new ExpectedProblem(HTTP_STATUS.unauthorized, COMMON_MESSAGES.twoStepNeeded);
          }
        }

        if (options.staff) {
          const level = await dependencies.assuranceLevel(user!.id, { rememberedDeviceCounts: false });
          const roles = await dependencies.staffRoles(user!.id);
          if (!staffMayEnter({ kind, roles, level, allowed: options.staff })) {
            throw new ExpectedProblem(HTTP_STATUS.forbidden, COMMON_MESSAGES.staffOnly);
          }
          // 15 minutes without activity → logged out of staff work (checked last, so a
          // refused request never keeps a session alive).
          if (!(await dependencies.staffStillActive(user!.id))) {
            throw new ExpectedProblem(HTTP_STATUS.unauthorized, COMMON_MESSAGES.staffSessionEnded);
          }
        }

        if (options.recentPin && user) {
          const enteredAt = await dependencies.pinVerifiedAt(user.id);
          const now = dependencies.now?.() ?? Date.now();
          if (!enteredAt || now - enteredAt.getTime() > RECENT_PIN_SECONDS * 1000) {
            throw new ExpectedProblem(HTTP_STATUS.forbidden, COMMON_MESSAGES.pinNeeded);
          }
        }

        if (options.rateLimit) {
          for (const key of rateLimitKeys(options.name, options.rateLimit, user, request)) {
            if (!(await dependencies.takeRateLimitToken(key, options.rateLimit))) {
              throw new ExpectedProblem(HTTP_STATUS.tooManyRequests, COMMON_MESSAGES.tooManyTries);
            }
          }
        }

        if (readsBodyLate && options.input) input = await readInput(request, options.input, bodyLimit);

        let photo: UploadedPhoto | null = null;
        if (options.photo) {
          const upload = await readPhotoUpload(request, options.photo, options.input);
          input = upload.input as Input;
          photo = upload.photo;
        }

        return await options.handle({ request, input, photo, user, requestId, routeContext });
      } catch (error) {
        if (error instanceof ExpectedProblem) return answerFailure(error.status, error.userMessage, undefined, error.field);
        // Fail closed: an unknown error is never treated as success (OWASP A10).
        dependencies.logUnexpectedError({ reference: requestId, route: options.name, error });
        return answerFailure(HTTP_STATUS.internalError, COMMON_MESSAGES.somethingWentWrong, requestId);
      }
    };
  };
}

/**
 * CSRF protection: browsers always send an Origin header with fetch POSTs,
 * and another website can't fake it. It must match our own address.
 * (Provider webhooks don't come from a browser: `caller: "provider"` routes
 * skip this and check the provider's signature instead.)
 */
function assertSameOrigin(request: Request): void {
  const origin = request.headers.get("origin");
  if (!origin || origin !== new URL(request.url).origin) {
    throw new ExpectedProblem(HTTP_STATUS.forbidden, COMMON_MESSAGES.notFromOurApp);
  }
}

/** Reads the JSON body safely: right type, small enough, valid JSON, and matching the schema. */
async function readInput<Input>(request: Request, schema: z.ZodType<Input>, limit = MAX_BODY_BYTES): Promise<Input> {
  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().startsWith("application/json")) {
    throw new ExpectedProblem(HTTP_STATUS.unsupportedMediaType, COMMON_MESSAGES.badInput);
  }
  const declaredLength = Number(request.headers.get("content-length") ?? "0");
  if (declaredLength > limit) {
    throw new ExpectedProblem(HTTP_STATUS.payloadTooLarge, COMMON_MESSAGES.badInput);
  }
  // The declared length can lie, so read at most `limit` bytes ourselves.
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(await readAtMost(request, limit));
  } catch (error) {
    if (error instanceof ExpectedProblem) throw new ExpectedProblem(HTTP_STATUS.payloadTooLarge, COMMON_MESSAGES.badInput);
    throw new ExpectedProblem(HTTP_STATUS.badRequest, COMMON_MESSAGES.badInput);
  }

  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    throw new ExpectedProblem(HTTP_STATUS.badRequest, COMMON_MESSAGES.badInput);
  }

  const result = schema.safeParse(body);
  if (!result.success) throw new ExpectedProblem(HTTP_STATUS.badRequest, COMMON_MESSAGES.badInput);
  return result.data;
}

/**
 * Reads a photo upload (multipart/form-data) safely: right type, not too big
 * (declared AND real size), the photo really an image, the text fields
 * matching the schema. Exported for tests.
 */
export async function readPhotoUpload<Input>(
  request: Request,
  rule: { maxBytes: number; required: boolean },
  schema: z.ZodType<Input> | undefined,
): Promise<{ input: Input | undefined; photo: UploadedPhoto | null }> {
  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().startsWith("multipart/form-data")) {
    throw new ExpectedProblem(HTTP_STATUS.unsupportedMediaType, COMMON_MESSAGES.badInput);
  }
  // Room for the text fields and the form's own separators.
  const limit = rule.maxBytes + MAX_BODY_BYTES;
  const declaredLength = Number(request.headers.get("content-length") ?? "0");
  if (declaredLength > limit) throw new ExpectedProblem(HTTP_STATUS.payloadTooLarge, COMMON_MESSAGES.photoNotAccepted);

  // The declared length can lie, so read at most `limit` bytes ourselves.
  const raw = await readAtMost(request, limit);
  let form: FormData;
  try {
    form = await new Response(raw, { headers: { "content-type": contentType } }).formData();
  } catch {
    throw new ExpectedProblem(HTTP_STATUS.badRequest, COMMON_MESSAGES.badInput);
  }

  let photo: UploadedPhoto | null = null;
  const file = form.get("photo");
  if (file instanceof Blob && file.size > 0) {
    if (file.size > rule.maxBytes) throw new ExpectedProblem(HTTP_STATUS.payloadTooLarge, COMMON_MESSAGES.photoNotAccepted);
    const bytes = new Uint8Array(await file.arrayBuffer());
    const type = detectImageType(bytes);
    if (!type) throw new ExpectedProblem(HTTP_STATUS.unsupportedMediaType, COMMON_MESSAGES.photoNotAccepted);
    photo = { bytes, type };
  } else if (file !== null && !(file instanceof Blob)) {
    throw new ExpectedProblem(HTTP_STATUS.badRequest, COMMON_MESSAGES.badInput);
  }
  if (rule.required && !photo) throw new ExpectedProblem(HTTP_STATUS.badRequest, COMMON_MESSAGES.photoNotAccepted);

  if (!schema) return { input: undefined, photo };
  const fields: Record<string, string> = {};
  for (const [name, value] of form.entries()) {
    if (name === "photo") continue;
    if (typeof value !== "string") throw new ExpectedProblem(HTTP_STATUS.badRequest, COMMON_MESSAGES.badInput);
    fields[name] = value;
  }
  const result = schema.safeParse(fields);
  if (!result.success) throw new ExpectedProblem(HTTP_STATUS.badRequest, COMMON_MESSAGES.badInput);
  return { input: result.data, photo };
}

/** Reads a body, stopping with "too large" as soon as it passes `limit` bytes. */
async function readAtMost(request: Request, limit: number): Promise<Uint8Array<ArrayBuffer>> {
  if (!request.body) return new Uint8Array(new ArrayBuffer(0));
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > limit) {
      await reader.cancel();
      throw new ExpectedProblem(HTTP_STATUS.payloadTooLarge, COMMON_MESSAGES.photoNotAccepted);
    }
    chunks.push(value);
  }
  const all = new Uint8Array(new ArrayBuffer(total));
  let offset = 0;
  for (const chunk of chunks) {
    all.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return all;
}

/**
 * The counters a request uses, e.g. "auth.login:ip:41.66.1.20".
 * Exported for tests.
 */
export function rateLimitKeys(
  routeName: string,
  rule: RateLimitRule,
  user: AuthenticatedUser | null,
  request: Request,
): string[] {
  const keys: string[] = [];
  if (rule.by === "user" || rule.by === "user-and-ip") {
    // No user on a "user" limit: fall back to the IP address so it still counts.
    keys.push(user ? `${routeName}:user:${user.id}` : `${routeName}:ip:${clientIp(request)}`);
  }
  if (rule.by === "ip" || rule.by === "user-and-ip") keys.push(`${routeName}:ip:${clientIp(request)}`);
  return [...new Set(keys)];
}

/**
 * The caller's IP address. On Vercel, the first address in x-forwarded-for is
 * set by Vercel itself (a caller can't fake it there). Elsewhere it may be
 * missing, so all such callers share one counter: stricter, never looser.
 */
function clientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || "unknown";
}
