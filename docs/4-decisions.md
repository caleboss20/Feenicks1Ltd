# Part 4: Decisions

> **In simple words:** what has been decided, what is still open, and who
> has to decide it. Code waits for the open items it depends on.

## Decided

| Date | Decision | Why |
|---|---|---|
| 23 Dec 2026 | **The design stays as it is.** The backend connects through the `…Service.ts` files only. Design changes only when the backend developer asks | The backend developer loves the current design |
| 23 Dec 2026 | **Supabase** for the database, login and file storage | Tested Postgres and Auth, row-level security, backups; the team already knows it |
| 23 Dec 2026 | **The backend lives in this Next.js project** (API routes) | One codebase, one deploy, same language |
| 23 Dec 2026 | **OWASP Top 10 (2025)** and ASVS level 2 as the security standard | Expected of any app that holds money and personal data |
| 23 Dec 2026 | **Every change documented** in `docs/` in the same commit, and pushed to GitHub after the backend developer says yes | The backend developer must be able to explain it to the CEO |
| 23 Dec 2026 | **The project lives in `C:\dev\NICHOLAS-COMPANY-FEENICKS1`**, outside OneDrive | OneDrive syncing thousands of package files is slow and can lock files mid-build |
| 23 Dec 2026 | A separate **Supabase project** for Feenicks1 (ref `ajkdfxmsqatcpiplfquv`), linked with the Supabase CLI | Its own data, keys and limits, never mixed with another app |
| 23 Dec 2026 | **`APP_ENV`** (local / staging / production) decides how strict the server is, not `NODE_ENV` | `NODE_ENV` is "production" for the public demo too; `APP_ENV=production` refuses demo mode |
| 23 Dec 2026 | **Rate-limit counters in a Supabase table** for now (was open question 6) | Simple, nothing extra to run; `rateLimit.ts` can switch to Redis alone if it gets busy |
| 23 Dec 2026 | **Migrations are pushed by the agent, after the backend developer says yes** to each one, shown in plain words with a dry run first (`npx supabase db push --remote --dry-run`) | The backend developer stays in control of every database change; the agent does the typing |
| 23 Dec 2026 | **PINs hashed with Argon2id** (`@node-rs/argon2`, 19 MiB, 2 passes: OWASP's minimum), not bcrypt | Argon2id is the current OWASP first choice; it needs memory as well as time, which slows guessing on special hardware |
| 23 Dec 2026 | **Two-step is checked on every logged-in route by default**; a route must say `twoStep: "not-checked"` to skip it, and only the two-step code route does | Secure by default: a new route that forgets still gets the check |
| 23 Dec 2026 | **Default until decided (question 4): email stays the main login** | It is what the screens already do |
| 23 Dec 2026 | **Default until decided (question 5): email codes come from Supabase Auth's own mailer** | Works today with no extra account. Before launch it needs our own email sender (custom SMTP), because the built-in one sends only a few emails an hour |
| 23 Dec 2026 | **Default until decided (question 5): everything SMS stays as in demo** (two-step by text, reset by text, Forgot PIN) until an SMS provider is chosen. With demo mode off these say "not available yet" | A code that is never checked is worse than no code |
| 25 Dec 2026 | **Email codes have 6 boxes with demo mode off** (was question 13). Demo keeps 4 | Supabase's codes can't be shorter than 6; 6 is also a little stronger |
| 25 Dec 2026 | **"Remember this device" for two-step, our own way** (was question 14): a sealed (HMAC-signed), httpOnly, Secure, SameSite=Strict cookie for 30 days, tied to the user, signed with the server-only `TRUSTED_DEVICE_SECRET`. "Sign out of other devices" and a password reset forget every remembered device | Supabase has no such feature; the screen already offers it |
| 25 Dec 2026 | **Forgot PIN by email code** while there is no SMS provider (was question 15). The code goes to the account's own email, through Supabase Auth; it unlocks the PIN and puts the tries back to 0 | Without it a locked PIN couldn't be reset at all |
| 25 Dec 2026 | **Forgot PIN says "email"**, in demo and live: "We'll email a 6-digit code to and***ley@gmail.com to confirm it's you." with an envelope picture instead of the text-message bubble | Backend developer's request; matches what live mode really does |
| 25 Dec 2026 | **KYC built with staff review first**: every ID check waits for a person with the `kyc_reviewer` role; a KYC provider plugs in later (decision 17). The customer carries on with profile, PIN and two-step while waiting; money waits for approval | Don't block the build on choosing a provider; how many fintechs launch |
| 25 Dec 2026 | **"Fill Your Profile" comes before the ID check** (backend developer, decision 19: "lets build the reorder well keeping same ui design"). New order: goals → profile → ID and selfie → You're all set → PIN → two-step. Every screen keeps its look, colours and wording. Migration 7 changes the order in the database; people part-way through sign-up land on a sensible screen (part 6, A0h) | Smile ID needs the customer's name when the selfie is sent |
| 25 Dec 2026 | **Selfie step uses Smile ID's standard camera** (backend developer): Smile ID's camera inside our selfie screen in **strict mode** (Enhanced SmartSelfie: active liveness with head-turn prompts), "Upload a selfie" removed (a gallery photo can't prove a live person), "We're checking your ID" instead of an instant "Face matched", and a consent screen with our logo and colours. Demo mode keeps today's screen | High-grade security against fake selfies, photos of photos and masks. Consent wording still needs the backend developer's and a lawyer's approval |
| 25 Dec 2026 | **Terms acceptances move to step 4**, with the packages table: the server must check package rules against real holdings, which only exist with the ledger | Avoids a half check now |
| 25 Dec 2026 | **Supabase login settings kept in code** (`supabase/config.jsonc`), pushed after a preview and a yes: 6-digit codes, 10 minutes, passwords 8+ with a letter and a number | Reviewable in git; the online project had 8-digit codes |
| 25 Dec 2026 | **Every build step works through the OWASP Top 10 (2025)**: risks named before coding, guards built as we go, the checklist ticked before committing, and the build log says which risks were handled | The backend developer's standing rule |

Questions 13 to 15 were decided by the backend developer on 25 Dec 2026 ("do the other
build"). **Any of them can still be changed**: say so, and the code follows.

## Open: needed before or during the build

| # | Question | Who decides | Blocks |
|---|---|---|---|
| 1 | **Paystack or Hubtel** for Mobile Money in and out? The company needs a business account | CEO | Money in (step 4) |
| 2 | **Who approves** ID checks and withdrawals? At least two people for money | CEO | KYC and withdrawals |
| 3 | Up to what amount may a withdrawal be **approved automatically**? | CEO | Withdrawals |
| 4 | **Email or phone** as the main login? (Today: email) | Backend developer + CEO | Accounts (step 2) |
| 5 | Real SMS and email from the start, or the demo "any code" until near launch? Which SMS provider (Hubtel, Arkesel)? | Backend developer | Accounts |
| 7 | Do the six staff roles (part 2, 2.6) fit how the company works? | CEO | Staff console |
| 17 | **Which KYC provider?** Must check the Ghana Card, match the selfie, check liveness, screen sanctions/PEP lists, and sign a data-processing agreement (Data Protection Act). Candidates: Smile ID, Youverify, Dojah, Prembly, Uqudo. **Recommended (25 Dec 2026): Smile ID**, Document Verification + AML. **Selfie screen decided by the backend developer:** Smile ID's camera in strict mode (see Decided, and [17 in detail](#decision-17-in-detail-smile-id) below). Still open: the contract, Ghana access, sandbox keys, consent wording. Until then a person on staff reviews every check | CEO (provider, contract) + backend developer (selfie screen) | Automatic checks; the code waits in `kyc.provider.ts` |
| 19b | **Suggestion, not approved:** add "as on your ID" wording to "Fill Your Profile" so the name matches the card exactly (Smile ID marks a mismatch "attention"). The full-name field's placeholder already reads "Full name (as on your ID)"; this would add more emphasis. A wording change, so it needs the backend developer | Backend developer | Nothing (fewer "attention" results if added) |
| 18 | **Who are the first `kyc_reviewer`s**, and how is a rejected customer told what to redo? The backend developer will be the first reviewer (25 Dec 2026; can change at any time with `npm run staff:role`). Built: the staff review page `/ops/kyc`, separate staff accounts and the staff log-in `/ops/login` (backend developer, 25 Dec 2026: "like the real thing", in the same app). Still open: the backend developer's staff account (created in the Supabase dashboard, then `make-staff` and `grant`), and a customer screen for "what to redo" (design) | CEO + backend developer | Rejections before launch |
| 16 | **Which email sender (SMTP)?** e.g. Resend, Brevo, SendGrid, Amazon SES, Zoho; plus the address emails come from (e.g. `no-reply@<our domain>`), which needs the company's domain. The alternative is Supabase's paid plan | Backend developer + CEO | **Real mode**: without it, Supabase sends links instead of codes |

## Decision 17 in detail: Smile ID

> **In simple words:** we read Smile ID's documentation (docs.usesmileid.com,
> V3) on 25 Dec 2026. It can check Ghanaian IDs and selfies and screen
> customers against sanctions lists. Its camera has to take the selfie (to
> prove a live person), so the selfie step will use Smile ID's camera inside
> our own screen, in our colours. This is the plan, waiting for the CEO and
> the backend developer.

**Products for us**

| Product | What it checks | Ghana | Plan |
|---|---|---|---|
| Document Verification | The card is genuine (security features, barcode), reads its details, matches the selfie to the card photo, liveness | ✅ Ghana Card (`IDENTITY_CARD`), driving licence, passport, resident permit | **Use first.** Fits the photos we already collect |
| Biometric KYC | Looks up the ID number with the NIA and matches the selfie to the NIA photo | ⚠️ Ghana "available upon request" | Later, after asking Smile ID. Needs the Ghana Card number, which our screens don't ask for yet (a design change) |
| Enhanced Document Verification | Document checks plus a lookup with the issuer | ❌ Kenya and South Africa only | No |
| One-Time AML / AML Monitoring | Sanctions, PEPs, enforcement actions, adverse media | Global lists | **Use.** Monitoring is better: it warns us if a customer appears on a list later |
| Smile Links | A hosted verification page on Smile ID's site | | Fallback only: the customer leaves our app, and the return link can be faked |

**How it fits the app (selfie screen approved by the backend developer on 25 Dec 2026)**

- **Smile ID's web components with "submit from your backend".** Our own
  screens stay (intro, ID photos, selfie instructions). Only the live camera
  view is Smile ID's, inside our page, with our brand green
  (`theme-color` `#1f5e45`, `brand-600`), no "Powered by Smile ID" footer
  (`hide-attribution`), their instructions screen switched off
  (`hide-instructions`), wording overridden in our tone, and **strict mode**
  (`use-strict-mode`: active liveness with head-turn prompts).
- **No "Upload a selfie" fallback**: liveness needs a live camera. A customer
  whose camera doesn't work uses another phone or asks support.
- **After the selfie:** "We're checking your ID", then on to the profile; the
  result arrives later (a notification when it's decided).
- The camera hands back a **sealed package** (selfie, liveness frames,
  consent record). Our server records it, then sends it to Smile ID. We can
  forward it but not read or change it.
- **Consent:** the sealed package carries the customer's consent. The wording
  needs the backend developer's (and a lawyer's) approval.
- **To confirm with Smile ID before building:** whether our own ID photos
  can be sent with their sealed selfie package, or their camera must also
  take the ID photos.

**Results, and what we do with each (rules for the backend developer and CEO to agree)**

| Smile ID `status` | Meaning | Proposed action |
|---|---|---|
| `clear` (and AML clear) | ID genuine, face matches, live, no fraud signals | Approve automatically |
| `attention` (`medium_risk`), or any AML match | Clean but scored medium risk, or a possible list match | A `kyc_reviewer` decides |
| `block` (`face_verification_failed`, `spoof_detected`, `high_risk`, …) | Do not proceed | Suggest rejecting; a reviewer confirms and writes the reason for the customer |
| `error` (`image_unavailable_or_invalid`, `service_unavailable`, …) | Couldn't be checked | Retry, or send to a reviewer |

**Security rules for the build (OWASP A01, A06, A08, A09)**

- **The webhook signature doesn't cover the message body** (an HMAC over the
  timestamp and our partner ID only). So a webhook is only a notification:
  the server then fetches the real result from Smile ID's API by `job_id`
  with our key, and refuses old timestamps.
- Deliveries come **at least once and in any order** (up to 3 retries):
  record each `job_id` once (idempotent) and answer 2xx within 35 seconds.
  Keep the raw delivery in `webhook_events`.
- Keys (partner ID, API key) only in env variables, never in code or chat.
  Sandbox first, then production keys.
- The adapter changes from "answer now" to "send now, answer later":
  `kyc.provider.ts` keeps the `job_id`; a new webhook route records the result.
  Staff review stays as the fallback when Smile ID is down.

**Server side built (25 Dec 2026, migration 6), switched off**

The server part is done and waits behind `KYC_PROVIDER=smileid` (default
`manual`): settings check, camera session route, captured-package route,
webhook, verdict for the reviewer ([part 8](8-what-each-part-does.md),
[API](api/account-and-kyc.md#the-selfie-with-smile-id-only-with-kyc_providersmileid)).
Staff still decide; automatic approval waits for the rules above. Still
needed before switching it on: sandbox keys, the
consent screen and Smile ID's camera on the selfie screen (frontend, with the
backend developer), and a sandbox test on a Vercel preview (package size against the
4.5 MB limit, the webhook header names, our ID photos versus their camera).

**Business steps before any code (CEO)**

1. Ask Smile ID to enable Ghana (and NIA lookups if we want Biometric KYC).
2. Sign the contract and a data-processing agreement (Data Protection Act).
3. Get sandbox keys (a free Smile ID sandbox account); the backend developer tries the new selfie step on a phone before it goes live.
4. The backend developer (and a lawyer) approve the consent wording.

## Open: needed before real money

| # | Question | Who decides |
|---|---|---|
| 8 | **SEC Ghana licence:** which licence, and its number (`src/config/company.ts` says "To be confirmed") | CEO, lawyers |
| 9 | **Custodian bank** to hold client money apart from the company's | CEO |
| 10 | How returns are shown: declared monthly rates (today) or a fund price per day (NAV)? Rates of 5–12% a month must be backed by real investments and approved by the regulator | CEO, regulator |
| 11 | The company registration number and registered address (placeholders in `company.ts`) | CEO |
| 12 | `standardWindowDays` and the withdrawal minimum (marked `TODO(ceo)` in `withdrawalModel.ts`) | CEO |
