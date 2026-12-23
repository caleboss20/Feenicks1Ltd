# Build log

> **In simple words:** a dated diary of the backend work. Each entry says
> what changed, why, and how it was checked, so anyone can follow the history.

Newest first. One entry per change.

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
  The founder reads it, then runs `npx supabase db push`.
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
