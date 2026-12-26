# API reference

> **In simple words:** this is the list of every "door" into our server: what
> to send, who may knock, and every answer you can get back. Read this page
> first (the rules every route shares), then the page for the area you work on.

| Page | Routes |
|---|---|
| This page | The shared rules: answer shape, login, errors, rate limits, uploads, how to add a route |
| [auth-and-security.md](auth-and-security.md) | Sign-up, log-in, two-step, log-out, password reset, PIN, Forgot PIN, authenticator app, lock, devices |
| [account-and-kyc.md](account-and-kyc.md) | `GET /api/me`, finishing setup, investment goals, ID check, profile, risk profile, onboarding |
| [staff-ops.md](staff-ops.md) | Staff only: reviewing ID checks; Smile ID's webhook |
| [openapi.yaml](openapi.yaml) | The same contract for tools (Swagger UI, Postman, Insomnia, code generators) |

**Source of truth is the code.** Each module's `…routes.ts` (rate limits,
options), `…schema.ts` (input) and `…service.ts` (messages). `npm test`
fails if a route file has no entry in `openapi.yaml`, or the other way round
(`src/server/apiContract.test.ts`). Change the docs in the same commit as
the route.

---

## 1. Who may call this API

Only the Feenicks1 web app, from our own site. It is **not a public API**:
there are no API keys for partners. A request that changes something (`POST`,
`PUT`, …) from another site is refused (`403`, "This request didn't come
from the Feenicks1 app."). `GET` routes change nothing and need the login
cookie, which browsers don't send from other sites (SameSite).

Base URL: the site itself (`http://localhost:3000` on your computer, the
Vercel address online). Every path starts with `/api/`.

## 2. Every answer has one of two shapes

```jsonc
// It worked (status 200 or 201)
{ "ok": true, ...data }

// It didn't (status 4xx or 5xx)
{ "ok": false, "message": "Safe to show on screen.", "reference": "7K2M9QXA", "field": "phone" }
```

- `message` is plain English, safe to show as it is. It never holds database
  errors, stack traces or keys.
- `reference` appears only on **500** errors. Search the server logs for it
  to see what really happened. **Never show it on a screen** (backend developer, 25 Dec
  2026): `apiClient.ts` keeps it on the failure as `reference`, for support
  tools, and shows only `message`.
- `field` appears when the problem is one form field (today: `phone` on
  `PUT /api/profile`), so the screen can show it under that field.
- Every answer has `Cache-Control: no-store` (no copies kept by browsers or
  proxies) and `Content-Type: application/json`.

## 3. Logging in, two-step and the PIN

| Guard | What it means | Failure |
|---|---|---|
| **Login** | The Supabase login cookie (httpOnly, Secure, SameSite=Lax), set by `verify-email` or `login` | `401` "Please log in again, then try once more." |
| **Two-step** | On by default for every logged-in route: if the user turned on the authenticator app, this session must have passed it | `401` "Please confirm it's you with your two-step code, then try again." |
| **Recent PIN** | Some routes (adding an authenticator; later all money routes) need the PIN entered in the last **5 minutes**, and the app not locked | `403` "Please enter your PIN, then try again." |
| **Staff role** | `/api/ops/…` needs a role in `staff_roles` **and** two-step on and passed | `403` "You don't have access to this." |
| **Account step** | Onboarding routes open only once the account has reached their step (the server's step, never the phone's) | `403` "Please finish the earlier steps first." |

The order the server checks things in (`secureRoute`), so you know which
error comes first: same site (changing requests) → body size and type →
input schema → login → two-step → staff role → recent PIN → rate limit →
photo and its text fields (photo routes only, so nobody can make us read
megabytes without logging in) → the route's own work.

## 4. Status codes we use

| Status | When | Typical message |
|---|---|---|
| `200` | It worked | |
| `201` | It worked and created something (account, PIN) | |
| `202` | Accepted, the result comes later (the Smile ID selfie) | |
| `400` | Input wrong, or a rule not met (wrong code, weak PIN) | "Some details aren't right. Check them and try again." |
| `401` | Not logged in, two-step needed, wrong password, expired pass, a webhook not signed by the provider | "Please log in again, then try once more." |
| `403` | Not from our site, wrong step, PIN needed, locked PIN, not staff | "Please finish the earlier steps first." |
| `404` | That thing doesn't exist (staff routes) | "We couldn't find this check." |
| `409` | Clashes with the current state (already checking, phone taken, already decided) | "Your ID is already being checked. …" |
| `413` | Body or photo too big | |
| `415` | Not JSON, or not a real JPEG/PNG/WebP | "We couldn't use that photo. …" |
| `429` | Rate limit reached | "Too many tries. Please wait a moment, then try again." |
| `500` | Our mistake; see `reference` in the logs | "Something went wrong. Please try again in a moment." |
| `503` | The backend (or Smile ID) isn't set up on this deployment | "This isn't available yet. Please try again later." |

## 5. Rate limits

Each route has its own limit, counted **per user** (logged-in routes) or
**per IP address** (log-in, sign-up, codes). Log-in, codes and resets also
have a second limit **per email address**, so changing networks doesn't
help a guesser. Counters live in the database (`rate_limit_hit()`), so they
hold across all servers. The limit for each route is in its page and in
`openapi.yaml` (`x-rate-limit`).

## 6. Sending data

- **JSON** (`Content-Type: application/json`), at most **16 KB**. Unknown or
  wrong fields are refused with `400`. Two exceptions, each set with the
  route's `maxBodyBytes`: the Smile ID selfie package (**4 MB**, read only
  after the login checks) and Smile ID's webhook (**64 KB**).
- **Webhooks** (`caller: "provider"`) come from a provider's server, so they
  skip the same-site check and must check the provider's signature first.
- **Photo uploads** (`multipart/form-data`): the text fields plus one file
  called `photo`. At most **3 MB** for ID photos and selfies, **512 KB** for
  the profile picture. The file must really be a JPEG, PNG or WebP, checked
  by its first bytes, not its name. The app shrinks photos to at most
  1600 px before sending (`src/lib/shrinkPhoto.ts`); Vercel refuses any
  request over 4.5 MB.
- Don't set the `Content-Type` yourself for a form: the browser adds its own
  boundary. Use `sendFormToApi` in `src/lib/apiClient.ts`.

## 7. Calling the API from the app

Screens never call the API directly. They call a `…Service.ts` function,
which in demo mode answers from the browser, and in real mode calls:

```ts
import { getFromApi, postToApi, putToApi, sendFormToApi } from "@/lib/apiClient";

const me = await getFromApi<{ account: MyAccount }>("/api/me");
const done = await putToApi("/api/kyc/residency", { nationality: "GH", identityDocument: "ghana-card" });

const form = new FormData();
form.set("source", "camera");
form.set("photo", await shrinkPhoto(selfie), "selfie.jpg");
const sent = await sendFormToApi("/api/kyc/selfie", "POST", form);
if (!sent.ok) showError(sent.message);
```

## 8. Trying it by hand

- **In the browser console** (logged in at `localhost:3000`):
  `await (await fetch("/api/me")).json()`
- **Swagger UI or Redocly**: open `docs/api/openapi.yaml`:
  `npx @redocly/cli preview-docs docs/api/openapi.yaml` (needs internet the first time).
- **Postman / Insomnia**: import `openapi.yaml`. Requests from these tools
  are refused as "not from our app" unless you send our site's `Origin`
  header, and need a login cookie copied from the browser. That is on
  purpose.
- **Check the spec**: `npx @redocly/cli lint docs/api/openapi.yaml`. Three
  warnings are accepted: localhost in `servers`, no license URL (the code is
  private), and `/api/health` has no 4xx answer.

## 9. Adding or changing a route (checklist)

1. Schema in `…schema.ts`; route in `…routes.ts` with `secureRoute`, a rate
   limit, and only the options it needs; a one-line file in `src/app/api/…`.
2. Name the OWASP risks first (part 3), and test the abuse cases.
3. Add or change the entry in `openapi.yaml` **and** the area's page here:
   who may call, input, every answer with its status and message, rate
   limit, audit lines, one example.
4. `npm test` (includes the contract check), `npx @redocly/cli lint docs/api/openapi.yaml`.
5. Build log entry.
