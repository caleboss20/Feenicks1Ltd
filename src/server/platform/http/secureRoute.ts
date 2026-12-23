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
 *   4. Rate limit     at most N tries in a time window, per user or per IP address
 *   5. Do the work    the route's own `handle` function
 *   6. Errors         expected problems → their plain message; anything else →
 *                     "Something went wrong (ref K7Q2M9XD)", details only in our logs
 *
 * Coming in build step 2 (identity): two-step level (AAL2) and "PIN entered in
 * the last 5 minutes" checks, added here as options so every money route gets them.
 *
 * The outside connections (session, rate-limit counter, error log) are passed
 * in as `SecureRouteDependencies`, so tests can use fakes. Real routes use
 * `secureRoute` from secureRouteLive.ts.
 */

/** Largest request body we accept. Our requests are small forms; anything bigger is refused (OWASP A06). */
export const MAX_BODY_BYTES = 16 * 1024;

/** Methods that change something, so they need the same-site check and may carry a body. */
const CHANGING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export type AuthenticatedUser = {
  id: string;
  email: string | null;
};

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
  /** The zod schema for the JSON body. Leave out for routes without a body. */
  input?: z.ZodType<Input>;
  rateLimit?: RateLimitRule;
  handle: (context: RouteContext<Input>) => Promise<Response>;
};

export type SecureRouteDependencies = {
  /** The logged-in user from the session cookie, or null. Throws ExpectedProblem(503) if the backend isn't set up. */
  currentUser: () => Promise<AuthenticatedUser | null>;
  /** Counts one try; returns false if the limit is reached. */
  takeRateLimitToken: (key: string, rule: RateLimitRule) => Promise<boolean>;
  /** Records an unexpected error for developers. Never shown to users. */
  logUnexpectedError: (details: { reference: string; route: string; error: unknown }) => void;
};

export type RouteHandler = (request: Request, routeContext?: unknown) => Promise<Response>;

export function createSecureRoute(dependencies: SecureRouteDependencies) {
  return function secureRoute<Input = undefined>(options: SecureRouteOptions<Input>): RouteHandler {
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
