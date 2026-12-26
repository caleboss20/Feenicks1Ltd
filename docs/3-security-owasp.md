# Part 3: Security, checked against the OWASP Top 10 (2025)

> **In simple words:** OWASP is a worldwide non-profit of security experts.
> Every few years it publishes the **Top 10**: the ten most common ways web
> apps get broken into. We go through all ten and write down, for each one,
> what the attack looks like in Feenicks1 and exactly what stops it.

The 2025 list was published in November 2025 (owasp.org/Top10/2025). For
deeper, item-by-item checks we also use **OWASP ASVS** (the Application
Security Verification Standard), aiming for **level 2**, which is what it
recommends for apps that handle money or personal data.

**Status of each defence:** ✅ already in the app · 🔜 part of the backend plan.

---

## A01 Broken Access Control

**The attack:** Kofi changes `/api/transactions/FX1234567` to
`/api/transactions/FX1234568` and sees Ama's transaction. Or he calls a staff
route like `/api/ops/withdrawals/approve` himself.

**What stops it:**
- ✅ **Row-level security** on every table: the database returns only the
  user's own rows, whatever the code asks (part 2, 2.6). On so far for
  `audit_log`, `rate_limit_counters`, `profiles` and `security_settings`.
  Users have no write rights on any of them: changes go through the server.
- ✅ `GET /api/me` answers only about the logged-in person, from their own
  rows (RLS), with only non-secret columns, never cached.
- ✅ Forgot PIN: the email code must belong to the logged-in person's own
  account; a code for anyone else is refused.
- ✅ Every route checks the user on the server (`secureRoute`); the phone's
  guards are never trusted. **Two-step is on by default** for every logged-in
  route: a route that forgets to ask still gets the check. Only the route
  where the two-step code is typed opts out.
- ✅ Staff routes check the staff role (`secureRoute` option `staff`), and
  staff must have two-step on and passed. KYC review: never your own check,
  decided once (`review_kyc_submission`). 🔜 Money needs maker-checker (two
  different people, step 5).
- ✅ **Staff accounts are separate from customer accounts** (migration 8):
  customer routes refuse staff accounts and staff routes refuse customer
  accounts (`secureRoute` option `audience`, on every request; unknown =
  refused). Only an admin can make a new, unused account staff; only staff
  accounts can hold roles (database trigger). Each log-in page refuses the
  other kind with the "wrong password" message (no hint which emails are staff).
- ✅ Staff two-step: always the code (a remembered device never counts for
  staff), no "remember me", and the staff session ends after 15 minutes
  without activity, checked by the server (`touch_staff_activity`). Lost
  authenticator: only an admin resets it (`staff:role -- reset-two-step`).
  Known limit: the very first authenticator is set up right after the first
  password log-in, so the admin should create the account just before the
  person logs in for the first time.
- ✅ Staff pages (`/ops/…`) check the visitor on the server in every page
  (not the layout, which Next.js doesn't re-run between pages): reviewer
  role and two-step done, or "not found" (404), so outsiders can't tell the
  page exists. Staff pages and staff routes share one rule (`staffMayEnter`).
  Staff pages may import only the door check (ESLint border rule). Roles are
  given and removed only by `npm run staff:role`, which writes the audit log.
- ✅ KYC: customers read only their own details, checks and risk profiles,
  never photo paths, the reviewer or staff notes; ID photos sit in private
  buckets with no user rules at all; staff see them through 60-second links.
- ✅ Our server's own key has only the rights its code uses on each table
  (migration 5), not "all".
- ✅ Smile ID (migration 6): its verdict, the camera session and its messages
  (`webhook_events`) are server-only. A camera session belongs to one
  customer's open check, works once, and only with the token we made for it.
- 🔜 IDs in URLs are random (`WD48291736`), but we never rely on that alone.
- ✅ Tests that try to read another user's data and must fail.
  `npm run check:rls` (no Docker): two throwaway users log in with the public
  key and try forbidden things; **32 of 32 passed** on the online project
  (25 Dec 2026, incl. KYC tables and ID photo storage). With the 4 Smile ID
  checks of migration 6: **36 of 36 passed** online (25 Dec 2026, after
  migration 7). The pgTAP version, which needs Docker, is not run yet:
  `supabase/tests/identity_rls.test.sql` (Kofi can't read Ama's rows, can't
  read any PIN hash, can't change his own step or PIN tries). Run with
  `npx supabase test db --remote`.

## A02 Security Misconfiguration

**The attack:** a forgotten setting, e.g. demo mode left on in production,
a storage bucket left public, or detailed error pages showing our code.

**What stops it:**
- ✅ Security headers on every page; `poweredByHeader: false` (part 1, 1.8).
- ✅ The server **refuses to start** when `APP_ENV=production` and demo mode is
  on, or the keys are missing, or a secret key sits in a public variable
  (`serverConfig.ts`, 11 tests).
- ✅ Every API answer is sent with `Cache-Control: no-store`.
- ✅ `/api/health` reveals only "up" and whether the backend is connected:
  no versions, keys or environment names.
- 🔜 Storage buckets private; RLS turned on for every table (a check in CI
  fails the build if a table has RLS off).
- 🔜 A full **Content Security Policy** (which scripts may run) added to the
  existing headers.
- 🔜 Production error messages are plain, with a reference number; details
  go only to our logs.

## A03 Software Supply Chain Failures (new in 2025)

**The attack:** a library we install (an npm package) is hacked, and its
new version steals keys from every app that uses it.

**What stops it:**
- 🔜 `package-lock.json` committed, and installs with `npm ci` (exact versions).
- 🔜 `npm audit` and GitHub Dependabot alerts on every change.
- 🔜 Few dependencies: we add a library only when it clearly earns its place.
- 🔜 Secrets only on the server, so a hacked frontend library can't reach them.

## A04 Cryptographic Failures

**The attack:** passwords stored readable; data sent without encryption;
weak random codes that can be guessed.

**What stops it:**
- ✅ HTTPS only (HSTS header).
- ✅ Even in demo mode, passwords and PINs are salted hashes; codes use
  `crypto.getRandomValues`, a secure random source.
- ✅ Passwords hashed by Supabase Auth (bcrypt). PINs hashed with
  **Argon2id** (19 MiB, 2 passes, OWASP's minimum) in `identity.pinHash.ts`.
  Users can't read the PIN hash, not even their own: with it, someone holding a
  stolen session could try all 10,000 PINs offline and skip the 5-try lock.
- ✅ Authenticator secrets are kept by Supabase Auth (MFA), never in our
  tables; the secret is shown once, on the QR screen.
- ✅ "Remember this device" cookies are sealed with HMAC-SHA256 and a
  server-only secret of at least 32 characters, checked in constant time. A
  missing or short secret means no device is remembered (fail closed).
- ✅ The Forgot-PIN pass is kept only as a SHA-256 fingerprint, for 10
  minutes, and can be used once.
- 🔜 Supabase encrypts the database and backups at rest.

## A05 Injection

**The attack:** typing `'; DROP TABLE users; --` into a field, hoping the
server runs it as a database command. Or script code hidden in a name
(`<script>…</script>`) that runs in another person's browser (**XSS**).

**What stops it:**
- 🔜 The Supabase client sends values separately from commands
  (parameterised queries), so input is always data, never code.
- ✅ `secureRoute` checks every input with zod (type, length, allowed
  values) and refuses bodies over 16 KB or that aren't JSON. Each route has
  its own schema.
- ✅ Photo uploads: read only after login and rate limit, at most 3 MB, and
  really a JPEG, PNG or WebP by their first bytes (`imageCheck.ts`); an SVG or
  a program renamed ".jpg" is refused. Stored under names we make ourselves,
  so no "../" tricks.
- ✅ React escapes text on screen by default, so a name containing
  `<script>` shows as text and never runs.

## A06 Insecure Design

**The attack:** not a bug in the code but a hole in the plan, e.g. a
withdrawal flow where the phone says how much the fee is, so a hacker sends
"fee: 0".

**What stops it:**
- ✅ The money rules live in one place (`withdrawalModel.ts`,
  `investmentPackages.ts`), and the server will run the same code.
- 🔜 The server decides everything that matters: fee, withdrawal kind,
  phone number paid to, amounts. The phone only asks.
- 🔜 Money is held in the ledger the moment a withdrawal is requested.
- 🔜 Before each feature: write down how it could be abused, and test those.
- ✅ Smile ID: the selfie must come through its live camera in strict mode;
  with Smile ID on, the plain upload route refuses (no skipping liveness).
  What matters is bound on the server: the customer's email, name, country,
  document and our callback go into the token, the product comes from our
  record, and the verdict comes from Smile ID's status API, never the
  browser or the message body. Staff still decide every check.

## A07 Authentication Failures

**The attack:** guessing passwords or PINs; reusing a stolen session; a
password reset that lets anyone in.

**What stops it:**
- ✅ One message for every log-in failure (no "email not found").
- ✅ PIN locks **on the server** after 5 wrong tries in a row, counted in
  one database step (`record_wrong_pin`), until it is reset. There is no
  back door: support can't unlock it either. App locks after 5 minutes idle.
- ✅ Rate limits switched on for every identity route: per IP address in
  `secureRoute`, and per email address in the service (5 log-ins in 15
  minutes for one email, from any network). Email addresses are kept only
  as fingerprints in the counters.
- ✅ The same answer whether or not an email has an account (sign-up, code
  re-send, password reset), so nobody can find out who is a customer.
- ✅ Password reset never logs anyone in: the reset session lives only in a
  10-minute httpOnly cookie that only the reset routes receive, so it can't
  be used to skip two-step. After the new password is saved, the account is
  **logged out on every device**.
- ✅ httpOnly, Secure, SameSite cookies; "Remember me" off → the cookie ends
  with the browser (`sessionCookies.ts`). ✅ "Sign out everywhere": "Sign
  out of other devices" ends the other sessions in Supabase.
- ✅ A remembered device (30 days) skips the two-step code only on that
  browser, only for that user; signing out other devices or resetting the
  password forgets all of them. A new log-in and auto-lock both ask for the
  PIN again on the server, not only on the phone.
- ✅ Forgot PIN works with demo mode off (email code, rate-limited: 3 codes an
  hour, 5 checks in 15 minutes) and never skips the 5-try lock: only a right
  code unlocks.
- ✅ Two-step (AAL2) checked on the server for every logged-in route when
  2FA is on; the PIN in the last 5 minutes (`recentPin`) for adding a way in
  (authenticator setup) and, from step 4, for money.
- 🔜 Codes expire after 10 minutes, single-use: Supabase does this; the
  expiry must be set to 600 seconds in the dashboard (part 2, 2.19).
- 🔜 Passwords checked against known-leaked passwords (a Supabase option, on
  paid plans).
- ⚠️ Known trade-off: the per-email limit means someone who knows Kofi's
  email can keep his log-in slowed down by failing on purpose. Accepted for
  now (safer than letting guesses through); an alert on many failures comes
  with monitoring (A09).

## A08 Software or Data Integrity Failures

**The attack:** a faked "payment paid" message to our webhook; a changed
statement passed off as ours.

**What stops it:**
- ✅ Smile ID's webhook: signature checked (HMAC-SHA256, constant time),
  timestamps over 5 minutes off refused, the verdict asked from Smile ID
  itself (its signature doesn't cover the body), each job + verdict kept
  once in `webhook_events`.
- 🔜 Payment webhooks: the same pattern; payment status confirmed with the
  provider directly; each provider reference processed only once (part 2, 2.9).
- 🔜 Ledger rows can't be edited or deleted; corrections are new rows.
- 🔜 Statements numbered and recorded by the server; `/verify/[number]`
  checks the server's record.

## A09 Logging & Alerting Failures

**The attack:** someone tries 10,000 PINs or drains an account, and nobody
notices for weeks.

**What stops it:**
- ✅ `audit_log` table and `writeAudit()`: who, what, when, linked to the
  request's reference. The database refuses any change, delete or emptying
  (a trigger), and secrets are removed from details before saving.
  ✅ Identity writes a line for every action: sign-up, codes sent and
  checked, log-in (and failures), two-step, log-out, password reset, PIN
  created, right, wrong, locked, two-step turned on, setup finished.
- 🔜 Alerts for: many failed log-ins, a large or unusual withdrawal,
  reconciliation differences, repeated route errors.
- ✅ Logs never hold passwords, PINs or codes: audit details are cleaned,
  emails are stored only as fingerprints, and error logs keep only the
  error's name and message, never the request body.

## A10 Mishandling of Exceptional Conditions (new in 2025)

**The attack:** making the system fail in a way that helps the attacker,
e.g. the provider times out and our code assumes "paid", or an error halfway
through leaves money moved but not recorded.

**What stops it:**
- ✅ **Fail closed:** when unsure, the answer is no. `secureRoute` turns any
  unexpected error into "Something went wrong" (its reference only in our
  logs and the answer, never on screen), never a success; a
  rate-limit counter that can't be reached refuses the try. 🔜 A payment
  timeout is never "paid".
- 🔜 Database transactions: all of a money change happens or none of it.
- 🔜 Pending payments and withdrawals checked again by a job until they end.
- 🔜 One error handler (`secureRoute`) for every route, so none leaks
  details or crashes in a strange state.

---

## Other protections a money app needs

- **CSRF** (a fake site making your browser send a request): SameSite
  cookies, plus ✅ `secureRoute` refuses any change whose `Origin` header
  isn't our own site.
- **Clickjacking:** ✅ `X-Frame-Options: DENY` and `frame-ancestors 'none'`.
- **Least privilege:** each person and each key gets only the access its
  job needs.
- **Backups:** Supabase daily backups plus point-in-time recovery, and a
  restore **tested** regularly.
- **Independent testing:** a penetration test by an outside firm before
  launch, and every year after.

## How it is built: the guards in the code (for developers)

> **In simple words:** the list above says *what* protects us. This section
> says *where it lives in the code* and *how we know it works*, so any
> developer can find, change or test each guard.

### The path of every request

```
 phone ──HTTPS──▶ src/proxy.ts            refreshes the login cookie (session-only if "Remember me" is off)
               ─▶ src/app/api/…/route.ts  one line: export const POST = someRoute
               ─▶ secureRoute()           src/server/platform/http/secureRoute.ts
                    1. same site?             (CSRF)                        A01
                    2. JSON, ≤16 KB, zod      (input)                       A05
                    3. logged in?             (Supabase getUser)            A07
                    4. two-step? (default on) (AAL2 or a remembered device) A07
                    5. PIN in last 5 min?     (only routes with recentPin)  A07
                    6. rate limit             (rate_limit_hit, fails closed) A07/A10
                    7. handle()               the module's service
                    8. any error → "Something went wrong" + logged reference, no-store A10/A02
               ─▶ module service           rules, then repository (RLS), then writeAudit()  A01/A09
               ─▶ Postgres                 RLS + column rights + server-only functions     A01
```

### Risk → guard → file → proof

| Risk | Guard | Where in the code | How we know it works |
|---|---|---|---|
| A01 | Row-level security, select-own policies, `revoke all`, column grants that leave out secrets | `supabase/migrations/2026122300000{1,2}_*.sql`, `20261225000003_*.sql` | `npm run check:rls`: 16/16 refused online (25 Dec 2026); pgTAP test written |
| A01 | Server-only database functions (`advance_account_step`, `record_wrong_pin`, `rate_limit_hit`) granted to `service_role` only | migrations 1 and 2 | `check:rls`: Kofi can't call any of them |
| A01 | Same-origin check on every change | `secureRoute.ts` | `secureRoute.test.ts`; a request from another site → refused |
| A01 | Forgot-PIN code must belong to the logged-in user | `identity.service.ts` `verifyPinResetCode` | code review + audit line `security.pin-reset-code-failed` |
| A02 | Settings check at start-up (demo in production, missing keys, secret in `NEXT_PUBLIC_`, device secret) | `src/server/platform/config/serverConfig.ts` | `serverConfig.test.ts` (12 tests) |
| A02 | Security headers, no `x-powered-by` | `next.config.ts` | browser response headers |
| A02 | `Cache-Control: no-store` on every API answer | `apiAnswer.ts` | `apiAnswer.test.ts`; checked by hand on `/api/me` |
| A04 | PIN hashing with Argon2id (19 MiB, 2 passes) | `identity.pinHash.ts` | `identity.test.ts` |
| A04 | HMAC-SHA256 sealed device cookie, constant-time compare | `platform/security/trustedDevice.ts`, `secretCompare.ts` | `trustedDevice.test.ts` (6 tests: forged, other user, expired, forgotten, no secret) |
| A04 | One-time passes stored as SHA-256 fingerprints | `identity.service.ts`, `secretCompare.ts` | `identity.test.ts` (`resetPinWithPass`) |
| A05 | zod schema for every body; size limit | `<module>.schema.ts`, `secureRoute.ts` | bad input → 400 (tests and by hand) |
| A06 | Abuse cases written before coding (stolen cookie, someone in the email, two tries at once) | build log, part 6 section A | the design changes recorded in part 6 |
| A07 | Two-step on by default; recent PIN; 5-try PIN lock in one database step; rate limits per IP, user and email fingerprint | `secureRoute.ts`, `secureRouteLive.ts`, `identity.routes.ts` (`LIMITS`), `identity.service.ts` (`CONTACT_LIMITS`) | `secureRoute.test.ts`, `identity.test.ts`; `check:rls` (tries can't be reset by users) |
| A07 | Session cookies: httpOnly, Secure, SameSite; session-only when "Remember me" is off | `src/server/db/sessionCookies.ts`, `supabaseClients.ts`, `proxy.ts` | `sessionCookies.test.ts` |
| A07 | Password reset can't become a login; logs out every device | `identity.service.ts` | code review; build log 23 Dec |
| A09 | Audit log that can't be edited or deleted; secrets removed from details | `platform/audit/auditLog.ts`, migration 1 (trigger) | `auditLog.test.ts`; `check:rls` (users can't read or write it) |
| A01 | Staff-only routes (roles + two-step) | `secureRoute.ts` option `staff`, `secureRouteLive.ts` `staffRoles` | `secureRoute.test.ts` (4 staff tests) |
| A01 | Staff pages: same rule, checked in each page, 404 for anyone else; not linked, noindex, no-referrer | `staffPage.ts`, `src/app/ops/`, `staffMayEnter` | `secureRoute.test.ts` (staffMayEnter); logged out → 404 (curl); ESLint rule |
| A09 | Staff roles given/removed with an audit line | `scripts/staff-role.mjs` | code review; live run 25 Dec 2026 |
| A01 | Customer and staff accounts kept apart; roles only for staff accounts | migration 8, `secureRoute.ts` option `audience`, `identity.service.ts` (both log-ins) | `secureRoute.test.ts` (8 new tests); `check:rls` 42/42 (6 new); live run: staff → customer route 403, each log-in refuses the other kind |
| A07 | Staff: code every log-in, no remembered device, 15-minute idle end on the server | migration 8 (`staff_activity`), `secureRouteLive.ts`, `StaffSessionBar.tsx` | `secureRoute.test.ts`; live run: ended session → 401 and back to `/ops/login` |
| A01 | KYC tables: own rows, limited columns; private buckets; 60-second staff links | migration 4, `kyc.repository.ts` | `check:rls`: 32/32 online, incl. 17 KYC and storage checks |
| A05 | Photo uploads checked after login, by size and real type | `secureRoute.ts` option `photo`, `imageCheck.ts` | `secureRoute.test.ts` (6 photo tests), `imageCheck.test.ts` |
| A06 | Risk score and "photos done" worked out on the server; selfie compared with the stored ID photo | `kyc.rules.ts`, `kyc.service.ts` | `kyc.test.ts` |
| A01 | The KYC step order (profile before the ID check) enforced by the server and the database; part-way sign-ups can't skip a step | `accountProgress.ts`, `kyc.rules.ts`, migration 7 | `accountProgress.test.ts` (order matches the migration; nobody moves past an undone step), `kyc.test.ts`; demo and live mode checked in the browser (live: jumping to the ID check or the PIN early → 403) |
| A01 | Smile ID data server-only; camera session single-use and tied to the customer's check | migration 6, `kyc.verification.ts`, `kyc.repository.ts` `claimProviderSession` | `check:rls` 36/36 online (25 Dec 2026); code review |
| A02 | Smile ID switched on only with complete, safe settings (https callback, production refuses the sandbox); API key server-only | `serverConfig.ts` `parseSmileId` | `serverConfig.test.ts` (4 Smile ID tests) |
| A05 | Captured selfie package: exact fields and headers only, sizes, hex seal, 6–8 frames; big body read after login | `kyc.schema.ts` `capturedJobInput`, `secureRoute.ts` option `maxBodyBytes` | `kyc.smileid.test.ts`, `secureRoute.test.ts` (6 tests) |
| A06 | Live camera only with Smile ID on; facts bound into the token on the server | `kyc.service.ts` `addSelfie`, `kyc.smileid.ts` `mintSessionToken` | `kyc.smileid.test.ts` |
| A08 | Smile ID webhook: signature, age, verdict from Smile ID's status API, once per job + verdict | `kyc.smileid.ts` `isGenuineWebhook`, `fetchJobVerdict`; `kyc.verification.ts`; `webhook_events` | `kyc.smileid.test.ts` (signature, replay, bad job ids) |
| A10 | Smile ID calls time out after 10 s; a refused package uses the session up and asks for a new selfie; unknown verdicts refused | `kyc.provider.ts` `smileFetch`, `kyc.verification.ts` | `kyc.smileid.test.ts` |
| A10 | Fail closed: no secret key → 503; counter unreachable → refuse; unknown two-step level → weakest; bad cookie → not remembered | `rateLimit.ts`, `secureRouteLive.ts`, `trustedDevice.ts` | tests; by hand: routes without the key answered 503 |

### The backend developer's rule for every build step (25 Dec 2026)

1. **Before coding:** name which of the ten risks the step touches, A01 first.
2. **While coding:** build the guards as you go (`secureRoute` options, RLS,
   input limits, audit lines, fail closed), not "later".
3. **Before committing:** tick the checklist below and update the ✅/🔜 marks
   on this page.
4. **In the build log:** say in simple words which risks were handled and how.

Problems found on the way go in [part 6](6-challenges-and-fixes.md).

## The checklist before any feature ships

1. Does every route use `secureRoute`, with a zod schema and a rate limit?
2. Does every new table have RLS on, and a test that another user can't read it?
3. Does the server decide every amount, fee and phone number?
4. Is every money change one database transaction, written to the ledger and the audit log?
5. Can a repeated request or webhook do harm? (It must not.)
6. What happens on timeout or error? (It must fail closed.)
7. Are secrets server-only? Is nothing sensitive in logs?
8. Are the docs and [build-log.md](build-log.md) updated?
