# Part 6: Challenges we met, and how we fixed them

> **In simple words:** every problem we hit while building the backend,
> written down so nobody has to discover it twice. For each one: what went
> wrong, why it mattered, what we did, and the lesson. Security problems we
> found *before* they could hurt anyone are here too: they are the most
> useful ones to learn from.

**How to use this page:** when something strange happens, search this page
first (Ctrl+F). When you fix something new, add it here in the same commit,
in the same shape, newest at the top of its group.

Groups: [Security design](#a-security-design-holes-found-before-they-shipped) ·
[Supabase](#b-supabase-limits) · [Tools and computer](#c-tools-the-computer-and-the-network) ·
[Process](#d-process-and-docs)

---

## A. Security design: holes found before they shipped

### A0. Our server's key had no rights on any table (found 25 Dec 2026)
- **Problem:** this Supabase project does not give the secret ("service role")
  key rights on new tables by itself. Migrations 1 to 4 only granted the
  database functions, so the server could call those but couldn't read or
  write any table: saving a PIN, the audit log, staff roles and all of KYC
  would have failed in real mode ("permission denied", code 42501).
- **Why nobody saw it:** the unit tests use fakes, and the secret key only
  arrived on 25 Dec, so real mode had never run.
- **How we found it:** the privacy check prepares its test rows with the
  secret key, exactly as the server would, and was refused.
- **Fix:** migration 5 (`20261225000005_server_access.sql`) grants the server
  exactly what its code does on each table (least privilege: audit log
  insert only, risk profiles never updated, staff roles read only). Then the
  privacy check passed 32/32.
- **Rule from now on:** every new table's migration includes its own
  `grant … to service_role` line for what the server does, and the privacy
  check prepares rows with the secret key so a missing grant fails loudly.
- **Lesson:** a check that only tests "refused" can pass for the wrong
  reason. Also test that the right person CAN do the right thing.

### A0b. Uploads read before knowing who is asking
- **Problem:** `secureRoute` read the body before checking the login. Fine
  for 16 KB of JSON; for 3 MB photos it would let anyone make us read
  megabytes for nothing (a cheap way to slow the server).
- **Fix:** the `photo` option reads the upload only after login, two-step and
  the rate limit, stops reading as soon as it passes the limit (the declared
  size can lie), and checks the real type from the first bytes.

### A0c. The phone sent "its" ID photo for the face match
- **Problem:** the screen's `verifySelfieMatch(selfie, idPhoto, …)` passes the
  ID photo from the phone. A cheat could send someone else's face twice.
- **Fix:** live mode never sends it; staff (later the provider) compare the
  selfie with the ID photo **the server stored**.

### A0d. Smile ID's webhook signature doesn't cover the message (found 25 Dec 2026)
- **Problem:** Smile ID signs only the timestamp and our partner ID, not the
  body. Someone who caught one real delivery could resend its signature
  with a made-up body ("status: clear") within the time window.
- **Fix:** the webhook is treated as a doorbell only. After the signature
  and age check (5 minutes), the server asks Smile ID's status API for the
  verdict by job id, with our own key, and stores that. The body's reason
  and document details are kept as notes for the reviewer, never as the
  verdict. Each job + verdict is applied once (`webhook_events`).

### A0e. With Smile ID on, the old upload route would skip liveness
- **Problem:** `POST /api/kyc/selfie` accepts any photo, including from the
  gallery. Left open next to Smile ID's camera, a cheat would use it and
  skip the live-person check.
- **Fix:** with `KYC_PROVIDER=smileid` that route answers 409 "Please take
  your selfie with the camera in the app." Only Smile ID's sealed package
  can complete the check.

### A0f. A sealed package from someone else's session
- **Problem:** the browser hands us Smile ID's package, including the token
  in it. A cheat could send a package made in another session (another
  account, or an old one).
- **Fix:** we keep the SHA-256 fingerprint of the token we made for this
  check (never the token), and the package must carry exactly that token.
  The session is used up in one database step (a second send, or two at
  once, gets 409), and ends after 15 minutes like Smile ID's token.

### A0g. Keeping Smile ID's raw messages would copy personal data
- **Problem:** the plan said "keep the raw delivery in `webhook_events`", but
  a Document Verification message carries image links, the ID number and
  more personal data than the reviewer needs.
- **Fix:** we keep a short summary only (job id, status, reason, risk level,
  name, date of birth, document type, country, expiry). No images, no links.

### A0h. Changing the step order with people part-way through sign-up
- **Problem:** moving "Fill Your Profile" before the ID check (decision 19)
  changes what a saved step means. Someone waiting at the ID check had no
  profile yet: in the new order their step is *after* the profile, so they
  would have skipped it. Someone waiting at the profile had already sent
  their ID: the new "profile → ID check" would make them redo it.
- **Fix:** migration 7 moves everyone at the ID check without a saved name
  back to the profile (a one-off; steps still only move forward). Saving the
  profile goes to the ID check, or straight to the PIN when an ID check was
  already sent (`stepAfterProfile`). Demo accounts saved in a browser get
  the same treatment when read (`stepInNewOrder`). Tested in the browser
  (demo) and in `accountProgress.test.ts`, which also checks the order in
  the database file matches the app's list. Nobody can skip a step; the
  worst case is redoing one.
- **Also:** "You're all set" read the name and gender only from the screen's
  memory, which a refresh clears (fine when it came right after the
  profile). It now falls back to the account (`GET /api/me` gains `gender`).

### A0i. Customers saw error codes ("… (ref 4K4QHJPW)")
- **Problem:** the app added the server's error reference to the message on
  screen. The backend developer: showing it to a customer is very bad (it looks broken
  and means nothing to them).
- **Fix:** `apiClient.ts` keeps the reference on the failure (`reference`) for
  support tools and our logs, and shows only the plain message.
  `apiClient.test.ts` checks a reference never reaches the message.

### A0j. Where to check who may open a staff page
- **Problem:** the easy place for "staff only" is the shared layout of
  `/ops`. But Next.js doesn't run a layout again when you move between pages,
  and a layout doesn't stop the page inside it from running
  (`node_modules/next/dist/docs/01-app/02-guides/authentication.md`, "Layouts
  and auth checks"). A check there could be skipped.
- **Fix:** every staff page calls `requireStaffPage(...)` at its top, and
  answers 404 to anyone else. The API routes it calls check again anyway.
  Screens may not import server code (ESLint), so staff pages got a narrow
  exception: they may import only `staffPage.ts`, nothing else from the server.

### A0k. The staff two-step setup ran twice and lost the session
- **Problem:** in the live test the authenticator code was refused with
  "log in again". React runs a page's start-up effect twice in development,
  so the page asked the server to start authenticator setup twice at the
  same moment. The two requests clashed over the login session (Supabase
  refreshes it on each call) and it was dropped.
- **Fix:** `StaffTwoStepScreen` asks the server only once (`hasStarted`
  ref). Lesson: a page effect that CHANGES something on the server must be
  guarded so it runs once.

### A0l. Our server could read staff roles but not give them
- **Problem:** migration 5 gave the secret key only `select` on
  `staff_roles`, so `npm run staff:role -- grant` would have failed.
  Found while writing migration 8, before anyone used it.
- **Fix:** migration 8 grants `insert, delete` on `staff_roles` to the
  server. It still can't give roles to customer accounts (database trigger).

### A1. A password-reset session could have skipped two-step
- **Problem:** Supabase's reset code logs the person in. If that session went
  into the normal login cookie, anyone who could read the victim's email
  would be fully logged in, **without the two-step code**.
- **Why it mattered:** two-step is there exactly for the case "someone got
  into my email". This would have quietly cancelled it.
- **Fix:** the reset session never touches the login cookie. It lives only in
  a 10-minute httpOnly cookie (`feenicks-password-reset`) whose path is
  `/api/auth/password-reset`, so no other route ever receives it. After the
  new password is saved, the account is logged out **on every device** and
  every remembered device is forgotten.
- **Where:** `identity.service.ts` (`verifyPasswordResetCode`,
  `completePasswordReset`).
- **Lesson:** a "convenience" session from another flow is still a session.
  Ask: what can someone do with it?

### A2. Users could have read their own PIN hash
- **Problem:** the first idea was "users can read their own `security_settings`
  row". That row holds the PIN hash.
- **Why it mattered:** a PIN has only 10,000 possibilities. With the hash, a
  thief holding a stolen session could try all of them on their own computer
  in seconds, and the 5-try lock would never see it.
- **Fix:** column-level rights. Users may read only the non-secret columns;
  `pin_hash`, the Forgot-PIN pass and the "forget devices" time are invisible
  to them. Proven online: `npm run check:rls`, "Kofi can't read any PIN hash,
  not even his own".
- **Where:** `supabase/migrations/20261223000002_identity.sql` and
  `20261225000003_devices_and_pin_reset.sql` (no grants on the new columns).
- **Lesson:** row-level security decides *which rows*; column rights decide
  *which parts of a row*. A money app needs both.

### A3. Two-step was opt-in per route
- **Problem:** the first `secureRoute` checked two-step only when a route
  asked for it. One forgotten option on a future money route would leave it
  open to anyone with only a password.
- **Fix:** **secure by default.** Every route that needs a login checks
  two-step unless it says `twoStep: "not-checked"`, and only one route does:
  the one where the two-step code is typed. Building a route with a security
  option that makes no sense (e.g. "recent PIN" without login) throws an error
  when the app starts, not later in production.
- **Where:** `src/server/platform/http/secureRoute.ts`.
- **Lesson:** the safe choice should be the one you get by doing nothing.

### A4. The Forgot-PIN email code could have belonged to someone else
- **Problem:** the code is checked with Supabase's normal email-code check.
  That check answers "this code is right for *some* account", not "for the
  person asking".
- **Why it mattered:** Kofi, logged in, could request a code for his own
  account, but type a code from *another* account he controls, and reset the
  PIN on the wrong account if we only trusted "the code was right".
- **Fix:** the account the code belongs to must equal the logged-in user, or
  the reset is refused (and written in the audit log). The extra Supabase
  session that the check creates is ended straight away. The pass that comes
  back is random, kept only as a fingerprint, works once, for 10 minutes.
- **Where:** `identity.service.ts` (`verifyPinResetCode`, `resetPinWithPass`).
- **Lesson:** "the secret is right" and "the secret is *yours*" are two
  different checks.

### A5. "Unlocked" was only known by the phone
- **Problem:** in demo mode, "the PIN was entered" lives in the browser. A
  hacked phone can claim anything.
- **Fix:** with demo mode off, "unlocked" is the server's `pin_verified_at`.
  Auto-lock (`POST /api/security/lock`), every new log-in and log-out clear
  it, so the PIN is truly asked again. Money routes will need a PIN in the
  last 5 minutes (`recentPin`), checked on the server.
- **Lesson:** anything the phone says is a request, never a fact.

### A6. Supabase has no "remember this device"
- **Problem:** the screen already offers "Remember this device" on the
  two-step page, but Supabase has no such feature.
- **Fix:** our own sealed cookie: `v1.<who and when>.<HMAC seal>`, signed with
  the server-only `TRUSTED_DEVICE_SECRET`, httpOnly, Secure, SameSite=Strict,
  sent only to `/api`, valid 30 days, tied to one user. It stops working when
  the user signs out other devices, resets the password, after 30 days, or if
  the secret is missing or changed. Seals are compared in constant time.
- **Where:** `src/server/platform/security/trustedDevice.ts` (6 tests).
- **Lesson:** when building your own security feature, list every way to end
  it before writing it.

### A7. `Get-Random` is not good enough for secrets
- **Problem:** the first PowerShell line given to the backend developer to make
  `TRUSTED_DEVICE_SECRET` used `Get-Random`, which is not a secure random
  source.
- **Fix:** replaced with `System.Security.Cryptography.RandomNumberGenerator`
  (48 random bytes, 64 characters), written straight into `.env.local` so the
  secret never appears on screen. See [7-setup-and-checks.md](7-setup-and-checks.md).
- **Lesson:** secrets come only from a *cryptographic* random source.

---

## B. Supabase limits

### B0. The online project sent 8-digit codes (found 25 Dec 2026)
- **Problem:** the online Supabase project was set to 8-digit email codes,
  while the screens and the server accept exactly 6. Every sign-up, reset
  and Forgot-PIN code would have failed in real mode. Codes also lasted 1
  hour, and Supabase allowed 6-character passwords with no rules.
- **How we found it:** `npx supabase config diff`, a read-only comparison of
  our config file with the online project, before changing anything.
- **Fix:** the settings now live in `supabase/config.jsonc`, matching the
  online project everywhere except the fixes; after the backend developer's yes, 6
  digits, 600 seconds and the password rules were pushed, and checked again.
- **Lesson:** settings clicked in a dashboard drift. Keep them in code and
  compare before trusting them.

### B0b. Custom emails are refused on the free plan
- **Problem:** `config push` was refused: "Email template modification is not
  available for free tier projects using the default email provider". The
  whole push was refused, so nothing was half-applied.
- **Why it matters:** Supabase's default emails contain a **link**, not the
  code our screens ask for. Real mode needs our templates.
- **Fix so far:** the other 4 settings were pushed from a temporary copy of
  the config without templates. The 3 templates stay ready in
  `supabase/templates/`. **Unblock:** our own email sender (SMTP), decision 16.

### B1. Codes can't be 4 digits
- **Problem:** the screens (demo) use 4-digit codes; Supabase's email codes
  are at least 6 digits.
- **Fix:** `VERIFICATION_CODE_LENGTH` is 4 in demo and 6 with demo mode off.
  The backend developer decided to keep 6 (decision of 25 Dec 2026). Can be changed.
- **Where:** `src/config/verification.ts`.

### B2. No SMS provider yet
- **Problem:** text-message codes (two-step by SMS, reset by SMS, Forgot PIN
  by SMS) need an SMS company we haven't chosen.
- **Fix:** with demo mode off, SMS options answer "not available yet";
  Forgot PIN uses an email code instead, and its screens say so (backend developer's
  request, 25 Dec 2026). The screen used to show the profile phone number,
  which the server doesn't keep yet, so in live mode it would have said
  "We'll text a code to your phone" with no number. It now shows the
  account's email.

### B3. The CLI refused to push a migration
- **Problem:** `supabase db push` asks "Y/n", which an agent can't answer
  (`HostedMutationConsentRequiredError`). The CLI v3 also works on a local
  database by default.
- **Fix:** always `--remote`; dry run first; push with `--yes` **only after
  the backend developer's yes**; then `npx supabase migration list --remote`.
- **Lesson:** the "Y/n" is a safety net. We replaced it with a human yes,
  not with nothing.

### B4. A one-time code check creates an extra session
- **Problem:** checking an email code with Supabase logs that account in,
  even when we only wanted to know "is the code right".
- **Fix:** we use a client with no cookies for these checks, and end the
  extra session at once (`admin.signOut(…, "local")`).

---

### B5. Vercel refuses request bodies over 4.5 MB
- **Problem:** phone photos are often 3–10 MB.
- **Fix:** the phone shrinks photos to at most 1600 px (about 0.3–1 MB)
  before sending (`src/lib/shrinkPhoto.ts`); the server refuses over 3 MB.
- **Smile ID (25 Dec 2026):** its sealed selfie package (a selfie, 6–8
  liveness frames, maybe the ID, as base64 text) can be several MB and can't
  be shrunk by us (it is sealed). The route accepts up to 4 MB, read only
  after the login checks (`secureRoute` option `maxBodyBytes`). Whether real
  packages fit is to be measured in the sandbox; if not, the fallback is a
  direct upload to private storage first, then a small "send it" call.

## C. Tools, the computer and the network

### C1. Docker can't run on the backend developer's computer
- **Problem:** the database privacy test (pgTAP,
  `supabase/tests/identity_rls.test.sql`) needs Docker Desktop.
- **Fix:** a second privacy check that needs no Docker:
  `npm run check:rls`. It makes two throwaway users on the online project,
  logs in as each through the public key and tries 16 forbidden things. 16 of
  16 refused on 25 Dec 2026. The pgTAP test stays, for when Docker works.
- **Where:** `scripts/check-rls.mjs`.

### C2. The network drops in the middle of things
- **Problem:** big downloads failed (`ECONNRESET`); one `git push` failed
  ("unexpected disconnect while reading sideband packet"); deleting one
  privacy-check test user failed ("fetch failed").
- **Fix:** retries everywhere it is safe: shallow clones, push retried (and
  checked against GitHub after), and `check-rls.mjs` now retries each test
  user deletion 3 times (a "not found" on retry counts as done). The left-over
  test user was found and deleted by hand: 0 left.
- **Lesson:** after a failure, check what actually happened before trying
  again: the first push said "Everything up-to-date" even though nothing had
  arrived.
- **Seen again (25 Dec 2026, live-mode test):** two log-ins failed with
  "Rate limit check failed: fetch failed" (our server couldn't reach
  Supabase for about 10 seconds). The server failed closed (no log-in) as
  designed; the next try worked. Scripts that call Supabase retry up to 3
  times.

### C3. vitest 5 refused `@types/node` 20
- **Problem:** `ERESOLVE` when installing vitest.
- **Fix:** moved `@types/node` to 22, instead of forcing the install with
  `--force`, which would hide real conflicts.

### C4. Supabase's assurance-level type was too wide
- **Problem:** TypeScript said the two-step level could be any string.
- **Fix:** a small `asLevel()` narrowing in `secureRouteLive.ts`: anything
  unknown counts as the weakest level (fail closed).

### C5. `.env.local` "isn't there"
- **Problem:** the backend developer couldn't see `.env.local` (or `.env`) in VS Code.
- **Why:** files starting with a dot are hidden in some views, and VS Code may
  have another copy of the project open, or hide the file through
  `files.exclude`.
- **Fix:** open the folder `C:\dev\NICHOLAS-COMPANY-FEENICKS1` itself; or
  Ctrl+P → `.env.local`; or `notepad C:\dev\NICHOLAS-COMPANY-FEENICKS1\.env.local`.
  The file is ignored by git (`.gitignore` line `.env*`), which is correct.

### C6. The secret was added twice
- **Problem:** the command that writes `TRUSTED_DEVICE_SECRET` was run twice,
  so `.env.local` had two lines.
- **Fix:** delete one (either). A check that shows only the length, never the
  secret, is in [7-setup-and-checks.md](7-setup-and-checks.md).

### C7. The dev server on port 3000 had stopped
- **Problem:** the browser check couldn't reach `localhost:3000`.
- **Fix:** we started our own preview on port 3100 for the check, then stopped
  it and removed its temporary launch file. Never stop someone else's server.

### C8. A safety check blocked a command containing `$argon2id$`
- **Problem:** a shell command holding test text that looked like an Argon2
  hash was blocked by the agent's safety check (`$` text misread).
- **Fix:** tests were added with the editor instead, using fake hashes with
  no `$` (`argon2id-fake-1234`). Nothing was deleted.

---

### C9. Two modules that would have needed each other
- **Problem:** `/api/me` lived in `identity`, but now must show KYC details;
  `kyc` already depends on `identity`.
- **Fix:** `/api/me` moved to `kyc`, which combines both. Dependencies go one
  way only (part 5, 5.10).

## D. Process and docs

### D1. Sorting the word list moved other rows
- **Problem:** re-sorting `docs/words.md` changed the order of rows that were
  already there, making the change hard to review.
- **Fix:** undone (`git checkout docs/words.md`); new words are inserted in
  their place without touching the rest.

### D2. A new section broke "see section 2.18" links
- **Problem:** inserting "Supabase settings to set by hand" before "Build
  order" would renumber it and break references in the module READMEs.
- **Fix:** the new section became 2.19, after Build order.
- **Lesson:** add new numbered sections at the end of a part.

### D3. Migrations on a money app need a human yes
- **Rule (backend developer):** each migration is explained in plain words, dry-run,
  approved, pushed, then listed. So far: 3 migrations, 3 yeses, all listed on
  both sides.
