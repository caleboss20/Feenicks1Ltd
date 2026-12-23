import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { answerSuccess, COMMON_MESSAGES, ExpectedProblem, HTTP_STATUS } from "./apiAnswer";
import {
  createSecureRoute,
  MAX_BODY_BYTES,
  rateLimitKeys,
  type AuthenticatedUser,
  type SecureRouteDependencies,
} from "./secureRoute";

const SITE = "https://app.feenicks1.test";
const KOFI: AuthenticatedUser = { id: "11111111-1111-1111-1111-111111111111", email: "kofi@example.com" };

/** Fake connections, so the checks can be tested without Supabase. */
function fakes(overrides: Partial<SecureRouteDependencies> = {}): SecureRouteDependencies {
  return {
    currentUser: async () => KOFI,
    takeRateLimitToken: async () => true,
    logUnexpectedError: vi.fn(),
    ...overrides,
  };
}

function post(body: unknown, headers: Record<string, string> = {}): Request {
  return new Request(`${SITE}/api/example`, {
    method: "POST",
    headers: { origin: SITE, "content-type": "application/json", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

const amountSchema = z.object({ amount: z.number().positive() });

async function json(response: Response) {
  return { status: response.status, body: await response.json() };
}

describe("secureRoute", () => {
  it("runs the handler with the checked input and the user", async () => {
    const route = createSecureRoute(fakes())({
      name: "example",
      auth: "required",
      input: amountSchema,
      handle: async ({ input, user }) => answerSuccess({ amount: input.amount, userId: user?.id }),
    });
    expect(await json(await route(post({ amount: 500 })))).toEqual({
      status: 200,
      body: { ok: true, amount: 500, userId: KOFI.id },
    });
  });

  it("refuses a change sent from another website (CSRF)", async () => {
    const route = createSecureRoute(fakes())({ name: "example", auth: "none", handle: async () => answerSuccess({}) });
    const result = await json(await route(post({}, { origin: "https://evil.example" })));
    expect(result).toEqual({ status: HTTP_STATUS.forbidden, body: { ok: false, message: COMMON_MESSAGES.notFromOurApp } });
  });

  it("refuses a change with no Origin header", async () => {
    const route = createSecureRoute(fakes())({ name: "example", auth: "none", handle: async () => answerSuccess({}) });
    const request = new Request(`${SITE}/api/example`, { method: "POST" });
    expect((await route(request)).status).toBe(HTTP_STATUS.forbidden);
  });

  it("lets a GET through without an Origin header", async () => {
    const route = createSecureRoute(fakes())({ name: "example", auth: "none", handle: async () => answerSuccess({}) });
    expect((await route(new Request(`${SITE}/api/example`))).status).toBe(200);
  });

  it("refuses input that doesn't match the schema", async () => {
    const handle = vi.fn(async () => answerSuccess({}));
    const route = createSecureRoute(fakes())({ name: "example", auth: "required", input: amountSchema, handle });
    const result = await json(await route(post({ amount: -500 })));
    expect(result).toEqual({ status: HTTP_STATUS.badRequest, body: { ok: false, message: COMMON_MESSAGES.badInput } });
    expect(handle).not.toHaveBeenCalled();
  });

  it("refuses broken JSON and the wrong content type", async () => {
    const route = createSecureRoute(fakes())({ name: "example", auth: "none", input: amountSchema, handle: async () => answerSuccess({}) });
    expect((await route(post("{not json"))).status).toBe(HTTP_STATUS.badRequest);
    expect((await route(post({ amount: 1 }, { "content-type": "text/plain" }))).status).toBe(HTTP_STATUS.unsupportedMediaType);
  });

  it("refuses a body that is too large, even if its declared length lies", async () => {
    const route = createSecureRoute(fakes())({ name: "example", auth: "none", input: z.object({ note: z.string() }), handle: async () => answerSuccess({}) });
    const huge = { note: "x".repeat(MAX_BODY_BYTES + 1) };
    expect((await route(post(huge, { "content-length": "10" }))).status).toBe(HTTP_STATUS.payloadTooLarge);
  });

  it("refuses a logged-out user on a route that needs login", async () => {
    const route = createSecureRoute(fakes({ currentUser: async () => null }))({
      name: "example",
      auth: "required",
      handle: async () => answerSuccess({}),
    });
    expect(await json(await route(post({})))).toEqual({
      status: HTTP_STATUS.unauthorized,
      body: { ok: false, message: COMMON_MESSAGES.notLoggedIn },
    });
  });

  it("does not look up the session on public routes (they work before the backend exists)", async () => {
    const currentUser = vi.fn(async () => {
      throw new ExpectedProblem(HTTP_STATUS.serviceUnavailable, COMMON_MESSAGES.notAvailable);
    });
    const route = createSecureRoute(fakes({ currentUser }))({ name: "health", auth: "none", handle: async () => answerSuccess({}) });
    expect((await route(new Request(`${SITE}/api/health`))).status).toBe(200);
    expect(currentUser).not.toHaveBeenCalled();
  });

  it("refuses when the rate limit is reached", async () => {
    const route = createSecureRoute(fakes({ takeRateLimitToken: async () => false }))({
      name: "example",
      auth: "required",
      rateLimit: { max: 5, perSeconds: 60, by: "user" },
      handle: async () => answerSuccess({}),
    });
    expect(await json(await route(post({})))).toEqual({
      status: HTTP_STATUS.tooManyRequests,
      body: { ok: false, message: COMMON_MESSAGES.tooManyTries },
    });
  });

  it("shows an expected problem's own message", async () => {
    const route = createSecureRoute(fakes())({
      name: "example",
      auth: "required",
      handle: async () => {
        throw new ExpectedProblem(HTTP_STATUS.badRequest, "You can withdraw up to GH₵ 520.00.");
      },
    });
    expect((await json(await route(post({})))).body).toEqual({ ok: false, message: "You can withdraw up to GH₵ 520.00." });
  });

  it("hides an unexpected error's details, logs them, and gives a reference", async () => {
    const logUnexpectedError = vi.fn();
    const route = createSecureRoute(fakes({ logUnexpectedError }))({
      name: "example",
      auth: "required",
      handle: async () => {
        throw new Error("duplicate key value violates unique constraint ledger_pkey");
      },
    });
    const result = await json(await route(post({})));
    expect(result.status).toBe(HTTP_STATUS.internalError);
    expect(result.body.message).toBe(COMMON_MESSAGES.somethingWentWrong);
    expect(JSON.stringify(result.body)).not.toContain("ledger_pkey");
    expect(result.body.reference).toMatch(/^[23456789A-HJ-NP-Z]{8}$/);
    expect(logUnexpectedError).toHaveBeenCalledWith(expect.objectContaining({ reference: result.body.reference, route: "example" }));
  });

  it("marks every answer as not to be cached", async () => {
    const route = createSecureRoute(fakes())({ name: "example", auth: "none", handle: async () => answerSuccess({}) });
    expect((await route(new Request(`${SITE}/api/example`))).headers.get("cache-control")).toBe("no-store");
  });
});

describe("rateLimitKeys", () => {
  const request = new Request(`${SITE}/api/x`, { headers: { "x-forwarded-for": "41.66.1.20, 10.0.0.1" } });

  it("counts per user, per IP address, or both", () => {
    expect(rateLimitKeys("auth.login", { max: 5, perSeconds: 60, by: "ip" }, KOFI, request)).toEqual(["auth.login:ip:41.66.1.20"]);
    expect(rateLimitKeys("pin", { max: 5, perSeconds: 60, by: "user" }, KOFI, request)).toEqual([`pin:user:${KOFI.id}`]);
    expect(rateLimitKeys("pin", { max: 5, perSeconds: 60, by: "user-and-ip" }, KOFI, request)).toEqual([
      `pin:user:${KOFI.id}`,
      "pin:ip:41.66.1.20",
    ]);
  });

  it("falls back to the IP address when there is no user", () => {
    expect(rateLimitKeys("pin", { max: 5, perSeconds: 60, by: "user" }, null, request)).toEqual(["pin:ip:41.66.1.20"]);
  });
});
