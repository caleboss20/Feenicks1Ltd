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
| 23 Dec 2026 | **Every change documented** in `docs/` in the same commit, and pushed to GitHub | The founder must be able to explain it to the CEO |

## Open: needed before or during the build

| # | Question | Who decides | Blocks |
|---|---|---|---|
| 1 | **Paystack or Hubtel** for Mobile Money in and out? The company needs a business account | CEO | Money in (step 4) |
| 2 | **Who approves** ID checks and withdrawals? At least two people for money | CEO | KYC and withdrawals |
| 3 | Up to what amount may a withdrawal be **approved automatically**? | CEO | Withdrawals |
| 4 | **Email or phone** as the main login? (Today: email) | Founder + CEO | Accounts (step 2) |
| 5 | Real SMS and email from the start, or the demo "any code" until near launch? Which SMS provider (Hubtel, Arkesel)? | Founder | Accounts |
| 6 | **Rate-limit counters:** a Supabase table (simpler) or Upstash Redis (faster)? | Developer | Foundations |
| 7 | Do the six staff roles (part 2, 2.6) fit how the company works? | CEO | Staff console |

## Open: needed before real money

| # | Question | Who decides |
|---|---|---|
| 8 | **SEC Ghana licence:** which licence, and its number (`src/config/company.ts` says "To be confirmed") | CEO, lawyers |
| 9 | **Custodian bank** to hold client money apart from the company's | CEO |
| 10 | How returns are shown: declared monthly rates (today) or a fund price per day (NAV)? Rates of 5–12% a month must be backed by real investments and approved by the regulator | CEO, regulator |
| 11 | The company registration number and registered address (placeholders in `company.ts`) | CEO |
| 12 | `standardWindowDays` and the withdrawal minimum (marked `TODO(ceo)` in `withdrawalModel.ts`) | CEO |
