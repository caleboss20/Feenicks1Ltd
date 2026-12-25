import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { answerSuccess, COMMON_MESSAGES, ExpectedProblem, HTTP_STATUS } from "./apiAnswer";
import {
  createSecureRoute,
  MAX_BODY_BYTES,
  rateLimitKeys,
  type AuthenticatedUser,
  type SecureRouteDependencies,
  staffMayEnter,
} from "./secureRoute";

const SITE = "https://app.feenicks1.test";
const KOFI: AuthenticatedUser = { id: "11111111-1111-1111-1111-111111111111", email: "kofi@example.com" };

/** Fake connections, so the checks can be tested without Supabase. */
function fakes(overrides: Partial<SecureRouteDependencies> = {}): SecureRouteDependencies {
  return {
    currentUser: async () => KOFI,
    assuranceLevel: async () => ({ current: "aal1" as const, next: "aal1" as const }),
    pinVerifiedAt: async () => null,
    staffRoles: async () => [],
    accountKind: async () => "customer" as const,
    staffStillActive: async () => true,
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

describe("secureRoute: staff routes", () => {
  const ok = async () => answerSuccess({});
  const AAL2 = async () => ({ current: "aal2" as const, next: "aal2" as const });
  const STAFF = async () => "staff" as const;
  const get = () => new Request(`${SITE}/api/ops/kyc`, { method: "GET" });
  const reviewer = (overrides: Partial<SecureRouteDependencies> = {}) =>
    createSecureRoute(fakes({ assuranceLevel: AAL2, accountKind: STAFF, staffRoles: async () => ["kyc_reviewer"], ...overrides }))({
      name: "ops", auth: "required", staff: ["kyc_reviewer", "admin"], handle: ok,
    });

  it("lets a reviewer (staff account, two-step passed, active) through", async () => {
    expect((await reviewer()(get())).status).toBe(200);
  });

  it("refuses a staff member without the role", async () => {
    for (const roles of [[], ["support"]] as const) {
      const route = reviewer({ staffRoles: async () => [...roles] });
      expect(await json(await route(get()))).toEqual({ status: 403, body: { ok: false, message: COMMON_MESSAGES.staffOnly } });
    }
  });

  it("refuses a customer account, even holding the role", async () => {
    expect((await reviewer({ accountKind: async () => "customer" })(get())).status).toBe(403);
    expect((await reviewer({ accountKind: async () => null })(get())).status).toBe(403);
  });

  it("refuses a reviewer who never turned two-step on", async () => {
    expect((await reviewer({ assuranceLevel: async () => ({ current: "aal1", next: "aal1" }) })(get())).status).toBe(403);
  });

  it("never lets a remembered device stand in for staff two-step", async () => {
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const assuranceLevel = vi.fn(async (_userId: string, _options?: { rememberedDeviceCounts: boolean }) => ({
      current: "aal2" as const,
      next: "aal2" as const,
    }));
    await reviewer({ assuranceLevel })(get());
    for (const call of assuranceLevel.mock.calls) expect(call[1]).toEqual({ rememberedDeviceCounts: false });
  });

  it("ends a staff session after 15 minutes without activity", async () => {
    expect(await json(await reviewer({ staffStillActive: async () => false })(get()))).toEqual({
      status: 401,
      body: { ok: false, message: COMMON_MESSAGES.staffSessionEnded },
    });
  });

  it("doesn't keep an idle session alive on a refused request", async () => {
    const staffStillActive = vi.fn(async () => true);
    await reviewer({ staffRoles: async () => [], staffStillActive })(get());
    expect(staffStillActive).not.toHaveBeenCalled();
  });

  it("refuses to build a staff route without login, roles or two-step, or for customers", () => {
    expect(() => createSecureRoute(fakes())({ name: "x", auth: "none", staff: ["admin"], handle: ok })).toThrow();
    expect(() => createSecureRoute(fakes())({ name: "x", auth: "required", staff: [], handle: ok })).toThrow();
    expect(() =>
      createSecureRoute(fakes())({ name: "x", auth: "required", staff: ["admin"], twoStep: "not-checked", handle: ok }),
    ).toThrow();
    expect(() =>
      createSecureRoute(fakes())({ name: "x", auth: "required", staff: ["admin"], audience: "customers", handle: ok }),
    ).toThrow();
    expect(() => createSecureRoute(fakes())({ name: "x", auth: "none", audience: "staff", handle: ok })).toThrow();
  });
});

describe("secureRoute: customer and staff accounts stay apart", () => {
  const ok = async () => answerSuccess({});
  const get = () => new Request(`${SITE}/api/me`, { method: "GET" });

  it("refuses a staff account on a customer route (the default)", async () => {
    const route = createSecureRoute(fakes({ accountKind: async () => "staff" }))({ name: "me", auth: "required", handle: ok });
    expect((await route(get())).status).toBe(403);
  });

  it("refuses a customer account on a staff log-in step", async () => {
    const route = createSecureRoute(fakes())({ name: "ops.login-step", auth: "required", audience: "staff", twoStep: "not-checked", handle: ok });
    expect((await route(get())).status).toBe(403);
  });

  it("lets customers use customer routes and lets remembered devices count for them", async () => {
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const assuranceLevel = vi.fn(async (_userId: string, _options?: { rememberedDeviceCounts: boolean }) => ({
      current: "aal1" as const,
      next: "aal1" as const,
    }));
    const route = createSecureRoute(fakes({ assuranceLevel }))({ name: "me", auth: "required", handle: ok });
    expect((await route(get())).status).toBe(200);
    expect(assuranceLevel.mock.calls[0][1]).toEqual({ rememberedDeviceCounts: true });
  });

  it("doesn't read the account kind on open routes", async () => {
    const accountKind = vi.fn(async () => "staff" as const);
    const route = createSecureRoute(fakes({ accountKind }))({ name: "open", auth: "none", handle: ok });
    expect((await route(get())).status).toBe(200);
    expect(accountKind).not.toHaveBeenCalled();
  });
});

describe("secureRoute: photo uploads", () => {
  const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);
  const sideSchema = z.object({ side: z.enum(["front", "back"]) });

  function upload(file: Blob | null, fields: Record<string, string> = {}): Request {
    const form = new FormData();
    if (file) form.set("photo", file, "photo.jpg");
    for (const [name, value] of Object.entries(fields)) form.set(name, value);
    return new Request(`${SITE}/api/kyc/id-document`, { method: "POST", headers: { origin: SITE }, body: form });
  }

  const photoRoute = (deps = fakes(), required = true) =>
    createSecureRoute(deps)({
      name: "kyc.photo",
      auth: "required",
      photo: { maxBytes: 1000, required },
      input: sideSchema,
      handle: async ({ input, photo }) => answerSuccess({ side: input.side, type: photo?.type ?? null, size: photo?.bytes.length ?? 0 }),
    });

  it("accepts a real JPEG with its fields", async () => {
    expect(await json(await photoRoute()(upload(new Blob([JPEG]), { side: "front" })))).toEqual({
      status: 200,
      body: { ok: true, side: "front", type: "image/jpeg", size: JPEG.length },
    });
  });

  it("refuses a file that only pretends to be a photo", async () => {
    const fake = new Blob(["<script>alert(1)</script>"], { type: "image/jpeg" });
    expect((await photoRoute()(upload(fake, { side: "front" }))).status).toBe(HTTP_STATUS.unsupportedMediaType);
  });

  it("refuses a photo over the limit, a missing photo and bad fields", async () => {
    const big = new Uint8Array(2000);
    big.set(JPEG);
    expect((await photoRoute()(upload(new Blob([big]), { side: "front" }))).status).toBe(HTTP_STATUS.payloadTooLarge);
    expect((await photoRoute()(upload(null, { side: "front" }))).status).toBe(HTTP_STATUS.badRequest);
    expect((await photoRoute()(upload(new Blob([JPEG]), { side: "top" }))).status).toBe(HTTP_STATUS.badRequest);
  });

  it("lets an optional photo be left out", async () => {
    const result = await json(await photoRoute(fakes(), false)(upload(null, { side: "back" })));
    expect(result.body).toEqual({ ok: true, side: "back", type: null, size: 0 });
  });

  it("doesn't read the upload of someone who isn't logged in", async () => {
    const result = await photoRoute(fakes({ currentUser: async () => null }))(upload(new Blob([JPEG]), { side: "front" }));
    expect(result.status).toBe(HTTP_STATUS.unauthorized);
  });

  it("refuses a JSON body on a photo route", async () => {
    expect((await photoRoute()(post({ side: "front" }))).status).toBe(HTTP_STATUS.unsupportedMediaType);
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

describe("secureRoute: provider webhooks and big bodies", () => {
  it("lets a provider's server call a webhook without our site's Origin", async () => {
    const route = createSecureRoute(fakes())({
      name: "webhook",
      auth: "none",
      caller: "provider",
      input: z.object({ status: z.string() }),
      handle: async ({ input }) => answerSuccess({ got: input.status }),
    });
    const fromSmileId = post({ status: "clear" }, { origin: "" });
    expect(await json(await route(fromSmileId))).toEqual({ status: 200, body: { ok: true, got: "clear" } });
  });

  it("refuses to build a provider webhook that requires a login", () => {
    expect(() =>
      createSecureRoute(fakes())({ name: "bad", auth: "required", caller: "provider", handle: async () => answerSuccess({}) }),
    ).toThrow();
  });

  it("reads a big body only after the login check", async () => {
    const read = vi.fn();
    const schema = z.object({ image: z.string() }).transform((value) => {
      read();
      return value;
    });
    const route = createSecureRoute(fakes({ currentUser: async () => null }))({
      name: "big",
      auth: "required",
      maxBodyBytes: 1024 * 1024,
      input: schema,
      handle: async () => answerSuccess({}),
    });
    const result = await json(await route(post({ image: "x".repeat(100_000) })));
    expect(result.status).toBe(HTTP_STATUS.unauthorized);
    expect(read).not.toHaveBeenCalled();
  });

  it("accepts a body up to its own limit and refuses one past it, even if the declared size lies", async () => {
    const route = createSecureRoute(fakes())({
      name: "big",
      auth: "required",
      maxBodyBytes: 64 * 1024,
      input: z.object({ image: z.string() }),
      handle: async () => answerSuccess({}),
    });
    expect((await route(post({ image: "x".repeat(40_000) }))).status).toBe(200);
    const tooBig = post({ image: "x".repeat(70_000) }, { "content-length": "10" });
    expect((await route(tooBig)).status).toBe(HTTP_STATUS.payloadTooLarge);
  });

  it("refuses a body limit above 4 MB at build time", () => {
    expect(() =>
      createSecureRoute(fakes())({
        name: "huge",
        auth: "required",
        maxBodyBytes: 10 * 1024 * 1024,
        input: z.object({}),
        handle: async () => answerSuccess({}),
      }),
    ).toThrow();
  });

  it("still refuses a normal JSON body over 16 KB", async () => {
    const route = createSecureRoute(fakes())({ name: "small", auth: "none", input: z.object({ a: z.string() }), handle: async () => answerSuccess({}) });
    expect((await route(post({ a: "x".repeat(MAX_BODY_BYTES) }))).status).toBe(HTTP_STATUS.payloadTooLarge);
  });
});

describe("staffMayEnter: the one rule for staff routes and staff pages", () => {
  const on = { current: "aal2", next: "aal2" } as const;
  const may = (over: Partial<Parameters<typeof staffMayEnter>[0]>) =>
    staffMayEnter({ kind: "staff", roles: ["kyc_reviewer"], level: on, allowed: ["kyc_reviewer", "admin"], ...over });
  it("lets in a staff account with the role and two-step on and done", () => {
    expect(may({})).toBe(true);
  });
  it("refuses a customer account, the wrong role, no role, or two-step not done or not on", () => {
    expect(may({ kind: "customer" })).toBe(false);
    expect(may({ kind: null })).toBe(false);
    expect(may({ roles: ["support"] })).toBe(false);
    expect(may({ roles: [] })).toBe(false);
    expect(may({ level: { current: "aal1", next: "aal2" } })).toBe(false);
    expect(may({ level: { current: "aal1", next: "aal1" } })).toBe(false);
    expect(may({ level: { current: null, next: null } })).toBe(false);
  });
});
