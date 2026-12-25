import "server-only";

import type { z } from "zod";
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
 *                     site, which blocks other websites forging requests (CSRF)
 *   2. Input          the body must be JSON, small, and match the route's zod schema
 *   3. Who is it?     the logged-in user, from the secure session cookie
 *   4. Two-step?      ON BY DEFAULT for every logged-in route: a user who turned on
 *                     two-step login must have entered their code in this session
 *                     (Supabase "AAL2"). Only the route that checks that code opts out.
 *   5. Recent PIN?    (option `recentPin`) the PIN was entered in the last 5 minutes
 *   6. Rate limit     at most N tries in a time window, per user or per IP address
 *   7. Do the work    the route's own `handle` function
 *   8. Errors         expected problems → their plain message; anything else →
 *                     "Something went wrong (ref K7Q2M9XD)", details only in our logs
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
  /** The checked input (from the JSON body), or undefined if the route takes none. */
  input: Input;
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
   * Two-step check, on by default when auth is "required": if the user has
   * turned on two-step login (an authenticator app), this session must have
   * passed it (AAL2). "not-checked" is ONLY for the route where the two-step
   * code itself is entered (POST /api/auth/login/verify); a code review must
   * refuse it anywhere else.
   */
  twoStep?: "aal2-if-enrolled" | "not-checked";
  /** true: the PIN must have been entered in the last 5 minutes (RECENT_PIN_SECONDS). Needs auth "required". */
  recentPin?: boolean;
  /** The zod schema for the JSON body. Leave out for routes without a body. */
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
  assuranceLevel: (userId: string) => Promise<{ current: AssuranceLevel; next: AssuranceLevel }>;
  /** When this user last entered the right PIN, or null if never (or after a reset). */
  pinVerifiedAt: (userId: string) => Promise<Date | null>;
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
    if ((options.twoStep === "aal2-if-enrolled" || options.recentPin) && options.auth !== "required") {
      throw new Error(`secureRoute ${options.name}: twoStep and recentPin need auth "required".`);
    }
    const checksTwoStep = options.auth === "required" && options.twoStep !== "not-checked";
    return async (request, routeContext) => {
      const requestId = newReference();
      try {
        const isChange = CHANGING_METHODS.has(request.method.toUpperCase());
        if (isChange) assertSameOrigin(request);

        const input = options.input ? await readInput(request, options.input) : (undefined as Input);

        // Look up the session only when it's needed: public routes (like /api/health)
        // must keep working even before the backend is set up.
        const needsUser = options.auth === "required" || (options.rateLimit !== undefined && options.rateLimit.by !== "ip");
        const user = needsUser ? await dependencies.currentUser() : null;
        if (options.auth === "required" && !user) {
          throw new ExpectedProblem(HTTP_STATUS.unauthorized, COMMON_MESSAGES.notLoggedIn);
        }

        if (checksTwoStep) {
          const level = await dependencies.assuranceLevel(user!.id);
          // Two-step turned on but not done in this session → no. Unknown level → no (fail closed).
          if (level.current === null || (level.next === "aal2" && level.current !== "aal2")) {
            throw new ExpectedProblem(HTTP_STATUS.unauthorized, COMMON_MESSAGES.twoStepNeeded);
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

        return await options.handle({ request, input, user, requestId, routeContext });
      } catch (error) {
        if (error instanceof ExpectedProblem) return answerFailure(error.status, error.userMessage);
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
 * (Provider webhooks don't come from a browser; they get their own route
 * type with signature checks instead, in build step 4.)
 */
function assertSameOrigin(request: Request): void {
  const origin = request.headers.get("origin");
  if (!origin || origin !== new URL(request.url).origin) {
    throw new ExpectedProblem(HTTP_STATUS.forbidden, COMMON_MESSAGES.notFromOurApp);
  }
}

/** Reads the JSON body safely: right type, small enough, valid JSON, and matching the schema. */
async function readInput<Input>(request: Request, schema: z.ZodType<Input>): Promise<Input> {
  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().startsWith("application/json")) {
    throw new ExpectedProblem(HTTP_STATUS.unsupportedMediaType, COMMON_MESSAGES.badInput);
  }
  const declaredLength = Number(request.headers.get("content-length") ?? "0");
  if (declaredLength > MAX_BODY_BYTES) {
    throw new ExpectedProblem(HTTP_STATUS.payloadTooLarge, COMMON_MESSAGES.badInput);
  }
  // The declared length can lie, so the real size is checked too.
  const text = await request.text();
  if (new TextEncoder().encode(text).length > MAX_BODY_BYTES) {
    throw new ExpectedProblem(HTTP_STATUS.payloadTooLarge, COMMON_MESSAGES.badInput);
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
