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
    assuranceLevel: async () => ({ current: "aal1" as const, next: "aal1" as const }),
    pinVerifiedAt: async () => null,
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

describe("secureRoute: two-step (AAL2) and recent PIN", () => {
  const NOW = Date.parse("2026-12-23T10:00:00Z");
  const ok = async () => answerSuccess({});

  it("lets a user without two-step through on an aal2-if-enrolled route", async () => {
    const route = createSecureRoute(fakes())({ name: "example", auth: "required", twoStep: "aal2-if-enrolled", handle: ok });
    expect((await route(post({}))).status).toBe(200);
  });

  it("refuses a user with two-step on who only typed the password (AAL1)", async () => {
    const route = createSecureRoute(fakes({ assuranceLevel: async () => ({ current: "aal1", next: "aal2" }) }))({
      name: "example",
      auth: "required",
      twoStep: "aal2-if-enrolled",
      handle: ok,
    });
    expect(await json(await route(post({})))).toEqual({
      status: HTTP_STATUS.unauthorized,
      body: { ok: false, message: COMMON_MESSAGES.twoStepNeeded },
    });
  });

  it("lets the same user through once the code was entered (AAL2)", async () => {
    const route = createSecureRoute(fakes({ assuranceLevel: async () => ({ current: "aal2", next: "aal2" }) }))({
      name: "example",
      auth: "required",
      twoStep: "aal2-if-enrolled",
      handle: ok,
    });
    expect((await route(post({}))).status).toBe(200);
  });

  it("refuses when the level can't be read (fail closed)", async () => {
    const route = createSecureRoute(fakes({ assuranceLevel: async () => ({ current: null, next: null }) }))({
      name: "example",
      auth: "required",
      twoStep: "aal2-if-enrolled",
      handle: ok,
    });
    expect((await route(post({}))).status).toBe(HTTP_STATUS.unauthorized);
  });

  it("refuses a money route when the PIN was never entered", async () => {
    const route = createSecureRoute(fakes({ now: () => NOW }))({ name: "example", auth: "required", recentPin: true, handle: ok });
    expect(await json(await route(post({})))).toEqual({
      status: HTTP_STATUS.forbidden,
      body: { ok: false, message: COMMON_MESSAGES.pinNeeded },
    });
  });

  it("accepts a PIN from 4 minutes ago and refuses one from 6 minutes ago", async () => {
    const at = (minutesAgo: number) =>
      createSecureRoute(fakes({ now: () => NOW, pinVerifiedAt: async () => new Date(NOW - minutesAgo * 60_000) }))({
        name: "example",
        auth: "required",
        recentPin: true,
        handle: ok,
      });
    expect((await at(4)(post({}))).status).toBe(200);
    expect((await at(6)(post({}))).status).toBe(HTTP_STATUS.forbidden);
  });

  it("checks two-step on every logged-in route by default, even when the route forgets to ask", async () => {
    const route = createSecureRoute(fakes({ assuranceLevel: async () => ({ current: "aal1", next: "aal2" }) }))({
      name: "example",
      auth: "required",
      handle: ok,
    });
    expect((await route(post({}))).status).toBe(HTTP_STATUS.unauthorized);
  });

  it("skips the check only on a route marked not-checked (the two-step code route itself)", async () => {
    const route = createSecureRoute(fakes({ assuranceLevel: async () => ({ current: "aal1", next: "aal2" }) }))({
      name: "example",
      auth: "required",
      twoStep: "not-checked",
      handle: ok,
    });
    expect((await route(post({}))).status).toBe(200);
  });

  it("refuses to build a twoStep or recentPin route without login", () => {
    expect(() => createSecureRoute(fakes())({ name: "example", auth: "none", recentPin: true, handle: ok })).toThrow();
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
