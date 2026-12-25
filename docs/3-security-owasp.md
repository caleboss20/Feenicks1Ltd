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
- 🔜 Staff routes check the staff role, and money needs maker-checker (two
  different people).
- 🔜 IDs in URLs are random (`WD48291736`), but we never rely on that alone.
- 🔜 Tests that try to read another user's data and must fail. Two ways,
  neither run yet: `npm run check:rls` (no Docker: two throwaway users log in
  with the public key and try 16 forbidden things; needs `SUPABASE_SECRET_KEY`
  in `.env.local`), and the pgTAP test, which needs Docker:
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
  values) and refuses bodies over 16 KB or that aren't JSON. 🔜 Each route's
  own schema as routes are built.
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
- 🔜 Webhook signatures checked; payment status confirmed with the provider
  directly; each provider reference processed only once (part 2, 2.9).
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
  unexpected error into "Something went wrong (ref …)", never a success; a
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

## The checklist before any feature ships

1. Does every route use `secureRoute`, with a zod schema and a rate limit?
2. Does every new table have RLS on, and a test that another user can't read it?
3. Does the server decide every amount, fee and phone number?
4. Is every money change one database transaction, written to the ledger and the audit log?
5. Can a repeated request or webhook do harm? (It must not.)
6. What happens on timeout or error? (It must fail closed.)
7. Are secrets server-only? Is nothing sensitive in logs?
8. Are the docs and [build-log.md](build-log.md) updated?
