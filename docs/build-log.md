# Build log

> **In simple words:** a dated diary of the backend work. Each entry says
> what changed, why, and how it was checked, so anyone can follow the history.

Newest first. One entry per change.

---

## 23 Dec 2026: build step 2, accounts (the `identity` module)

- **What:**
  - **Migration 1 applied** to the online project FEENICKS1LTD, after the
    founder read it and said yes (dry run first, then `migration list` showed
    it on both sides).
  - **Migration 2** (`20261223000002_identity.sql`), **applied online** after
    the founder's yes (dry run first, `migration list` shows it on both
    sides): `profiles` (the
    account's step) and `security_settings` (PIN hash, tries, lock, last PIN
    time, two-step method), made for each new user by a trigger. RLS on;
    users read only their own row and never the PIN hash; only the server
    writes. `advance_account_step` (forward only) and `record_wrong_pin`
    (count and lock in one step).
  - **The `identity` module:** 14 routes for sign-up, email code, log-in,
    two-step with an authenticator app (Supabase MFA, AAL1 → AAL2), log-out,
    password reset, create and enter PIN, authenticator setup, finish setup.
    Each has a rate limit (per IP, and per email address for log-in and codes)
    and writes an audit line.
  - **PIN:** Argon2id hash (`@node-rs/argon2`, OWASP settings), locked on the
    server after 5 wrong tries in a row, and "PIN entered in the last 5
    minutes" saved for money actions.
  - **`secureRoute`:** two-step (AAL2) is now checked **by default** on every
    logged-in route; `recentPin: true` asks for the PIN in the last 5 minutes.
  - **"Remember me"** for the login cookie (`sessionCookies.ts`, also in the proxy).
  - **The screens' services** (`authService`, `passwordResetService`, the PIN,
    authenticator and finish-setup parts of `securityService`) call the API
    when demo mode is off, through `src/lib/apiClient.ts`. Demo branches unchanged.
  - Email codes: 4 boxes in demo, 6 with demo mode off (Supabase can't send 4).
    Open question 13.
  - Defaults written in part 4: email stays the main login, Supabase's own
    mailer for codes, SMS stays demo-only until a provider is chosen.
- **Why:** nothing else works without real users, and every later money
  route stands on the two-step and PIN checks.
- **Design changed:** none in demo mode. With demo mode off only: the email
  code has 6 boxes, and SMS features say "not available yet".
- **Checked:**
  - `npm test`: 59 tests passed in 6 files (rules, input checks, Argon2id,
    the 5-try lock, the new `secureRoute` options, "Remember me").
  - `npm run lint`, `npm run typecheck`, `npm run build`: clean, with the
    14 new routes.
  - In the browser at localhost:3000 (demo mode): log-in and sign-up look as
    before, sign-up → 4-box code → Log in works, no console errors.
  - The live routes, called by hand: bad input → 400, not logged in → 401,
    and without the secret key → 503 "not available yet" (fails closed).
- **Problems met:** the first `db push` was refused by the CLI because it
  can't ask "Y/n" when run by an agent. It was run again with `--yes` after
  the founder's yes.
- **Not done yet:**
  - The privacy test `supabase/tests/identity_rls.test.sql` is written but
    **not run yet**: `npx supabase test db --remote` needs Docker Desktop,
    which couldn't start today. Run it before demo mode is turned off.
  - The Supabase dashboard settings (part 2, 2.19): email templates showing
    the code, 10-minute codes, authenticator on, our own email sender, and
    `SUPABASE_SECRET_KEY` in `.env.local`. Until then live mode can't be
    tried end to end.
  - `useCurrentAccount` still reads the demo store, so with demo mode off the
    logged-in screens can't open yet (needs `GET /api/me`).
  - SMS, Forgot PIN, fingerprint and devices.
- **Next:** `GET /api/me` and the founder's answers to questions 13 to 15,
  then build step 3, KYC.

---

## 23 Dec 2026: build step 1, foundations (the empty house)

- **What:**
  - **Settings check** (`serverConfig.ts`, run at start-up by `instrumentation.ts`):
    reads `APP_ENV`; production refuses to start with demo mode on, missing
    keys, or a secret key in a public variable.
  - **`secureRoute`**: same-site (CSRF) check, JSON body of at most 16 KB checked
    by zod, login check through Supabase `getUser()`, rate limits, and errors
    turned into plain messages with a reference.
  - **Audit log writer** that removes secrets from details.
  - **Rate limit** through a Postgres function.
  - **Supabase clients:** as the user (RLS applies) and as the server (secret key).
  - **`proxy.ts`:** refreshes the session cookie only.
  - **`/api/health`.**
  - **First migration:** `audit_log`, add-only, enforced by triggers; and
    `rate_limit_counters` with `rate_limit_hit` and `rate_limit_clean_up`.
    RLS is on with no policies, and rights are taken away from `anon` and
    `authenticated`.
  - **Ten module folders** with READMEs, the **ESLint border rules**, and
    `.github/CODEOWNERS`.
- **Setup done today:**
  - Project moved to `C:\dev\NICHOLAS-COMPANY-FEENICKS1`, outside OneDrive.
  - `supabase init`, `supabase login` and `supabase link` to `ajkdfxmsqatcpiplfquv`.
  - Packages added: `@supabase/supabase-js`, `@supabase/ssr`, `server-only`
    and `vitest`. `@types/node` moved from 20 to 22, which vitest 5 needs
    (the computer runs Node.js 24).
- **Why:** every later feature stands on these checks. They are written
  once, so no route can forget one.
- **Design changed:** none. No screen, style or wording was touched.
- **Checked:**
  - `npm test`: 31 tests passed in 4 files.
  - `npm run lint` and `npm run typecheck`: clean.
  - `npm run build`: passed, with the proxy included.
  - Border rules: three deliberately wrong imports were all refused, and the
    test files were then deleted.
  - In the browser at localhost:3100: the splash and welcome screens look as
    before, with no console errors. `/api/health` answers
    `{"ok":true,"status":"up","backend":"not-configured"}`; it shows
    "not-configured" because the env file with the keys isn't made yet.
- **Problems met:**
  - The network kept dropping big downloads (`ECONNRESET`). Fixed with retries
    and a shallow clone.
  - vitest 5 refused `@types/node` 20 (`ERESOLVE`). Fixed by moving to 22, not
    by forcing the install.
- **Not done yet:** the migration is written but **not applied** to Supabase.
  (Applied in build step 2, above.)
- **Next:** build step 2, `identity` (sign-up, log-in, two-step, PIN), plus
  the AAL2 and recent-PIN options in `secureRoute`.

---

## 23 Dec 2026: part 5, how the backend code is organised

- **What:** added [5-code-organisation.md](5-code-organisation.md): a modular
  monolith with ten modules, the same five layers in each, the rule that
  only `ledger` writes money, comment rules, owners and `CODEOWNERS`, the
  ESLint border rule and decision records. Part 2 (2.5, 2.17) now points to
  it; six words added to the word list.
- **Why:** the code must stay understandable to a beginner and grow with
  the company into several teams.
- **Code changed:** none.
- **Next:** build step 1, the empty house (folders, `platform/`, Supabase
  clients, first migration, border rule).

---

## 23 Dec 2026: the docs folder

- **What:** created `docs/` with start-here, the frontend guide, the backend
  architecture, the OWASP security guide, decisions and the word list.
- **Why:** the founder must understand and explain every part of the
  architecture; every later change updates these docs in the same commit.
- **Code changed:** none. No screens, styles or wording touched.
- **Checked:** facts in part 1 read from the code (`investmentPackages.ts`,
  `withdrawalModel.ts`, `paymentModel.ts`, `appLock.ts`, `referralService.ts`,
  `accountProgress.ts`, `next.config.ts`).
- **Next:** answers to the open questions in [4-decisions.md](4-decisions.md),
  then build step 1 (foundations).
