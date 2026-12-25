# Part 5: How the backend code is organised

> **In simple words:** the backend is one house with many rooms. Payments
> is one room, withdrawals another, accounts another. Each room has one front
> door (the functions other rooms may use), and nobody climbs in through the
> windows (reaching into another room's files). One house is easy to run with
> a small team. If one room gets very busy one day, it can move into its own
> building without rebuilding the others.

**Status:** build steps 1 and 2 are **done**. The ten module folders exist
(each with a `README.md`), `platform/` and `db/` are written and tested, the
ESLint border rules are on, and `.github/CODEOWNERS` names the owners.
`identity` is the first module filled in (5.9); `kyc` is next (build step 3).

---

## 5.1 One app with strict borders (a modular monolith)

- **Monolith** = one codebase, deployed as one app.
- **Modular** = split inside into **modules** with strict borders.

This is how most strong fintechs start. The alternative, **microservices**
(many small apps that call each other over the network), means many servers,
many deploys and many ways to fail. For a small team that is how control is
lost. A module with one clean front door can become its own service later,
when a team or the traffic needs it.

---

## 5.2 The modules (the rooms)

Each module matches a part of the business, so that later each one can
belong to a team.

| Module | Owns | Future team |
|---|---|---|
| `identity` | sign-up, log-in, sessions, PIN, two-step, devices | Security |
| `kyc` | ID checks, selfies, investor profile, terms acceptances | Compliance |
| `products` | the portfolios, their rates and rules | Investments |
| `ledger` | every money movement, and balances | Finance |
| `payments` | Mobile Money in: provider calls and webhooks | Payments |
| `withdrawals` | requests, approvals, payouts | Payments |
| `returns` | calculating and paying returns each period | Investments |
| `documents` | statements, letters, verification numbers | Operations |
| `engagement` | notifications, referrals, support messages | Customer |
| `ops` | staff roles, maker-checker approvals | Operations |

### The most important border

**Only `ledger` may write money.** `payments`, `withdrawals` and `returns`
never change a balance themselves. They ask the ledger to "post this
movement", and the ledger checks that it balances before saving it. Money
can move in exactly one place, through one tested door.

---

## 5.3 Inside a module: the same layers every time

```
src/server/modules/withdrawals/
├── README.md                   what this module does, in plain English, and who owns it
├── withdrawals.routes.ts       ① the door from the internet: reads the request, calls the service
├── withdrawals.schema.ts       ② what valid input looks like (zod)
├── withdrawals.service.ts      ③ the business steps, in order
├── withdrawals.rules.ts        ④ pure rules: fee, kind, limits. No database, no network
├── withdrawals.repository.ts   ⑤ the ONLY file in this module that talks to the database
├── withdrawals.test.ts         tests, beside the code
└── index.ts                    the front door: the only things other modules may use
```

| Layer | Its one job | It must never |
|---|---|---|
| routes | turn a web request into a call to the service, and the result back into a web answer | contain business rules |
| schema | describe valid input | trust anything the phone sends |
| service | run the steps in the right order, inside one database transaction | write SQL itself |
| rules | answer pure questions ("what's the fee on GH₵ 500 express?") | touch the database or the network |
| repository | read and write this module's tables | contain business rules |

**Why layers:** each file has one job, so a beginner knows where to look.
"How is the fee worked out?" → `rules.ts`. "What's saved?" →
`repository.ts`. Rules have no database in them, so their tests run in a
split second and the money maths can't quietly break.

**Shared rules with the frontend:** where the frontend already has a rule
(`withdrawalModel.ts`, `investmentPackages.ts`, `packagePolicy.ts`), the
backend module **imports the same file** rather than copying it, so the
screen and the server can never disagree.

---

## 5.4 The whole server folder

```
src/
├── app/api/…             thin route files: each one just points to a module's routes
└── server/               ⚠️ server-only: every file starts with  import "server-only"
    ├── modules/          the rooms (5.2)
    ├── platform/         shared building parts every module uses
    │   ├── http/         secureRoute, error answers, request ids
    │   ├── security/     session guard, recent-PIN check, rate limits
    │   ├── audit/        the audit log
    │   └── config/       reads and checks environment variables at start-up
    ├── providers/        outside companies, each behind OUR interface (from step 2)
    │   ├── payments/     PaymentProvider + hubtel.ts or paystack.ts
    │   ├── sms/          SmsProvider + one file per provider
    │   └── email/        EmailProvider + one file per provider
    ├── db/               supabaseClients.ts: supabaseAsUser() and supabaseAsServer()
    └── testing/          helpers used only by tests
supabase/
└── migrations/           every table change, one dated SQL file each
docs/decisions/           short records of big choices and why (5.7)
```

**Providers behind our own interface:** the rest of the app calls
`paymentProvider.charge({ phone, amount })`, never Hubtel's or Paystack's own
code. Switching provider, or adding one for another country, means writing
one new file. Nothing else changes.

---

## 5.5 One request, walked through

Kofi withdraws GH₵ 500 (express):

```
app/api/withdrawals/route.ts
   └─▶ withdrawals.routes.ts
          └─▶ secureRoute (platform/http)
                 ├─ guard: logged in, two-step done, PIN in the last 5 min
                 ├─ schema: amount is a positive number, network is valid
                 └─ rate limit: at most 5 requests an hour
          └─▶ withdrawals.service.ts   (one database transaction)
                 ├─ products:  which portfolio does Kofi hold?          → InvestWise
                 ├─ rules:     kind and fee now?                        → express, GH₵ 5
                 ├─ ledger:    hold GH₵ 505 on Kofi · InvestWise         → done
                 ├─ repository: save request WD48291736 as "requested"
                 └─ audit:     "withdrawal.requested WD48291736 GH₵ 500"
   ◀── { ok: true, withdrawal }    (the shape the screen already uses)
```

If any step says no, the transaction is undone: no money is held and no
request is saved.

---

## 5.6 How we write comments

1. **Every file starts with a comment** saying what it's for, how it fits in,
   and what it must never do. The frontend already does this; the backend
   does the same.
2. **Comments explain why, not what.**
   - Bad: `// add fee`
   - Good: `// The fee goes on top (CEO rule, Oct 2026): they receive exactly what they asked for.`
3. **Every rule names its source:** the CEO's document, a law, or an OWASP item.
4. **No magic numbers.** `EXPRESS_FEE_PERCENT = 1` with a comment, never a bare `0.01`.
5. **Names say what things are:** `holdFundsForWithdrawal`, not `process2` or `handleData`.
6. **Every module has a `README.md`** in plain English: what it does, its
   front door, its tables, its owner.

An example of a file opening:

```ts
import "server-only";

/**
 * Withdrawal rules: pure questions about a withdrawal, answered without the
 * database. Which kind is it right now (pre-investment, standard, express)?
 * What is the fee? What is the most they can take?
 *
 * Uses the same rules as the screens (features/withdraw/withdrawalModel.ts),
 * so the app and the server can never disagree.
 *
 * Must never: read or write the database, or call a provider. That belongs
 * in withdrawals.service.ts.
 */
```

---

## 5.7 How it grows with teams

| Practice | What it is | Why |
|---|---|---|
| **Owners** | Each module's `README.md` names its owner; GitHub's `CODEOWNERS` file makes their review required | A change to `ledger` can't go in without Finance seeing it |
| **Borders checked by tools** | An ESLint rule refuses any import that skips a module's `index.ts` | Borders hold even when people forget |
| **Decision records** | Short files in `docs/decisions/`: "Why Supabase", "Why pesewas" | A new developer in 5 years can read why, not only what |
| **Migrations only** | The database changes only through reviewed SQL files in `supabase/migrations/` | Every copy of the database matches, and every change has a history |
| **Tests at the borders** | Rules tests; "another user can't read this" tests; "a webhook sent twice credits once" tests | The most dangerous mistakes are caught before they ship |
| **Split when needed** | A busy module, with one front door already, can become its own service | Growth without a rewrite |

---

## 5.8 Build step 1: what exists now

| File | What it does |
|---|---|
| `src/server/platform/config/serverConfig.ts` | Reads and checks the settings; production refuses to start with demo mode on |
| `src/instrumentation.ts` | Runs that check once when the server starts |
| `src/server/platform/http/apiAnswer.ts` | The `{ ok, … }` answer shapes, `ExpectedProblem`, the shared messages, references like `K7Q2M9XD` |
| `src/server/platform/http/secureRoute.ts` | The checks every route runs (same site, input, login, rate limit, errors) |
| `src/server/platform/http/secureRouteLive.ts` | The same, connected to Supabase: routes import this one |
| `src/server/platform/security/rateLimit.ts` | Counts tries through the `rate_limit_hit` database function |
| `src/server/platform/audit/auditLog.ts` | Writes audit lines, removing anything that looks like a secret |
| `src/server/db/supabaseClients.ts` | `supabaseAsUser()` (RLS applies) and `supabaseAsServer()` (secret key) |
| `src/proxy.ts` | Keeps the login cookie fresh |
| `src/app/api/health/route.ts` | `GET /api/health`: "is the server up?" |
| `supabase/migrations/20261223000001_foundations.sql` | The `audit_log` and `rate_limit_counters` tables |
| `eslint.config.mjs` | The border rules (screens ↛ server, front doors only, no climbing out) |
| `.github/CODEOWNERS` | Who reviews which folder |
| `*.test.ts` beside each platform file, `vitest.config.mts` | 31 tests, run with `npm test` |

---

## 5.9 Build step 2: the first room, `identity`

| File | What it does |
|---|---|
| `src/server/modules/identity/identity.routes.ts` | 20 routes, each a `secureRoute` with its own rate limit |
| `src/server/modules/identity/identity.schema.ts` | Valid input; reuses `authValidation.ts` so the password rules match the screens |
| `src/server/modules/identity/identity.service.ts` | Sign-up, codes, log-in, two-step, log-out, password reset, PIN, finish setup |
| `src/server/modules/identity/identity.rules.ts` | Pure rules; reuses `pinValidation.ts` and `accountProgress.ts` |
| `src/server/modules/identity/identity.pinHash.ts` | Argon2id hashing |
| `src/server/modules/identity/identity.repository.ts` | The only file that talks to Supabase |
| `src/server/modules/identity/index.ts` | The front door |
| `src/app/api/auth/…`, `src/app/api/security/…`, `src/app/api/account/…` | Thin route files, one line each |
| `src/server/db/sessionCookies.ts` | "Remember me": the login cookie ends with the browser when it isn't ticked |
| `src/lib/apiClient.ts` | How the `…Service.ts` files call our API when demo mode is off |
| `supabase/migrations/20261223000002_identity.sql` | `profiles`, `security_settings` and their functions |
| `supabase/tests/identity_rls.test.sql` | The privacy test: Kofi can't read Ama's rows (needs Docker) |
| `scripts/check-rls.mjs` (`npm run check:rls`) | The same promise checked from outside, without Docker |
| `src/server/platform/security/trustedDevice.ts` | "Remember this device": seals and reads the 30-day cookie |
| `src/server/platform/security/secretCompare.ts` | Constant-time comparison and SHA-256 fingerprints |
| `src/features/auth/liveAccount.ts` | Who is logged in, from `GET /api/me`, when demo mode is off |
| `supabase/migrations/20261225000003_devices_and_pin_reset.sql` | "Forget devices" time and the Forgot-PIN pass (server-only columns) |

**How the screens connect:** each `…Service.ts` function keeps its demo
branch exactly as it was. Below it, the live branch calls the API through
`postToApi`, and the answer has the shape the screen already expects.
Demo mode on → nothing changes. Demo mode off → the real server.

**Who is logged in:** `useCurrentAccount` reads the demo store in demo mode,
and `GET /api/me` (through `liveAccount.ts`) when demo mode is off. Since
step 3 it includes name, phone, picture, risk level and "onboarding
finished"; username, fingerprint unlock and the chosen package come later.

## 5.10 Build step 3: the second room, `kyc`

| File | What it does |
|---|---|
| `src/server/modules/kyc/` | The module: routes, schema, rules, service, repository, provider adapter, tests, README |
| `src/app/api/kyc/…`, `/api/profile`, `/api/investor-profile`, `/api/me`, `/api/ops/kyc/…` | Thin route files |
| `src/server/platform/http/secureRoute.ts` | New options: `photo` (checked uploads) and `staff` (roles + two-step) |
| `src/server/platform/security/imageCheck.ts` | A photo's real type from its first bytes |
| `src/lib/shrinkPhoto.ts` | Shrinks photos on the phone before upload |
| `src/lib/apiClient.ts` | Now also `putToApi` and `sendFormToApi` (photo forms), and passes `field` back |
| `supabase/migrations/20261225000004_kyc.sql` | KYC tables, review function, private buckets |
| `supabase/migrations/20261225000005_server_access.sql` | What our server's key may do on each table |

**Why `/api/me` moved to `kyc`:** it now shows the profile too. `kyc`
already depends on `identity` (the step), so `kyc` answers `/api/me` by
combining `identity.readMyAccount` with its own details. If `identity`
imported `kyc`, the two rooms would depend on each other, which the border
rules are there to prevent.

Each step updates these docs and the [build log](build-log.md), and is
pushed to GitHub.
