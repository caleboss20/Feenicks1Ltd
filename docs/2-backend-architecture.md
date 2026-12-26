# Part 2: The backend architecture

> **In simple words:** the backend is the part of Feenicks1 that runs on our
> server, not on the phone. It holds the accounts and the money records, checks
> every rule, and talks to the banks, Mobile Money and SMS. The phone can be
> changed by its owner, so **the phone is never trusted**. The server decides.

**Status:** build step 1 (foundations) is **done** and its migration is
applied online. Build step 2 (accounts, the `identity` module) is **built**:
sign-up, email code, log-in, two-step with an authenticator app, log-out,
password reset, the PIN, Forgot PIN, remembered devices, `GET /api/me` and
the account's step (2.3, 2.19). Everything else
is planned. Each section
is marked as it gets built (see [build-log.md](build-log.md)).

**Decided:** Supabase. Everything else here is the recommended plan; open
choices are in [4-decisions.md](4-decisions.md).

---

## 2.1 The pieces, and why each one

| Piece | What it is (simple words) | Why we use it |
|---|---|---|
| **Next.js API routes** (`src/app/api/...`) | Small server functions that answer the app, like `POST /api/withdrawals` | Same project and same language as the frontend, deployed together on Vercel. No second server to run |
| **Supabase Postgres** | The database: tables of accounts, transactions and so on | Postgres is the most trusted open database for money; Supabase hosts it, backs it up and adds row-level security |
| **Supabase Auth** | The login system: passwords, email codes, sessions, two-step login | Writing your own login system is a classic way to get hacked. Supabase's is tested by thousands of companies |
| **Supabase Storage** | A private file store for Ghana Card photos and selfies | Files need their own safe place, not the database; private buckets give access only to the server |
| **Payment provider** (Paystack or Hubtel) | The company that actually moves MoMo money in and out | We are not allowed (or able) to touch the MoMo networks directly. A licensed provider does it |
| **SMS and email providers** | Send the codes and alerts | Reliable delivery in Ghana; Supabase's built-in email is for testing only |
| **Vercel** | Where the app and API routes run | Already hosts the frontend |

**What we chose not to use, and why:**
- **A separate backend server** (Express, Java, Go): more to host, secure
  and pay for, and two codebases to keep in step. Next.js API routes do the job.
- **Firebase** (used in the older Feenick1 app): its database (Firestore) has
  no real transactions across many records like Postgres does, and money
  needs "all or nothing".
- **Our own password code**: too risky for a money app.

---

## 2.2 The journey of one request

> **In simple words:** when someone taps "Withdraw", the request passes a
> row of checkpoints. If any one says no, it stops there and nothing changes.

```
Phone taps "Withdraw GH₵ 500"
   │  HTTPS (encrypted)
   ▼
① proxy.ts         refresh the login cookie; logged-out user → /login
   ▼
② API route        POST /api/withdrawals
   ▼
③ Guard            who is this? account active? two-step done? PIN entered in the last 5 min?
   ▼
④ Check input      zod: amount is a number, > 0, at most 2 decimals; network is MTN/Telecel/AT
   ▼
⑤ Rate limit       not more than N withdrawal requests per hour for this person
   ▼
⑥ Rules            the same withdrawal rules as the screens (withdrawalModel.ts), run again here
   ▼
⑦ Database         one transaction: create the request + hold the money in the ledger
   ▼
⑧ Audit log        "user 123 requested WD48291736 for GH₵ 500 from device X at 10:42"
   ▼
⑨ Answer           { ok: true, withdrawal } — the same shape the screen already expects
```

**When it fails:** each step answers `{ ok: false, message }` with a calm,
plain message, and the screen shows it as it does today. Nothing is half
done, because step ⑦ is all-or-nothing.

---

## 2.3 Authentication: "who are you?"

> **In simple words:** authentication is proving that the person is the
> account owner. We use four locks, each stronger: password, email code,
> two-step code, and the PIN.

### Sessions and cookies

- After a correct log-in, Supabase gives a **session**: a pass that says
  "this browser belongs to user 123 until a set time".
- The pass is kept in an **httpOnly cookie**: the browser sends it with
  every request, but JavaScript on the page **cannot read it**. So if a bad
  script ever got onto the page, it still couldn't steal the login.
- Also set: `Secure` (HTTPS only) and `SameSite=Lax` (other websites can't
  make the browser send it with their forms, which blocks **CSRF**).
- The package `@supabase/ssr` creates and refreshes these cookies in Next.js.
- **Remember me** ticked → the cookie lasts 30 days; not ticked → it ends
  when the browser closes.

### The steps of logging in

✅ **Built** (`src/server/modules/identity`). Each route is a `secureRoute`
with its own rate limit, and writes an audit line.

| Screen | Server endpoint | What happens |
|---|---|---|
| Sign up | `POST /api/auth/sign-up` | Supabase creates the user and stores a **hash** of the password; emails a 6-digit code. A trigger makes the user's `profiles` and `security_settings` rows. Same answer if the email already has an account |
| Resend code | `POST /api/auth/verify-email/send` | Supabase emails a new code. Same answer whatever the email |
| Verify email | `POST /api/auth/verify-email` | Checks the code; the user is logged in and the account moves to `kyc-investment-goals` |
| Log in | `POST /api/auth/login` | Checks the password. Same message for every failure. 5 tries per email in 15 minutes |
| Two-step | `POST /api/auth/login/verify` | Only for 2FA users: checks the authenticator code (Supabase MFA); the session becomes AAL2 |
| Log out | `POST /api/auth/logout` | Ends the session in Supabase and deletes the cookie |
| Forgot password | `POST /api/auth/password-reset/request`, `/verify`, `/complete` | Email code → a 10-minute reset pass in an httpOnly cookie → new password saved, **logged out on every device** |
| Create PIN | `POST /api/security/pin` | Checks the PIN rules again; keeps only an Argon2id hash; step → `two-factor` |
| Enter PIN | `POST /api/security/pin/verify` | Right → "PIN entered now". Wrong 5 times in a row → locked |
| Authenticator | `POST /api/security/two-factor/authenticator/start`, `/confirm` | Supabase makes the secret (QR code); a right code turns two-step on; step → `complete`. Needs the PIN in the last 5 minutes |
| Finish setup | `POST /api/account/setup-complete` | Two-step skipped: step → `complete` |
| Who is logged in | `GET /api/me` | The person's own email, step, two-step method and PIN state. Nothing secret. The screens' `useCurrentAccount` uses it when demo mode is off |
| Auto-lock | `POST /api/security/lock` | The PIN must be entered again; money actions stop until it is |
| Forgot PIN | `POST /api/security/pin/reset/request`, `/verify`, `POST /api/security/pin/reset` | Email code to the account's own address → a 10-minute one-time pass → new PIN, unlocked, tries back to 0 |
| Sign out of other devices | `POST /api/security/devices/forget` | Ends the other sessions in Supabase and forgets every remembered device |

SMS codes (two-step by text, reset by text) wait for an SMS provider; with
demo mode off they say "not available yet". Forgot PIN uses an email code
instead ([4-decisions.md](4-decisions.md)).

**Remember this device:** after a right two-step code with the box ticked,
the browser gets a sealed note (an HMAC-signed, httpOnly cookie, 30 days)
saying "this browser belongs to user 123". While it is good, log-in on that
browser skips the code, and `secureRoute` treats it as two-step done. It
stops working after 30 days, when the user signs out their other devices,
after a password reset, or if `TRUSTED_DEVICE_SECRET` is missing or changed
(`src/server/platform/security/trustedDevice.ts`).

**Remember me:** not ticked → a small marker cookie tells the server and
the proxy to write the login cookie without an expiry date, so it ends when
the browser closes (`src/server/db/sessionCookies.ts`).

**Why the password-reset session isn't a login:** Supabase's reset code
gives a session. If that became the browser's login cookie, a reset would
skip two-step. So the server checks the code with a client that keeps no
cookies, keeps the session in a 10-minute httpOnly cookie sent only to the
reset routes, uses it once to save the new password, then logs the account
out everywhere.

### Two-step login: AAL1 and AAL2

Supabase marks every session with an **assurance level**:

- **AAL1**: the password was right.
- **AAL2**: the password **and** a second factor (SMS or authenticator app) were right.

A user who turned on 2FA can't use the app until their session is AAL2.
Money actions check this on the server, so skipping the 2FA screen on the
phone doesn't help an attacker.

### The PIN (our own lock)

The 4-digit PIN is not part of Supabase. It is a second lock **on top of**
the login, for when the phone is unlocked and someone else picks it up.

- ✅ Stored in our `security_settings` table as a slow, salted
  **Argon2id** hash, never the 4 digits. Users can't read the hash, not even
  their own (a column right left out on purpose).
- ✅ Checked **on the server** (`POST /api/security/pin/verify`). 5 wrong
  tries in a row → locked, counted in one database step
  (`record_wrong_pin`). Reset only through a code (Forgot PIN, which waits
  for an SMS provider; question 15 in part 4).
- ✅ The server remembers **when the PIN was last entered**
  (`pin_verified_at`). `secureRoute({ recentPin: true })` requires it within
  the last 5 minutes: used now for adding an authenticator, and for every
  money action from step 4.

Why a slow hash? A 4-digit PIN has only 10,000 possibilities. A fast hash
could be guessed in a split second if the database ever leaked. A slow hash
plus the 5-try lock makes guessing useless.

### Fingerprint and Face ID (WebAuthn)

- The phone makes a **key pair**. The private key never leaves the phone.
  We store only the **public key**.
- To unlock, the server sends a random **challenge**; the phone signs it
  after the fingerprint; the server checks the signature with the public key.
- Library: `@simplewebauthn/server`.

**When it fails:** fingerprint not available → the user uses the PIN.
Lost phone → log in elsewhere and remove the old device in the Security centre.

---

## 2.4 The proxy (what used to be called middleware)

> **In simple words:** a doorman at the gate who looks at every visitor
> before any page opens. Next.js 16 renamed `middleware.ts` to `proxy.ts`;
> it sits in `src/`, exports a `proxy` function, and runs on the Node.js
> server. Next.js's own docs say it is for light checks, not full security.

✅ **Built** (`src/proxy.ts`). Today it has one job:

1. **Refresh the session cookie**, so people aren't logged out at random.
   Without Supabase keys, or when the visitor has no Supabase cookie, it
   does nothing.

Coming in build step 2, only once demo mode is off:

2. **Redirect** logged-out visitors from app pages (`/dashboard`,
   `/withdraw`…) to `/login`. Not before: in demo mode the session lives in
   the browser, where the proxy can't see it, so a redirect would lock demo
   users out.

⚠️ **The proxy is not the security.** A proxy can be misconfigured or
skipped. Every API route checks the user again itself (2.5). We never rely
on a single wall; this is called **defence in depth**.

---

## 2.5 The API route pattern (the same five steps everywhere)

> **In simple words:** every route is built from the same reusable parts,
> so no route can forget a check.

✅ **Built** (`src/server/platform/http/secureRoute.ts`, tested in
`secureRoute.test.ts`). Since build step 2 it also checks two-step (AAL2),
**on by default** for every logged-in route, and, when asked, a PIN entered
in the last 5 minutes. A sketch of what a money route will look like:

```ts
// src/app/api/withdrawals/route.ts
export const POST = secureRoute({
  name: "withdrawals.request",
  auth: "required", recentPin: true,                   // ③ guard (two-step is on by default)
  input: withdrawalRequestSchema,                      // ④ zod check
  rateLimit: { key: "withdrawal-request", max: 5, per: "1h" }, // ⑤
  async handle({ user, input, db, audit }) {
    const result = await requestWithdrawal(db, user.id, input); // ⑥⑦ rules + database
    await audit("withdrawal.requested", result);                // ⑧
    return result;                                              // ⑨ { ok, … }
  },
});
```

`secureRoute` is written **once**, in `src/server/platform/http/secureRoute.ts`, and
tested on its own. Routes import the live version from `secureRouteLive.ts`,
which plugs in Supabase. Its parts, in the order they run:

| Part | Job | When it says no |
|---|---|---|
| Same site | Changes (POST, PUT, PATCH, DELETE) must carry our own site in their `Origin` header. Blocks CSRF | 403 "This request didn't come from the Feenicks1 app" |
| Input check | Body must be JSON, at most 16 KB (`MAX_BODY_BYTES`), and match the zod schema | 400, 413 or 415 with a plain message |
| Guard | Reads the session from the cookie and asks Supabase to confirm it (`getUser`) | 401 "Please log in again" |
| Two-step | On by default when login is required: a user with two-step on must be at AAL2. Only `POST /api/auth/login/verify` says `twoStep: "not-checked"` | 401 "Please confirm it's you with your two-step code" |
| Recent PIN | `recentPin: true`: the PIN was entered in the last 5 minutes (`RECENT_PIN_SECONDS`) | 403 "Please enter your PIN" |
| Rate limit | Counts tries per user and/or per IP address in Postgres (`rate_limit_hit`) | 429 "Too many tries" |
| Error catch | Any surprise error → logged with a reference number, details never shown | 500 "Something went wrong" + the reference |

Every answer is sent with `Cache-Control: no-store`, so no browser or shared
cache keeps a copy of private data.

### How the settings check works

`src/server/platform/config/serverConfig.ts` runs once when the server
starts (from `src/instrumentation.ts`). It reads **`APP_ENV`**, which says
which copy of the app this is: `local`, `staging` or `production`. We don't
use `NODE_ENV` for this, because `NODE_ENV` is "production" for every built
copy, including the public demo on Vercel.

| Situation | What happens |
|---|---|
| `APP_ENV=production` with demo mode on | The server **refuses to start** |
| `APP_ENV=production` without the Supabase keys | Refuses to start |
| A secret key pasted into the public variable | Reported (and in production, refuses to start) |
| An unknown `APP_ENV` such as `prod` | Treated as production, the strictest choice |
| Local or staging with a problem | A warning in the terminal; the app keeps running |

Problem messages name the setting, never its value, so a key can't leak
into a log.

---

## 2.6 Authorization: "what are you allowed to do?"

> **In simple words:** knowing who you are isn't enough. Kofi may see
> Kofi's transactions, never Ama's. Staff can do only their own job.

### Row-level security (RLS)

A rule inside Postgres itself, on every table. For example:

```sql
-- a user can read only their own transactions
create policy "own rows" on transactions
  for select using (user_id = auth.uid());
```

Even if our code had a bug that asked for "all transactions", the database
would return only that user's rows.

### Who may write money tables

- Users can **read** their own money rows. They can **never write** them.
- Only our server writes, using the **service role key**: a master key that
  skips RLS. It lives only in server files that start with
  `import "server-only"`, so it can never be bundled into the phone's code.

### Staff roles

| Role | Can do |
|---|---|
| `customer` | Their own account only |
| `support` | Read customer details and support messages; can't move money |
| `kyc_reviewer` | Approve or reject ID checks |
| `finance_maker` | Prepare a payout or declare a period's rate |
| `finance_checker` | Approve what a **different** maker prepared |
| `admin` | Manage staff roles; every action logged |

**Maker-checker:** no single person can move money alone. The server refuses
if the checker is the same person as the maker.

---

## 2.7 The database (planned tables)

> **In simple words:** the database is a set of tables, like spreadsheets
> with strict rules. Each row is one thing (a user, a payment) and each
> column is one fact about it.

✅ Built so far:

- `supabase/migrations/20261223000001_foundations.sql` (applied online
  23 Dec 2026): `audit_log` (add-only: a trigger refuses every change or
  delete, and emptying the table) and `rate_limit_counters` with the
  `rate_limit_hit` function. Neither table can be read by app users at all:
  RLS is on with no policies, and only our server's secret key can use them.
- `supabase/migrations/20261223000002_identity.sql`: `profiles` (the
  account's step, the invite code used) and `security_settings` (PIN hash,
  PIN tries and lock, last PIN time, two-step method). One row of each is made
  by a trigger when Supabase creates a user. RLS on: a user may **read** only
  their own row, and never the PIN hash; nobody but our server may write.
  Two database functions do the delicate changes in one step:
  `advance_account_step` (only forward) and `record_wrong_pin`.
- `supabase/tests/identity_rls.test.sql`: proves Kofi can't read Ama's rows.

**How a migration reaches Supabase:** the agent shows the backend developer the file
in plain words and runs `npx supabase db push --remote --dry-run`. Only after
the backend developer says yes does it run `npx supabase db push --remote --yes`, then
`npx supabase migration list --remote` to confirm. (CLI v3 works on a local
database unless told `--remote`.)

The full plan, grouped by job:

| Group | Tables | Holds |
|---|---|---|
| People | `profiles`, `security_settings`, `devices`, `staff_roles` | name, phone, step reached; PIN hash, 2FA choice; signed-in devices; who is staff |
| Identity (KYC) | ✅ `customer_details`, `kyc_submissions`, `risk_profiles`, `staff_roles`; 🔜 `terms_acceptances` (step 4) | goals, name, phone, address; each ID check with its photo paths and staff decision; every risk questionnaire; who is staff. Built in step 3 (`src/server/modules/kyc/README.md`) |
| Products | `packages`, `package_rates` | the four portfolios (moved from code so rates change without an app release); each period's declared rate |
| Money | `ledger_accounts`, `ledger_entries`, `payments`, `withdrawals`, `returns` | the ledger (2.8); MoMo payments in; withdrawal requests; returns paid |
| Records | `statements`, `notifications`, `support_requests`, `referrals` | issued statements and letters with their numbers; alerts; messages; invites |
| Safety | `audit_log`, `rate_limits`, `idempotency_keys`, `webhook_events` | who did what; try counters; "already done" markers; every provider call received |

Rules for every table: RLS on, a `created_at` time, a `user_id` where it
belongs to a user, and **no deleting of money rows** (mistakes are fixed by
a new correcting row).

---

## 2.8 Money: the ledger

> **In simple words:** we never store "Kofi's balance = 500" as one number
> someone could edit. We store every movement, like a bank statement, and
> the balance is the total of the movements. Every movement is written twice
> (money leaves one place and arrives in another), so the books always balance.

### Pesewas, not cedis

Amounts are stored as **whole pesewas** (GH₵ 1.00 = 100 pesewas) in a
`bigint` column. Computers can't store some decimals exactly:
`0.1 + 0.2` gives `0.30000000000000004`. With whole numbers there is no
rounding error. GH₵ 1,500.75 is stored as `150075`.

### Double entry, with real numbers

Kofi pays GH₵ 1,500 into InvestWise by MTN MoMo:

| Entry | Account | Debit | Credit |
|---|---|---|---|
| 1 | MoMo clearing (money coming in from the provider) | 150000 | |
| 2 | Kofi · InvestWise | | 150000 |

A month later his GH₵ 52.50 return (from part 1) is paid:

| Entry | Account | Debit | Credit |
|---|---|---|---|
| 3 | Returns paid (company) | 5250 | |
| 4 | Kofi · InvestWise | | 5250 |

Kofi's balance = credits − debits on his account = 150000 + 5250 = **155250
pesewas = GH₵ 1,552.50**. Every movement's debits equal its credits; a
database check refuses any movement that doesn't balance.

### Why this matters

- An auditor can trace every cedi from MoMo to the investor and back.
- Each evening the total in the ledger is compared with the provider's and
  the custodian bank's statements (**reconciliation**). Any difference, even
  1 pesewa, raises an alert.
- Ready for the future: each amount also stores its **currency** (GHS now),
  and the ledger can hold **fund units** later if the company prices funds
  daily (NAV, see [words.md](words.md)).

---

## 2.9 Money in: a Mobile Money payment

```
1. Phone   POST /api/payments/momo { packageId, amount, network }
2. Server  checks rules → creates payment "pending" → asks the provider to charge
           the phone number ON THE ACCOUNT (never a number sent by the phone)
3. Phone   the network shows "Approve GH₵ 1,500?" → user enters their MoMo PIN
4. Provider → our webhook POST /api/webhooks/payments  "paid"
5. Server  checks the signature → asks the provider "is this really paid?" →
           writes the ledger entries → payment "approved" → notification
6. Phone   the waiting screen asks GET /api/payments/:id every 2 s and sees "approved"
```

**Webhook** = the provider calling our server. Three protections:

1. **Signature check:** the provider signs each call with a secret only it
   and we know. A faked "paid" has no valid signature and is rejected.
2. **Idempotency:** providers sometimes send the same call twice. We record
   each provider reference in `webhook_events`; the second time, nothing
   happens. So nobody is credited twice.
3. **Confirm directly:** before crediting, the server asks the provider's
   API for the payment's status itself.

**When it fails:** no webhook arrives → a job checks pending payments every
few minutes with the provider. The user is never charged twice: one pending
payment at a time (already the rule in `paymentService.ts`).

---

## 2.10 Money out: withdrawals

```
requested ──(staff check, or automatic under a limit)──▶ approved ──(provider pays)──▶ paid
     └──(user cancels before approval)──▶ cancelled        └──(fails)──▶ rejected + money back
```

1. The user asks; the server runs the same rules as the screen
   (`withdrawalModel.ts`): pre-investment, standard or express; the 1% fee.
2. The money is **held** in the ledger straight away, so it can't be
   withdrawn twice.
3. Approval: two different staff (maker and checker) for large amounts.
   Small amounts may be approved automatically (limit to be decided).
4. The provider pays the MoMo number **on the profile**. Its webhook marks
   it paid, with the same three protections as above.

---

## 2.11 Returns

1. Each period, a `finance_maker` enters the period's rate for each
   portfolio; a `finance_checker` approves it.
2. A scheduled job (Supabase **pg_cron** or a Vercel cron) calculates each
   investor's return with the same formula as the app (part 1, 1.7) and
   writes ledger entries and a `returns` row with its breakdown.
3. The investor is notified.

---

## 2.12 Files: ID photos and selfies (built in step 3)

> **In simple words:** the phone shrinks each photo, sends it to our server,
> the server checks it really is a photo and keeps it in a locked store that
> no app user can open. Staff see it through a link that dies after a minute.

- **On the phone** (`src/lib/shrinkPhoto.ts`): photos are redrawn at most
  1600 px on the long side as JPEG (about 0.3–1 MB). That keeps uploads under
  Vercel's 4.5 MB limit and drops hidden details such as the GPS location.
- **On the server** (`secureRoute` option `photo`): the upload is read only
  **after** login, two-step and rate limit; at most 3 MB (ID photos) or 512 KB
  (profile picture); and it must really be a JPEG, PNG or WebP **by its first
  bytes** (`imageCheck.ts`), never by its name.
- **Stored** in private buckets `kyc-documents` and `avatars`, in a folder per
  user, under names we make ourselves (`<user>/<check>/id-front.jpg`). There
  are no storage rules for users at all, so only our server can read or write.
- **Staff** see photos only through links that expire after **60 seconds**,
  and every look is written in the audit log (`ops.kyc-opened`).
- **The customer's own picture** is shown through a link that lasts an hour.
- **Smile ID** (decision 17, server side built, off by default): with
  `KYC_PROVIDER=smileid`, Smile ID's live camera takes the selfie and hands
  back a sealed package (selfie and 6–8 liveness frames as base64 JPEGs).
  Our server checks it belongs to the camera session it opened, keeps the
  selfie in `kyc-documents` for the reviewer, and forwards the package to
  Smile ID unchanged. The liveness frames are never stored. Smile ID's
  verdict arrives on `POST /api/webhooks/smile-id` and is fetched from its
  status API (`kyc.smileid.ts`, `kyc.verification.ts`).

**How an ID check moves:** `collecting` (taking photos) → `pending-review`
(selfie sent; the customer goes on to their profile, PIN and two-step) →
`approved` or `rejected` by a `kyc_reviewer` (never their own check, only
once). With Smile ID, its verdict (`processing` → `clear`, `attention`,
`block` or `error`) is shown to the reviewer meanwhile; staff still decide.
Money waits for `approved` (step 4).

---

## 2.13 Everything else

| Feature | How the server does it |
|---|---|
| Notifications | A `notifications` row for each event; the app asks for them (later: live updates) |
| Statements and letters | The server issues the number, stores what was in the document and signs it; `/verify/[number]` asks the server and says "Genuine" or not |
| Referrals | The server makes each code; pays the 100 points once, when the friend's first payment is confirmed |
| Support | `support_requests` rows, linked to a transaction if the user picked one |
| Security centre | Lists `devices` and `audit_log` events; "sign out everywhere" revokes all other sessions in Supabase |

---

## 2.14 Secrets and settings

| Setting | Where it lives | Seen by the phone? |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` | `.env.local`, Vercel | Yes. Safe, because RLS protects the data |
| `SUPABASE_SERVICE_ROLE_KEY` | `.env.local`, Vercel | **Never** |
| Payment, SMS, email keys; webhook secret | `.env.local`, Vercel | **Never** |

Rule: only names starting with `NEXT_PUBLIC_` reach the phone. `.env.local`
is never committed (it's in `.gitignore`); `.env.example` lists the names
with no values.

---

## 2.15 Errors, logs and monitoring

- Every unexpected error is logged with a **reference number**. The user sees
  only "Something went wrong. Please try again in a moment.", never a code
  (backend developer, 25 Dec 2026). The reference stays in the answer for support tools
  and in our logs (`ApiFailure.reference` in `src/lib/apiClient.ts`).
- Logs never contain passwords, PINs, codes, full card or ID numbers.
- A monitoring tool (e.g. Sentry) alerts us when a route keeps failing.

---

## 2.16 Three copies of the app

| Copy | Database | Money | Who uses it |
|---|---|---|---|
| Local | Supabase local or a dev project | provider **test mode** | developers |
| Staging | its own Supabase project | provider test mode | the team, before release |
| Production | its own Supabase project | real | customers |

Production data is never copied to the other two.

---

## 2.17 Where the backend code will live

In short: `src/app/api/` holds thin route files, and the real code lives in
`src/server/`, split into **modules** (identity, kyc, products, ledger,
payments, withdrawals, returns, documents, engagement, ops), shared
**platform** parts (`secureRoute`, audit log, rate limits) and **providers**
behind our own interface. Table changes live in `supabase/migrations/`.

The full layout, the layers inside each module, the comment rules and how
it grows with teams are in [part 5](5-code-organisation.md).

---

## 2.18 Build order

| # | Step | Why this order |
|---|---|---|
| 1 | Foundations: Supabase projects, env, `secureRoute`, audit log, first migrations | Everything else stands on these |
| 2 | Accounts: sign-up, email code, log-in, 2FA, password reset, PIN, profile, step | Nothing works without real users |
| 3 | KYC: uploads, investor profile, terms acceptances, staff review | Required by law before taking money |
| 4 | Money in: packages table, ledger, MoMo payments + webhook | The core of trust |
| 5 | Returns and money out: rates, returns job, withdrawals, maker-checker | Depends on the ledger |
| 6 | The rest: notifications, statements, referrals, support, security centre | Lower risk |
| 7 | Staff console at `/ops`, monitoring, backups, security test, demo mode off | Launch readiness |

---

## 2.19 Supabase login settings (kept in code)

> **In simple words:** Supabase's login settings (code length, how long a
> code lasts, the emails, two-step) now live in our code, in
> `supabase/config.jsonc` and `supabase/templates/`, so every change is
> reviewed in git like code. They are sent to the online project with
> `supabase config push`, after a preview and the backend developer's yes.

**How to change one:** edit `supabase/config.jsonc` → `npx supabase config diff`
(read-only preview of the online differences) → backend developer's yes →
`npx supabase config push --yes` → `config diff` again (should show nothing).
The file also declares local-only defaults; keep it matching the online
project everywhere else, or a push would change those too.

| Setting | Value | Status online (25 Dec 2026) | Why |
|---|---|---|---|
| Confirm email | on | ✅ | No account without a working email |
| Email code length | **6** | ✅ pushed (was 8, which would have broken every code screen) | The screens and the server expect 6 |
| Email code expiry | **600 s** | ✅ pushed (was 1 hour) | Codes last 10 minutes (A07) |
| One email per address | every 60 s | ✅ | Matches the 60-second "Resend" timer |
| Password rules | 8+ characters, a letter and a number | ✅ pushed (was 6, no rules) | The same rule as the sign-up screen, enforced by Supabase too |
| Authenticator app (TOTP) | on | ✅ | Two-step login |
| Our 3 emails (`supabase/templates/`): confirm email, reset password, Forgot PIN ("Magic Link") | show the **code** (`{{ .Token }}`), never in the subject | 🔜 **blocked**: Supabase's free plan refuses custom emails while it sends them itself | Supabase's default emails send a **link**; our screens ask for a code |
| Our own email sender (SMTP) | a provider + a sending domain | 🔜 **needed before real mode**, decision 16 in [4-decisions.md](4-decisions.md) | Unblocks the 3 emails; the built-in sender is for testing (a few emails an hour) |
| `site_url` | `http://localhost:3000` | ✅ (same as online) | Set to the real `https://` address before launch |
| Leaked-password protection | on | 🔜 paid plans only | Refuses passwords known from data leaks |

**Secrets outside Supabase** (in `.env.local`, and in Vercel for production,
never in git): `SUPABASE_SECRET_KEY` (rate limits, audit log, PIN storage;
without it identity routes answer "not available yet") and
`TRUSTED_DEVICE_SECRET` (seals "remember this device"; production refuses
to start without it). Both set in `.env.local` on 25 Dec 2026. See
[7-setup-and-checks.md](7-setup-and-checks.md).
