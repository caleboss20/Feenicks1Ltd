# Part 8: What each part does, for the user, the system and the company

> **In simple words:** for everything built so far, three short answers.
> **For the user:** what the customer gets or is protected from.
> **For the system:** what it keeps true inside the app.
> **For the company:** why Feenicks1 is better off (trust, money, the law,
> less work for support). Use this page to explain the backend to the CEO,
> an investor, a regulator or a new teammate.

Status: ✅ built · 🔜 planned. The *how* is in parts 2, 3 and 5; the
*what went wrong* is in part 6.

---

## 1. Accounts and logging in

### ✅ Sign-up with an email code
- **User:** an account in a minute; the code proves the email is really theirs,
  so password resets and alerts reach them and nobody else.
- **System:** an account starts at step `verify-email` and can only move
  forward one step at a time; the database makes the profile and security
  rows itself when the account is created.
- **Company:** real, reachable customers (needed for KYC); the same answer
  whether an email is new or already a customer, so competitors and scammers
  can't use sign-up to find out who banks with us.

### ✅ Log-in with one message for every failure
- **User:** a wrong password and an unknown email look the same, so nobody
  can test whether they have an account.
- **System:** 20 tries per 15 minutes per network, and 5 per 15 minutes per
  email from anywhere; email addresses kept only as fingerprints.
- **Company:** password-guessing robots are slowed to a crawl; fewer stolen
  accounts, fewer fraud cases.

### ✅ Two-step (authenticator app)
- **User:** even if someone learns their password, they still can't get in
  without the phone app's 6-digit code.
- **System:** every logged-in route checks two-step **by default** (Supabase
  "AAL2"); only the route where the code is typed is excused.
- **Company:** the strongest single defence against account take-over,
  expected by regulators and by careful investors.

### ✅ "Remember this device" (30 days)
- **User:** no code every time on their own phone or laptop; still needs the
  password and the PIN.
- **System:** a sealed cookie only our server can make; stops after 30 days,
  after "Sign out of other devices", after a password reset, or if the
  secret changes.
- **Company:** less friction, so people actually keep two-step on, without
  giving thieves a shortcut. Changing the secret is an emergency switch that
  forgets every device at once.

### ✅ Password reset by email code
- **User:** can get back in; after the new password, **every** other device
  is logged out, so a thief who had the old password is thrown out.
- **System:** the reset session never becomes a login (it can't skip
  two-step); it lasts 10 minutes and only the reset routes see it.
- **Company:** fewer support calls ("I'm locked out"), and resets can't be
  used to take over accounts.

### ✅ Log-out and "Sign out of other devices"
- **User:** lost phone? One tap in the Security centre ends every other
  session and forgets every remembered device.
- **System:** sessions are ended in Supabase, not just hidden on the phone.
- **Company:** customers can protect themselves without calling support.

### ✅ `GET /api/me` ("who is logged in")
- **User:** the app shows their own account, and only theirs.
- **System:** read through the user's own permissions (RLS), non-secret
  columns only, never cached by browsers or proxies.
- **Company:** the screens built for the demo now work with real accounts.
  Name, phone and picture follow with KYC.

## 2. The PIN

### ✅ PIN, hashed with Argon2id, locked after 5 wrong tries
- **User:** a 4-digit PIN guards money actions; after 5 wrong tries in a row
  it locks, so a thief can't guess it.
- **System:** the PIN is stored only as an Argon2id hash that users (and
  thieves with a stolen session) can't read; wrong tries are counted in one
  database step so two tries at once can't both slip through.
- **Company:** money stays put even if a phone is stolen while logged in. No
  back door: support can't unlock it either, so staff can't be tricked or
  bribed into doing it.

### ✅ Auto-lock and a new log-in ask for the PIN again (on the server)
- **User:** a phone left on a table locks after 5 minutes.
- **System:** "unlocked" is the server's record, cleared by lock, log-in and
  log-out; money routes will need a PIN within the last 5 minutes.
- **Company:** a hacked phone can't pretend it was unlocked.

### ✅ Forgot PIN by email code
- **User:** can reset a forgotten or locked PIN without visiting an office.
- **System:** the code must belong to the logged-in person; it gives a
  10-minute, one-time pass; the new PIN must differ from the old one; the
  lock and the tries counter are reset. 3 codes an hour, 5 checks per 15
  minutes.
- **Company:** works today without paying for an SMS provider; someone in
  the user's email still needs the password and two-step to get this far.
  The screens say "email" and show the masked address, so what the user
  reads is what really happens.
- **Emails:** each one shows the code, says it works once for 10 minutes and
  warns never to share it; the code is never in the subject line (it would
  show on a locked phone). Waiting for our own email sender.

## 2b. KYC: proving who the customer is (step 3)

### ✅ Investment goals, ID document, ID photos and selfie
- **User:** the screens they already know; photos are shrunk on the phone, so
  uploads are quick on mobile data. They carry on with their profile while
  the ID is checked.
- **System:** each step opens only after the one before; photos are checked
  to be real images and kept in a private store; one open check per person;
  the server compares the selfie with the ID photo it stored, never one the
  phone sends.
- **Company:** the law (AML, SEC Ghana) requires knowing every customer
  before taking money. Today a person on staff decides; a KYC provider plugs
  in later without changing anything else.

### ✅ The order of the KYC steps (profile before the ID check)
- **User:** why investing → Fill Your Profile → Verify your identity (ID
  photos, selfie) → You're all set → PIN → two-step. The screens look the
  same as before; only the order changed.
- **System:** the order lives in `accountProgress.ts` and, the same, in the
  database (`account_step_position`, migration 7); the server opens each
  step only after the one before. People part-way through when it changed
  land on a sensible screen and never skip a step.
- **Company:** Smile ID gets the customer's name with the selfie, so it can
  match the name on the card (decision 19).

### ✅ "Fill Your Profile" (one phone number per account)
- **User:** their name, phone and picture appear in the app.
- **System:** the same rules as the screen, checked again on the server;
  the database refuses a phone number used by another account.
- **Company:** one person, one account, so it's harder to create fake
  accounts for referral bonuses or to hide money.

### ✅ Investor risk profile, kept forever
- **User:** portfolios that suit them are marked "Best match".
- **System:** the score is worked out again on the server; every
  questionnaire is kept and never edited.
- **Company:** proof of suitability ("we recommended what fitted their
  risk"), which regulators ask for.

### ✅ Staff review of ID checks
- **User:** a real person checks their ID; a rejection comes with a reason.
- **System:** only `kyc_reviewer` or `admin`, with two-step on; never your
  own check; decided once; photo links die after 60 seconds; every look and
  decision is in the audit log.
- **Company:** staff can't quietly browse ID cards, and every decision can
  be explained to a regulator.

### ✅ Staff accounts and the staff log-in (`/ops/login`)
- **User (staff):** their own staff account and log-in page: password, then
  ALWAYS a code from an authenticator app (set up on the first log-in), no
  "remember me". Logged out after 15 minutes without activity. A lost phone:
  an admin runs `npm run staff:role -- reset-two-step`.
- **System:** every account is a customer or staff (`profiles.account_kind`,
  migration 8). `secureRoute` refuses staff accounts on customer routes and
  customer accounts on staff routes; each log-in page refuses the other kind
  with the "wrong password" message. Only an admin turns a new, unused
  account into staff; only staff accounts hold staff roles (a database
  check). The 15 minutes are checked by the server (`staff_activity`).
- **Company:** the separation real banks use: staff work never mixes with a
  personal customer account, and a stolen staff password alone opens nothing.

### ✅ The staff review page (`/ops/kyc`)
- **User (staff):** a plain, wide page for a laptop. The list of waiting
  checks (no names or photos), then one check: the customer's name, date of
  birth, gender and nationality next to the ID photos and the selfie. Approve,
  or Reject with a reason the customer will read. Both ask "are you sure?".
- **System:** every staff page checks the visitor on the server first
  (`requireStaffPage` in `src/server/platform/http/staffPage.ts`): a staff
  account with the reviewer role, two-step done in this log-in, active in
  the last 15 minutes. A staff member who must log in (again) goes to
  `/ops/login`; anyone else gets "not found" (404). The API checks again on every call. One rule for
  both (`staffMayEnter` in `secureRoute.ts`). Not linked from customer
  screens, not listed by search engines, no-referrer so photo links don't leak.
- **Company:** reviewers work in the same app, without a second system to
  run. It can move to its own address (e.g. `ops.…`) later without rewriting.
  Roles are given or removed with `npm run staff:role` (audited).

### ✅ (switched off) Automatic ID check with Smile ID (server side)
- **User:** after agreeing, Smile ID's live camera takes the selfie inside our
  screen; they see "We're checking your ID" and carry on. (The screen part
  isn't built yet: decision 19 and the backend developer first.)
- **System:** `KYC_PROVIDER=smileid` with complete settings switches it on;
  otherwise every check goes to staff as before. Our server makes a
  15-minute token with the customer's facts bound in, checks the sealed
  package belongs to that session (once), forwards it to Smile ID, and takes
  the verdict from Smile ID's own status API when the webhook rings. The
  reviewer sees the verdict (`clear`, `attention`, `block`, `error`) beside
  the photos. With Smile ID on, plain selfie uploads are refused.
- **Company:** a fraud check (genuine card, face match, live person) a person
  can't do by eye, paid per check; staff still decide until the backend developer and
  CEO agree rules for automatic approval. Code: `kyc.smileid.ts` (the only
  file that talks to Smile ID), `kyc.verification.ts`, migration 6.

## 3. The guards around everything

### ✅ `secureRoute` (one front door for every API route)
- **User:** every request is checked the same way, so no screen is the weak one.
- **System:** in order: same site only (stops fake-site requests; provider
  webhooks check a signature instead), JSON under 16 KB checked by a schema
  (bigger only where a route says so, read after the login checks), logged in, two-step, recent PIN if asked, rate
  limit, then the work. Any surprise error becomes "Something went wrong.
  Please try again in a moment.", never a success, and never a code on screen. Answers are never cached.
- **Company:** a new developer can't forget a check: they get them all by
  using one function. Each error has a reference that support can look up.

### ✅ Row-level security and column rights in the database
- **User:** nobody else can see their data, even if our code has a bug.
- **System:** the database itself refuses other people's rows and the secret
  columns. Proven online: 16 of 16 forbidden tries refused (`npm run check:rls`).
- **Company:** a coding mistake doesn't become a data leak, which protects us
  under Ghana's Data Protection Act and with the regulator.

### ✅ Rate limits
- **User:** robots can't hammer their account.
- **System:** counters in the database, per network, per user or per email
  fingerprint; if the counter can't be reached, the answer is no.
- **Company:** cheaper to run (less abuse traffic), and email and SMS costs
  can't be run up by attackers.

### ✅ Audit log
- **User:** if something goes wrong, there is a record of what happened.
- **System:** every important action (log-in, PIN right or wrong, devices
  forgotten, Forgot PIN steps…) is written with who, what, when and the
  request reference. The database refuses to change or delete these lines,
  and secrets are removed before saving.
- **Company:** evidence for disputes, fraud investigations and the regulator;
  a basis for alerts later.

### ✅ The settings check at start-up
- **User:** the app never runs half-configured in production.
- **System:** production refuses to start if demo mode is on, a key is
  missing, a secret is in a public variable, or `TRUSTED_DEVICE_SECRET` is
  missing. Without the secret key, identity routes say "not available yet".
- **Company:** a forgotten setting can't quietly open a hole.

### ✅ Demo mode
- **User:** (investors and testers) the full app works with no real money.
- **System:** `NEXT_PUBLIC_DEMO_MODE=true` keeps all data in the browser; the
  screens are the same in both modes.
- **Company:** the product can be shown and tested while the backend is built.

## 4. How we work

### ✅ Migrations approved in plain words
- **System:** every database change is a numbered file, explained, dry-run,
  approved by the backend developer, pushed, then listed.
- **Company:** no surprise changes to a database that will hold money.

### ✅ OWASP on every step, with a build log
- **Company:** each step names its risks, builds the guards, ticks a checklist
  and records it. Due diligence by an investor, a bank partner or a regulator
  can read exactly what was done and when.

## 5. Coming next (🔜)

| Part | For the user | For the company |
|---|---|---|
| Products and investing | See real plans and returns | The core product |
| Payments (MoMo in) | Deposit from their phone | Money arrives, matched to the right person |
| Ledger | A balance that always adds up | Every cedi accounted for; corrections are new lines |
| Withdrawals (MoMo out) | Get their money out | Maker-checker: two staff for big payouts |
| Alerts | Told about unusual activity | Fraud spotted in minutes, not weeks |
