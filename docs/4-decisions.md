# Part 4: Decisions

> **In simple words:** what has been decided, what is still open, and who
> has to decide it. Code waits for the open items it depends on.

## Decided

| Date | Decision | Why |
|---|---|---|
| 23 Dec 2026 | **The design stays as it is.** The backend connects through the `…Service.ts` files only. Design changes only when the founder asks | The founder loves the current design |
| 23 Dec 2026 | **Supabase** for the database, login and file storage | Tested Postgres and Auth, row-level security, backups; the team already knows it |
| 23 Dec 2026 | **The backend lives in this Next.js project** (API routes) | One codebase, one deploy, same language |
| 23 Dec 2026 | **OWASP Top 10 (2025)** and ASVS level 2 as the security standard | Expected of any app that holds money and personal data |
| 23 Dec 2026 | **Every change documented** in `docs/` in the same commit, and pushed to GitHub after the founder says yes | The founder must be able to explain it to the CEO |
| 23 Dec 2026 | **The project lives in `C:\dev\NICHOLAS-COMPANY-FEENICKS1`**, outside OneDrive | OneDrive syncing thousands of package files is slow and can lock files mid-build |
| 23 Dec 2026 | A separate **Supabase project** for Feenicks1 (ref `ajkdfxmsqatcpiplfquv`), linked with the Supabase CLI | Its own data, keys and limits, never mixed with another app |
| 23 Dec 2026 | **`APP_ENV`** (local / staging / production) decides how strict the server is, not `NODE_ENV` | `NODE_ENV` is "production" for the public demo too; `APP_ENV=production` refuses demo mode |
| 23 Dec 2026 | **Rate-limit counters in a Supabase table** for now (was open question 6) | Simple, nothing extra to run; `rateLimit.ts` can switch to Redis alone if it gets busy |
| 23 Dec 2026 | **Migrations are pushed by the agent, after the founder says yes** to each one, shown in plain words with a dry run first (`npx supabase db push --remote --dry-run`) | The founder stays in control of every database change; the agent does the typing |
| 23 Dec 2026 | **PINs hashed with Argon2id** (`@node-rs/argon2`, 19 MiB, 2 passes: OWASP's minimum), not bcrypt | Argon2id is the current OWASP first choice; it needs memory as well as time, which slows guessing on special hardware |
| 23 Dec 2026 | **Two-step is checked on every logged-in route by default**; a route must say `twoStep: "not-checked"` to skip it, and only the two-step code route does | Secure by default: a new route that forgets still gets the check |
| 23 Dec 2026 | **Default until decided (question 4): email stays the main login** | It is what the screens already do |
| 23 Dec 2026 | **Default until decided (question 5): email codes come from Supabase Auth's own mailer** | Works today with no extra account. Before launch it needs our own email sender (custom SMTP), because the built-in one sends only a few emails an hour |
| 23 Dec 2026 | **Default until decided (question 5): everything SMS stays as in demo** (two-step by text, reset by text, Forgot PIN) until an SMS provider is chosen. With demo mode off these say "not available yet" | A code that is never checked is worse than no code |
| 25 Dec 2026 | **Email codes have 6 boxes with demo mode off** (was question 13). Demo keeps 4 | Supabase's codes can't be shorter than 6; 6 is also a little stronger |
| 25 Dec 2026 | **"Remember this device" for two-step, our own way** (was question 14): a sealed (HMAC-signed), httpOnly, Secure, SameSite=Strict cookie for 30 days, tied to the user, signed with the server-only `TRUSTED_DEVICE_SECRET`. "Sign out of other devices" and a password reset forget every remembered device | Supabase has no such feature; the screen already offers it |
| 25 Dec 2026 | **Forgot PIN by email code** while there is no SMS provider (was question 15). The code goes to the account's own email, through Supabase Auth; it unlocks the PIN and puts the tries back to 0 | Without it a locked PIN couldn't be reset at all |
| 25 Dec 2026 | **Forgot PIN says "email"**, in demo and live: "We'll email a 6-digit code to and***ley@gmail.com to confirm it's you." with an envelope picture instead of the text-message bubble | Founder's request; matches what live mode really does |
| 25 Dec 2026 | **KYC built with staff review first**: every ID check waits for a person with the `kyc_reviewer` role; a KYC provider plugs in later (decision 17). The customer carries on with profile, PIN and two-step while waiting; money waits for approval | Don't block the build on choosing a provider; how many fintechs launch |
| 25 Dec 2026 | **Terms acceptances move to step 4**, with the packages table: the server must check package rules against real holdings, which only exist with the ledger | Avoids a half check now |
| 25 Dec 2026 | **Supabase login settings kept in code** (`supabase/config.jsonc`), pushed after a preview and a yes: 6-digit codes, 10 minutes, passwords 8+ with a letter and a number | Reviewable in git; the online project had 8-digit codes |
| 25 Dec 2026 | **Every build step works through the OWASP Top 10 (2025)**: risks named before coding, guards built as we go, the checklist ticked before committing, and the build log says which risks were handled | The founder's standing rule |

Questions 13 to 15 were decided by the founder on 25 Dec 2026 ("do the other
build"). **Any of them can still be changed**: say so, and the code follows.

## Open: needed before or during the build

| # | Question | Who decides | Blocks |
|---|---|---|---|
| 1 | **Paystack or Hubtel** for Mobile Money in and out? The company needs a business account | CEO | Money in (step 4) |
| 2 | **Who approves** ID checks and withdrawals? At least two people for money | CEO | KYC and withdrawals |
| 3 | Up to what amount may a withdrawal be **approved automatically**? | CEO | Withdrawals |
| 4 | **Email or phone** as the main login? (Today: email) | Founder + CEO | Accounts (step 2) |
| 5 | Real SMS and email from the start, or the demo "any code" until near launch? Which SMS provider (Hubtel, Arkesel)? | Founder | Accounts |
| 7 | Do the six staff roles (part 2, 2.6) fit how the company works? | CEO | Staff console |
| 17 | **Which KYC provider?** Must check the Ghana Card against the NIA record, match the selfie, check liveness, screen sanctions/PEP lists, and sign a data-processing agreement (Data Protection Act). Candidates: Smile ID, Youverify, Dojah, Prembly, Uqudo. Until then a person on staff reviews every check | CEO | Automatic checks; the code waits in `kyc.provider.ts` |
| 18 | **Who are the first `kyc_reviewer`s**, and how is a rejected customer told what to redo? (Today the reason is stored; the app has no screen for it yet: a design change for the founder) | CEO + founder | Rejections before launch |
| 16 | **Which email sender (SMTP)?** e.g. Resend, Brevo, SendGrid, Amazon SES, Zoho; plus the address emails come from (e.g. `no-reply@<our domain>`), which needs the company's domain. The alternative is Supabase's paid plan | Founder + CEO | **Real mode**: without it, Supabase sends links instead of codes |

## Open: needed before real money

| # | Question | Who decides |
|---|---|---|
| 8 | **SEC Ghana licence:** which licence, and its number (`src/config/company.ts` says "To be confirmed") | CEO, lawyers |
| 9 | **Custodian bank** to hold client money apart from the company's | CEO |
| 10 | How returns are shown: declared monthly rates (today) or a fund price per day (NAV)? Rates of 5–12% a month must be backed by real investments and approved by the regulator | CEO, regulator |
| 11 | The company registration number and registered address (placeholders in `company.ts`) | CEO |
| 12 | `standardWindowDays` and the withdrawal minimum (marked `TODO(ceo)` in `withdrawalModel.ts`) | CEO |
