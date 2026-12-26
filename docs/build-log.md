# Build log

> **In simple words:** a dated diary of the backend work. Each entry says
> what changed, why, and how it was checked, so anyone can follow the history.

Newest first. One entry per change.

---

## 26 Dec 2026: progress report for the CEO (PDF)

- **What:** `docs/reports/2026-12-26-ceo-backend-report.pdf` (9 pages) and
  its source `…report.html`. It covers what was built in steps 1 to 3 and
  the staff tools, an honest KYC and Smile ID section (what works, the gaps, what is on hold and the steps for the CEO), the OWASP Top 10 (2025) table, why the PIN uses Argon2id,
  the checks (145 tests, privacy 42/42, live runs), next steps and the
  decisions needed from the CEO.
- **Why:** the CEO asked for a summary of the work so far.
- **How to rebuild it:** print the HTML to PDF with a browser (Edge or Chrome,
  "Save as PDF", A4, no headers and footers).
- **Code changed:** none.

---

## 25 Dec 2026: staff accounts and the staff log-in (`/ops/login`), migration 8

- **Why:** the backend developer asked for staff access "like the real thing", in the
  same app: staff never use a customer account for staff work.
- **What:**
  - Migration 8 (approved by the backend developer, pushed, 8/8 online): every account
    is a customer or staff (`profiles.account_kind`); `make_staff_account`
    turns only a new, unused account into staff; staff roles only for staff
    accounts; `staff_activity` and three functions for the 15-minute idle
    end; the server may now add and remove roles.
  - `secureRoute`: option `audience` ("customers" by default), so customer
    routes refuse staff accounts and staff routes refuse customer accounts;
    staff two-step never accepts a remembered device; staff routes check the
    15 minutes on the server.
  - Staff log-in: `POST /api/ops/auth/login` and the two-step routes under
    `/api/ops/auth/two-step` (status, setup, confirm, verify); the customer
    log-in now refuses staff accounts. Pages `/ops/login` and `/ops/two-step`;
    the staff tools have "Log out" and log out after 15 idle minutes.
  - `npm run staff:role` gained `make-staff` and `reset-two-step`; `list`
    shows staff accounts.
- **OWASP:** A01 (customer and staff accounts kept apart on every request;
  roles only for staff accounts, enforced by the database), A07 (staff:
  code every log-in, no remembered device, session ends with the browser and
  after 15 idle minutes, server-checked; no hint which emails are staff),
  A09 (staff log-ins, setup, role and account changes all audited).
- **Checks:** typecheck, lint, 145 tests (new `secureRoute` tests for
  accounts, audience, idle end), Redocly valid, `check:rls` **42/42** online.
  **Live run** (approved by the backend developer) with a throwaway staff account and
  a throwaway customer with an ID check waiting: customer log-in refused the
  staff account and staff log-in refused the customer (both "incorrect email
  or password"); staff log-in → authenticator setup → `/ops/kyc` → opened
  the check (details and photos) → approved (database: approved, reviewer =
  the staff account); the staff account got 403 on `/api/me` and a KYC
  route; an ended staff session got 401 and the page went back to
  `/ops/login`. Found and fixed a double setup in development (part 6, A0k).
  Both test accounts, photos and rows deleted (0 left).

---

## 25 Dec 2026: the staff review page (`/ops/kyc`)

- **Why:** the review API existed, but there was no screen, so a real
  customer's ID check would wait for ever. The backend developer asked for a staff page
  in the same app and will be the first reviewer.
- **What:** `/ops/kyc` (waiting checks, oldest first, no names or photos)
  and `/ops/kyc/<id>` (details next to the ID photos and selfie; Approve, or
  Reject with a reason for the customer; both confirm first). Plain and
  wide, for a laptop, apart from the customer screens, which didn't change.
  `npm run staff:role -- grant|revoke|list` gives and removes roles.
- **OWASP:** A01 (every staff page checks role + two-step on the server and
  answers 404 otherwise; the API checks again; one shared rule; never your
  own check), A02 (noindex, not linked, not in robots.txt so the address
  isn't advertised, no-referrer), A05 (React escapes text; reason and note
  lengths checked by the server), A07 (staff need two-step on and done), A09
  (opening and deciding were already audited; role changes now are too).
- **Checks:** typecheck, lint (and the new rule refuses other server code in
  staff pages), all tests pass, `next build` OK; logged out, `/ops/kyc` and
  `/ops/kyc/<id>` answer 404 and the API 401.
- **How to change reviewers later:** docs/7-setup-and-checks.md, 7.6b
  (grant the new person, check, then revoke the old one; all audited).
- **Not done yet:** a reviewer walking through it on the live project. That
  needs the role given to the backend developer's account (two-step on first), with the
  backend developer's yes.

---

## 25 Dec 2026: privacy check 36/36, live-mode test of the new order, no codes on screen

- **Privacy check online:** `npm run check:rls` (approved by the backend developer):
  **36 of 36 passed**, including the 4 new Smile ID checks (customers can't
  read the verdict, the camera session or Smile ID's messages, or write a fake
  one). Its test users were deleted.
- **Live mode (demo off, the real server and Supabase):** a throwaway test
  user (made with the admin key, email already confirmed, step "goals") went
  through goals → Fill Your Profile → Verify your identity → Ghana Card front
  and back → selfie → "You're all set, Kwesi!" (still shown after a refresh,
  name and gender from `/api/me`). The database showed step `create-pin` and
  the ID check `pending-review`. On the way, jumping ahead was refused:
  `PUT /api/kyc/residency` before the profile → 403, `POST /api/security/pin`
  before the ID check → 403. Afterwards the user, its photos and rows were
  deleted (0 left; its audit lines stay, as the audit log can't be edited).
  Not covered: the real sign-up email (the email sender, decision 16, isn't
  set up), the PIN and two-step steps (unchanged by the reorder).
- **No codes on screen (backend developer: showing "(ref 4K4QHJPW)" to a customer is
  very bad):** the app no longer adds the error reference to messages; it is
  kept for support tools and logs (part 6, A0i).
- **OWASP:** A01 (order enforced by the server, proved live), A09/A10 (errors
  still logged with their reference; failures stay closed: the two log-ins
  during a network drop were refused, not let through).
- **Checks:** typecheck, lint, all tests pass (new `apiClient.test.ts`).

---

## 25 Dec 2026: "Fill Your Profile" before the ID check (decision 19, migration 7)

- **What:** the backend developer approved the reorder ("lets build the reorder well
  keeping same ui design"). New order: why investing → Fill Your Profile →
  Verify your identity (residency, ID photos, selfie) → You're all set →
  PIN → two-step. Same screens, colours and wording; only the links between
  them, the "Back" buttons and the step order changed.
  - App and server: `ACCOUNT_STEPS` in `accountProgress.ts`; goals now lead to
    the profile, the profile to the ID check, the selfie (or Smile ID's
    package) to the PIN. `stepAfterProfile`, `stepInNewOrder`.
  - Database (migration 7, approved by the backend developer, pushed; 7/7 match online):
    the new order in `account_step_position`, and people waiting at the ID
    check without a profile moved back to the profile.
  - "You're all set" now works after a refresh: it reads the name and gender
    from the account when its own memory is empty (`GET /api/me` adds `gender`).
  - Demo mode works the same, in the new order; demo accounts saved before
    the change are read in the new order.
- **OWASP risks handled, in simple words:**
  - A01: the server and the database enforce the new order; nobody can start
    the ID check before the profile or reach the PIN without the ID check;
  - A06: people part-way through sign-up can't skip a step because the order
    changed (the worst case is redoing one);
  - A10: an unknown step still falls back to the first screen.
- **Checks:** typecheck, lint, all tests pass (new `accountProgress.test.ts`,
  including a check that the migration's list matches the app's). In the
  browser, in demo mode: sign-up → goals → profile → ID intro → Ghana Card
  front and back → selfie → "You're all set, Kofi!" → a refresh still shows
  it; an old account waiting at the ID check logs in to the profile; an old
  account that had sent its ID goes from the profile straight to
  "You're all set" and the PIN step. No console errors. Test accounts deleted.
  Live mode is not tested end to end yet.
- **Not changed:** the "as on your ID" wording (not approved; open
  suggestion 19b in part 4).
- **Checklist (part 3):** 1 ✅ (no new routes) · 2 ✅ no new tables · 3 n/a ·
  4 n/a · 5 ✅ saving the profile twice is harmless · 6 ✅ fails closed ·
  7 ✅ nothing secret added · 8 ✅ docs.

---

## 25 Dec 2026: Smile ID, server side (migration 6), switched off

- **What:** the server half of the automatic ID check, waiting behind
  `KYC_PROVIDER=smileid` (default `manual`, so nothing changes today):
  - settings check: Smile ID switches on only with a partner ID, an API key,
    `SMILE_ID_ENV` and a public https site address; production refuses the
    sandbox; anything wrong → staff review, with a warning (`serverConfig.ts`);
  - `kyc.smileid.ts`, the only file that talks to Smile ID: session token,
    forwarding the sealed package, reading a job's verdict, checking the
    webhook signature, summarising a result message;
  - `kyc.verification.ts`: the three steps (camera session, sealed package,
    result) with the audit lines `kyc.provider-session-opened`,
    `kyc.submitted`, `kyc.provider-refused`, `kyc.provider-result`;
  - routes `POST /api/kyc/smile-id/session`, `POST /api/kyc/smile-id/job`
    (up to 4 MB), `POST /api/webhooks/smile-id` (signed by Smile ID);
  - `secureRoute` options `caller: "provider"` (webhooks: no same-site check,
    signature instead) and `maxBodyBytes` (big bodies read after login);
  - reviewers see Smile ID's verdict in `GET /api/ops/kyc/{id}`;
  - migration 6 (approved by the backend developer, pushed, 6/6 match online): verdict
    and camera-session columns on `kyc_submissions`, a unique job id,
    `webhook_events` (RLS on, no user rights, server key only).
- **OWASP risks handled, in simple words:**
  - A01: customers can't see Smile ID's verdict or the session; a camera
    session belongs to one check and works once;
  - A02: Smile ID can't be switched on half set up; the API key stays on the
    server; the test system can't be used in production;
  - A05: the sealed package must have exactly Smile ID's fields and headers,
    within size limits;
  - A06: with Smile ID on, plain selfie uploads are refused (no skipping the
    live-person check); the email, name, country and document are bound into
    the token on the server;
  - A08: the webhook is checked by signature and age, and the verdict is
    asked from Smile ID itself because the signature doesn't cover the body;
    each job + verdict counts once;
  - A10: Smile ID calls give up after 10 seconds; a refused package means a
    new selfie, never a silent pass.
- **Found on the way:** part 6, A0d–A0g and B5. New open decision 19: Smile ID
  needs the name when the selfie is sent, but our profile step comes after.
- **Checks:** typecheck and lint clean; `npm test` passes (new:
  `kyc.smileid.test.ts`, 4 settings tests, 6 `secureRoute` tests; the API
  contract test caught the three undocumented routes until the docs were
  written); Redocly lint valid; 4 new `check:rls` checks written, not run yet
  (they write to the live project). Not yet tested against Smile ID itself:
  needs sandbox keys.
- **Checklist (part 3):** 1 ✅ secureRoute, schema, rate limit on every new
  route · 2 ✅ RLS on `webhook_events`, checks written · 3 n/a · 4 n/a (no
  money) · 5 ✅ a resent webhook changes nothing · 6 ✅ fails closed · 7 ✅ key
  server-only, no images or tokens in logs or the database · 8 ✅ docs.

---

## 25 Dec 2026: backend developer decides the selfie step (Smile ID standard, strict mode)

- **What:** recorded in part 4 (Decided): the selfie step will use Smile ID's
  camera in strict mode (active liveness), with no gallery upload, "We're
  checking your ID" instead of an instant match, and a consent screen. Demo
  mode keeps today's screen. Nothing built yet: it waits for sandbox keys.
- **OWASP risks:** A07/A06, stronger proof that the customer is a real,
  present person (no photo of a photo, no gallery selfies).
- **Checklist (part 3):** no code changed; docs and build log updated ✅.

---

## 25 Dec 2026: KYC provider research, Smile ID (decision 17)

- **What:** read Smile ID's V3 docs (products, Ghana coverage, webhooks,
  "submit from your backend", theming, Smile Links). Recorded in part 4,
  "Decision 17 in detail": recommended Document Verification + AML
  Monitoring, with Smile ID's camera inside our own selfie step in our
  colours, waiting for the CEO (contract) and the backend developer (selfie screen).
- **OWASP risks noted for the build:** A08 (the webhook signature doesn't
  cover the body, so results are fetched from Smile ID's API by job id);
  A06 (deliveries repeat and arrive out of order: record each job once);
  A02 (keys in env only, sandbox first); A01 (staff review stays as the
  fallback; automatic approval only on agreed rules).
- **Checklist (part 3):** no code changed; docs and build log updated ✅.

---

## 25 Dec 2026: API reference for the team (`docs/api/`)

- **What:**
  - **`docs/api/openapi.yaml`**: the whole API (31 routes) in OpenAPI 3.1:
    input schemas, every answer with its status and message, examples, and
    our own fields for rate limits, two-step, recent PIN, staff roles,
    account steps and audit lines. Valid per Redocly (3 accepted warnings).
  - **Readable pages**: `docs/api/README.md` (the shared rules: answer shape,
    guards and their order, status codes, rate limits, uploads, calling from
    the app, trying by hand, a checklist for new routes), then
    `auth-and-security.md`, `account-and-kyc.md`, `staff-ops.md`.
  - **A contract test** (`src/server/apiContract.test.ts`): `npm test` fails
    if a route file has no entry in `openapi.yaml` or no write-up on a page,
    or the spec lists a route that doesn't exist. Checked by breaking it on
    purpose: it failed, then passed again once restored.
- **OWASP risks handled:**
  - **A06 design:** every route's guards (login, two-step, PIN, staff role,
    step) are written next to it, so a missing guard stands out in review.
  - **A02 settings:** the docs say on purpose what is public (only
    `/api/health`) and that the API is same-site only, not a partner API.
- **Checklist (part 3):** no code paths changed; docs and build log updated ✅.
- **Checked:** 94 tests, lint and typecheck pass; Redocly lint valid.

---

## 25 Dec 2026: build step 3, KYC (the `kyc` module) with staff review

- **What:**
  - **The `kyc` module** (`src/server/modules/kyc/`, README there): 11
    routes for investment goals, ID document, ID photos, selfie, profile
    (one phone per account, picture), investor risk profile, onboarding
    finished, `GET /api/me` (now with name, phone, picture, risk level), and
    3 staff routes to list, open and decide ID checks.
  - **Staff review first** (decision recorded in part 4): every ID check
    waits for a `kyc_reviewer`. A KYC provider plugs into `kyc.provider.ts`
    later (decision 17: Smile ID, Youverify, Dojah, Prembly or Uqudo). The
    customer carries on with profile, PIN and two-step meanwhile; money
    (step 4) waits for approval.
  - **`secureRoute` learned two options:** `photo` (checked uploads) and
    `staff` (roles + two-step). New `imageCheck.ts` reads a photo's real type.
  - **Screens connected in live mode** (no screen changes): `kycService` and
    `investorProfileService` call the API; photos are shrunk on the phone
    first (`src/lib/shrinkPhoto.ts`); `liveAccount.ts` shows the new fields.
    Demo mode unchanged.
  - **Migration 4** (`…04_kyc.sql`): `customer_details`, `kyc_submissions`,
    `risk_profiles`, `staff_roles`, `review_kyc_submission()`, private
    buckets `kyc-documents` and `avatars`. Pushed after the backend developer's yes.
  - **Migration 5** (`…05_server_access.sql`): the privacy check found that
    our server's key had **no rights on any table** (this project gives none
    by itself), so real mode would have failed everywhere. Migration 5
    grants exactly what the code does per table. Pushed after the backend developer's
    yes. Story in part 6, A0.
- **OWASP risks handled:**
  - **A01 access:** customers read only their own KYC rows and never photo
    paths, the reviewer or staff notes; ID photos sit in private buckets
    with no user rules; staff routes need a role **and** two-step; a reviewer
    can't decide their own check or decide twice; staff photo links die
    after 60 seconds; the server's own key has only the rights it uses.
  - **A05 injection / bad input:** every route has a zod schema; photos are
    read only after login and rate limit, capped at 3 MB while reading, and
    must be a real JPEG/PNG/WebP by their first bytes; storage names are
    ours, never the upload's name.
  - **A06 design:** the server works out the risk score and which photos are
    done; the face match uses the ID photo the server stored, never one the
    phone sends; steps open only in order; one open check per customer.
  - **A09 logging:** every step, every staff look and every decision is in
    the audit log, without names, phone numbers or photos.
  - **A04 data:** KYC records can't be deleted with the user (AML keeping);
    the phone's EXIF (GPS) is dropped when photos are shrunk.
- **Checklist (part 3):** new routes use `secureRoute` with schema and rate
  limit ✅; new tables have RLS, select-own, column grants and server grants
  ✅; privacy check extended and passed ✅; docs and build log updated ✅.
- **Checked:** 91 tests, lint, typecheck and build pass. `npm run check:rls`
  on the online project: **32/32 passed**, then 0 test users and 0 KYC rows
  left. Browser, demo mode: sign-up → goals → "Let's Verify Your Identity",
  no console errors. Every new route refuses a logged-out caller (401),
  including a fake photo upload, which isn't even read.
- **Open:** no screen yet for a rejected ID (decision 18); reviewers compare
  name and date of birth with the ID by eye until the provider; real mode
  still needs an email sender (decision 16).

---

## 25 Dec 2026: Forgot PIN by email on screen, Supabase login settings in code

- **What:**
  - **Forgot PIN screens say "email"** (backend developer's request), in both modes:
    "We'll email a 6-digit code to dem***two@example.test to confirm it's
    you." and "We've emailed a 6-digit code to …. Enter it below to reset
    your PIN." The text-message bubble picture became an envelope in the
    same style (`PhoneEmailCodeIllustration`). This also fixes live mode,
    where the screen would have shown "your phone" with no number.
  - **Supabase login settings moved into code** (`supabase/config.jsonc`)
    and checked against the online project with `config diff`. It found
    **8-digit codes online** (the app needs 6). After the backend developer's yes,
    pushed: 6 digits, 10-minute codes, passwords 8+ with a letter and a
    number. `config diff` afterwards: only the email templates differ.
  - **Our 3 emails** (`supabase/templates/`) written: each shows the code,
    "works once, expires in 10 minutes", and "never share it"; no code in
    subjects. **Refused by Supabase** on the free plan with its built-in
    sender, so not live yet.
- **OWASP risks handled:**
  - **A07 login:** codes expire after 10 minutes instead of an hour;
    Supabase itself now refuses weak passwords, even if someone skips our
    server; the code never appears in an email subject (locked-phone
    notifications).
  - **A02 settings:** login settings are reviewed in git and compared with
    the online project before every change, so drift is caught.
  - **A06 design:** the screen tells the user exactly where the code goes.
- **Checklist (part 3):** no new routes or tables; secrets: none added (an
  email sender's password will go in an env variable, never the file); docs
  and build log updated. ✅
- **Checked:** 69 tests, lint, typecheck and build pass. In the browser
  (demo mode, phone width): both Forgot PIN screens show the email in one
  piece, "Send code" leads to step 2, no console errors.
- **Not done yet:** **our own email sender (decision 16)**, which blocks real
  mode, because Supabase's default emails send a link, not a code. Then push
  the 3 templates.

---

## 25 Dec 2026: docs for the whole team (parts 6, 7 and 8)

- **What:** three new parts, so any developer can understand the codebase
  from the docs alone:
  - [6-challenges-and-fixes.md](6-challenges-and-fixes.md): every problem
    met so far (7 security holes found before shipping, Supabase limits,
    tools and network, process) with the fix and the lesson.
  - [7-setup-and-checks.md](7-setup-and-checks.md): running the app, every
    setting and secret, the recipe for a safe new route, migrations, the
    checks before a commit.
  - [8-what-each-part-does.md](8-what-each-part-does.md): each feature and
    guard, for the user, the system and the company.
  - Part 3 gains "How it is built": the path of every request, a table from
    each OWASP risk to its guard, file and proof, and the backend developer's rule.
- **Also recorded:** both step-2 commits pushed to GitHub (the first push
  dropped mid-way; checked and retried).
- **Design changed:** none. **Code changed:** none.

---

## 25 Dec 2026: build step 2, part 2 (who is logged in, remembered devices, Forgot PIN)

- **What:**
  - **`GET /api/me`:** the logged-in person's own email, step, two-step
    method and PIN state, read as the user (RLS) with only non-secret
    columns, never cached. `useCurrentAccount` uses it when demo mode is off
    (`liveAccount.ts`), so the logged-in screens open with real accounts.
  - **Question 13 decided:** 6 code boxes with demo mode off; 4 in demo.
  - **Question 14, "remember this device":** our own sealed cookie (HMAC-SHA256,
    httpOnly, Secure, SameSite=Strict, `/api` only, 30 days, tied to the
    user), signed with the new server-only `TRUSTED_DEVICE_SECRET` (in
    `.env.example` and the settings check; production refuses to start
    without it). "Sign out of other devices" (Security centre) ends the
    other Supabase sessions and forgets every remembered device; a password
    reset forgets them too.
  - **Question 15, Forgot PIN by email:** code to the account's own email
    through Supabase Auth → a one-time pass (10 minutes, kept only as a
    fingerprint) → new PIN, unlocked, tries back to 0.
  - **Auto-lock on the server:** `POST /api/security/lock`, and every new
    log-in, clear "PIN entered", so the PIN is asked again on the server too.
  - **Migration 3** (`20261225000003_devices_and_pin_reset.sql`), **applied
    online** after the backend developer's yes (dry run first; `migration list` shows
    all three migrations on both sides): three server-only columns on
    `security_settings`.
  - **Privacy check without Docker:** `npm run check:rls`.
- **OWASP risks handled, in simple words:**
  - **A01 access control:** `/api/me` only ever shows your own account; the
    Forgot-PIN code must belong to you; a remembered-device note can't be
    moved to someone else's account; the new columns are hidden from users.
  - **A02 settings:** the new secret is checked at start-up (missing in
    production → no start; too short → no device remembered); every answer
    is no-store.
  - **A04 cryptography:** HMAC-SHA256 seals, constant-time comparisons,
    passes stored only as SHA-256 fingerprints, a secret of 32+ characters.
  - **A05 input:** every new route has a zod schema (6-digit code, 43-character pass).
  - **A06 abuse cases thought through:** a stolen remembered-device cookie
    still needs the password and the PIN, lasts at most 30 days and can be
    cancelled; someone in the user's email can reset the PIN but still
    needs the password and two-step to reach it.
  - **A07 login:** rate limits on Forgot PIN (3 codes an hour, 5 checks in
    15 minutes) and the new routes; the 5-try lock is never skipped; the
    PIN is asked again after every log-in and lock.
  - **A09 logging:** audit lines for device remembered, log-in by remembered
    device, devices forgotten, app locked, and every Forgot-PIN step.
  - **A10 fail closed:** no secret, no database answer, or a bad cookie → not
    remembered; `/api/me` failing → treated as logged out.
- **The checklist before shipping** (part 3):
  1. Every route uses `secureRoute` with a schema where it takes input, and a rate limit: ✅
  2. New columns hidden by RLS and column rights: ✅; a test that another
     user can't read them: ✅ `npm run check:rls` passed 16 of 16 on the
     online project (the pgTAP version still needs Docker)
  3. The server decides everything (whose email gets the code, which user a
     cookie is for): ✅
  4. Money changes: none in this step
  5. A repeated request does no harm: a pass works once; forgetting devices twice is harmless: ✅
  6. Timeout or error → fails closed: ✅
  7. Secrets server-only, nothing sensitive in logs: ✅
  8. Docs and build log updated: ✅
- **Design changed:** none. Demo mode unchanged. With demo mode off only, the
  Forgot PIN screen still says "We'll text a code to your phone" while the
  code goes by email: the wording waits for the backend developer.
- **Checked:**
  - `npm test`: 69 tests passed in 7 files (new: the sealed device cookie,
    the Forgot-PIN pass, the new setting).
  - `npm run lint`, `npm run typecheck`, `npm run build`: clean, 20 API routes.
  - In the browser at localhost:3100 (demo mode): sign-up → 4-box code →
    log-in → "Why are you investing?", no console errors.
  - The new routes, called by hand: logged out → 401, bad input → 400,
    `no-store` on `/api/me`, wrong method → 405.
  - **Privacy check, after the backend developer added both secrets and said yes:**
    `npm run check:rls` passed **16 of 16**. One test user's deletion hit a
    dropped connection; it was deleted by hand (0 test users left), and the
    script now retries deletions 3 times.
- **Not done yet:** the "Magic Link" email template showing `{{ .Token }}`
  and the other dashboard settings (part 2, 2.19); name, phone and picture in
  `/api/me` (with KYC).
- **Next:** build step 3, KYC.

---

## 23 Dec 2026: build step 2, accounts (the `identity` module)

- **What:**
  - **Migration 1 applied** to the online project FEENICKS1LTD, after the
    backend developer read it and said yes (dry run first, then `migration list` showed
    it on both sides).
  - **Migration 2** (`20261223000002_identity.sql`), **applied online** after
    the backend developer's yes (dry run first, `migration list` shows it on both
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
  the backend developer's yes.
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
- **Next:** `GET /api/me` and the backend developer's answers to questions 13 to 15,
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
- **Why:** the backend developer must understand and explain every part of the
  architecture; every later change updates these docs in the same commit.
- **Code changed:** none. No screens, styles or wording touched.
- **Checked:** facts in part 1 read from the code (`investmentPackages.ts`,
  `withdrawalModel.ts`, `paymentModel.ts`, `appLock.ts`, `referralService.ts`,
  `accountProgress.ts`, `next.config.ts`).
- **Next:** answers to the open questions in [4-decisions.md](4-decisions.md),
  then build step 1 (foundations).
