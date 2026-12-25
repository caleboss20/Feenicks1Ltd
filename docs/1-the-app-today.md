# Part 1: The app today (the frontend)

> **In simple words:** the frontend is everything that runs on the person's
> phone: the screens, buttons and forms. It is finished. Right now it pretends
> to have a server by keeping accounts inside the phone's browser ("demo
> mode"). Our job is to give it a real server **without changing any screen**.

## 1.1 What the app is

Feenicks1 is a mobile-first investment app for Ghana. A person signs up,
proves who they are, chooses one of four portfolios, pays in with Mobile
Money (MoMo), watches their returns and withdraws under published rules. It
installs on a phone like a normal app (a **PWA**, see [words.md](words.md)).

**Built with:**

| Tool | What it does here |
|---|---|
| **Next.js 16** | The framework: pages, routing, and later our API routes |
| **React 19** | Builds the screens out of small pieces called components |
| **TypeScript** | JavaScript with types, so mistakes like a missing field are caught before running |
| **Tailwind CSS 4** | The styling (colours, spacing) written as short class names |
| **zustand** | Small memory stores that keep data between screens of a multi-step flow |
| **zod** | Checks that what a user typed has the right shape (e.g. a valid email) |
| **react-hook-form** | Runs the forms and their error messages |
| **jspdf, write-excel-file, qrcode** | Make PDF and Excel statements, and QR codes |

## 1.2 The folders

```
src/
├── app/          The URLs. Each folder is a page (thin: it just shows a Screen)
│   ├── (auth)/      login, sign-up, verify email, forgot password
│   ├── kyc/         identity checks: goals, ID, selfie, residency, profile
│   ├── security/    PIN, two-factor, forgot PIN
│   ├── (app)/       the app itself: dashboard, invest, withdraw, transactions…
│   ├── legal/       terms, privacy, fees
│   └── verify/      check that a statement or letter is genuine
├── features/     The real code, one folder per feature (screens + logic + service)
├── components/   Pieces shared by many screens (buttons, keypad, dialogs)
├── config/       Settings in one place: routes, company details, demo mode
├── lib/          Small helpers: money formatting, phone numbers, TOTP, WebAuthn
├── stores/       App-wide memory (e.g. "onboarding finished")
└── demo/         ⚠️ The pretend backend. Deleted once the real API is live
```

Folders in brackets like `(auth)` are **route groups**: they group pages
without appearing in the URL. `/login` lives in `app/(auth)/login`.

## 1.3 The most important idea: the service layer

> **In simple words:** screens never talk to data directly. They always ask
> a "service" file. Today the service answers from the demo store. Soon it
> will ask our server. The screens can't tell the difference, which is why
> the design never has to change.

```
WithdrawScreen.tsx ──calls──▶ withdrawalService.requestWithdrawal({ amount, network })
                                       │
                          IS_DEMO_MODE?│
                       yes ┌───────────┴───────────┐ no
                           ▼                       ▼
                  demo/demoAccounts.ts     fetch("/api/withdrawals")   ◀── we build this
                  (in the browser)         (our server)
```

Every service returns the same simple shape, so screens handle every answer
the same way:

```ts
{ ok: true, withdrawal: { … } }                       // it worked
{ ok: false, message: "You can withdraw up to GH₵ 520.00." }  // it didn't, and why
```

**The 15 service files** (each has `TODO(api)` comments naming the exact
endpoint to build, 87 in all):

| Service | What it covers |
|---|---|
| `auth/authService.ts` | sign-up, email code, log-in, two-step log-in, log-out |
| `forgot-password/passwordResetService.ts` | reset a forgotten password |
| `kyc/kycService.ts` | investment goals, residency, ID photos, selfie, profile |
| `investor-profile/investorProfileService.ts` | the risk questionnaire result |
| `account/profileService.ts` | username and profile photo |
| `security/securityService.ts` | PIN, SMS 2FA, authenticator app, fingerprint, app lock |
| `packages/investmentService.ts` | accepting a portfolio's terms |
| `payments/paymentService.ts` | Mobile Money payment in |
| `withdraw/withdrawalService.ts` | withdrawal requests and their status |
| `transactions/transactionsService.ts` | the list of money movements |
| `wallets/walletService.ts` | one wallet per portfolio |
| `statements/statementService.ts` | statements, proof-of-funds letters, verification |
| `notifications/notificationsService.ts` | the notification list |
| `referrals/referralService.ts` | invite codes and rewards |
| `support/supportService.ts` | messages to the support team |

**Why it was built this way:** if screens called the server directly, a
change of server (or a bug in it) would mean editing dozens of screens. With
one service per feature, only one file changes, and it can be tested alone.

## 1.4 Demo mode

> **In simple words:** a switch that lets the whole app work with no server,
> so it can be shown and tested today.

- The switch: `NEXT_PUBLIC_DEMO_MODE` in `.env.local` (`src/config/demoMode.ts`).
  `true` (the default) = demo; `false` = use the real server.
- In demo mode, accounts live in the browser's **localStorage**
  (`feenicks1-demo-accounts`), any verification code of the right length is
  accepted, and payments and withdrawals approve themselves after a few
  seconds so every step can be seen.
- Even in demo mode, passwords and PINs are stored only as salted **PBKDF2
  hashes** (see [words.md](words.md)), never as typed.

**When it fails / the danger:** if demo mode were left on at launch, anyone
could pass any code and the "money" would live in their own browser, where
they could edit it. ⚠️ It **must** be `false` in production. The backend
plan adds a check that refuses to start the server in production with demo
mode on.

## 1.5 How an account moves through sign-up

> **In simple words:** a new user goes through steps in a fixed order, and
> the app remembers which step they reached, so they carry on where they
> left off, even on another phone (once the server stores it).

```
verify-email → kyc-investment-goals → kyc-profile → kyc-verify-identity
            → create-pin → two-factor → complete
```

- The profile comes **before** the ID check (decision 19, 25 Dec 2026):
  Smile ID needs the customer's name when the selfie is sent. Screens:
  goals → Fill Your Profile → Verify your identity → residency → ID photos →
  selfie → You're all set → PIN.

- Defined in `features/auth/accountProgress.ts`. Steps only move **forward**.
- After log-in, `getRouteForStep(step)` sends the user to the right screen.
- When `complete`: every later log-in goes **Enter PIN → Dashboard**.

## 1.6 Guards on the phone (and why they are not enough)

| Guard | File | What it does |
|---|---|---|
| `RequireLogin` | `features/auth/RequireLogin.tsx` | `/kyc` and `/security` pages: not logged in → sent to Log in |
| `AppLockGuard` | `features/security/AppLockGuard.tsx` | `(app)` pages: must be logged in, registered and unlocked with the PIN |
| Auto-lock | `features/security/appLock.ts` | Locks after **5 minutes** with no taps (`AUTO_LOCK_AFTER_MS`) |

⚠️ **These only protect the screens, not the data.** Anyone can skip code
running on their own phone. The real protection is on the server: every API
route checks the user again (part 2, section 2.5). The guards are there for a
smooth experience, not for security.

## 1.7 Where the money rules live

> **In simple words:** each money rule is written once, in one file, and
> every screen reads it from there. When the CEO changes a rule, one number
> changes.

**The four portfolios** (`features/packages/investmentPackages.ts`):

| Portfolio | Code | Range (GH₵) | Cycle | Gross return a month | Fee (points) |
|---|---|---|---|---|---|
| Mutual Fund Capital | MFC | 140.00 – 499.99 | 28 days | 5–10% | 2 |
| InvestWise Capital | IC | 500.00 – 4,999.99 | 28 days | 5–10% | 4 |
| Agribusiness Capital | ABC | 5,000.00 – 9,999.99 | 3 months | 7–10% | 4 |
| Real Estate Pool Fund | REPF | 10,000.00 – 100,000.00 | 6 months | 8–12% | 4 |

**A return, worked out with real numbers** (`ReturnBreakdown` in
`features/transactions/transactionModel.ts`):

```
Invested:      GH₵ 1,500 in InvestWise, for 1 month, at a 7.5% gross rate
Gross profit:  1,500 × 7.5% × 1        = GH₵ 112.50
Fee:           1,500 × 4 points × 1    = GH₵  60.00   (never more than the gross profit)
Paid to them:  112.50 − 60.00          = GH₵  52.50   (= 3.5% net)
```

**Withdrawals** (`features/withdraw/withdrawalModel.ts`, `WITHDRAWAL_RULES`):

| Kind | When | Fee |
|---|---|---|
| Pre-investment | within **72 hours** of the first deposit | free, all of it can come back |
| Standard | in the **3 days** after a cycle ends | free |
| Express | any other time | **1%** on top |

Worked example (express): they ask for GH₵ 500. They receive GH₵ 500. The
fee is 500 × 1% = GH₵ 5, so GH₵ 505 leaves their account. Each request goes
**requested → approved → paid**.

**Other rules:** one portfolio per investor (`packagePolicy.ts`); a referral
earns **100 points = GH₵ 100** when the friend's first investment completes
(`referralService.ts`); a MoMo approval prompt waits **2 minutes**, and can be
re-sent after **30 seconds** (`paymentModel.ts`).

**Why one place:** if the 1% fee were typed in five screens, one day four
would say 1% and one would say 1.2%, and an investor would be charged
something different from what they were shown. That breaks trust and the law.

## 1.8 Security already in the frontend

- **Security headers** on every page (`next.config.ts`): no framing by other
  sites (stops clickjacking), HTTPS only (HSTS), no MIME guessing, strict
  referrer, camera allowed for our own site only (for the selfie).
- `poweredByHeader: false`: the server doesn't announce "Next.js" to scanners.
- No secrets in `localStorage` (see the warning in `stores/useAppStore.ts`).
- Log-in failures show one message for every case, so attackers can't learn
  which emails have accounts.
- Real 2FA maths already exists: TOTP codes (`lib/totp.ts`, RFC 6238) and
  fingerprint/Face ID (`lib/webAuthn.ts`).

## 1.9 What the frontend still needs from the backend

Everything marked `TODO(api)`. In short: real accounts and sessions, real
codes by email and SMS, ID photos stored safely, real MoMo payments in and
out, returns calculated by the server, statements numbered and signed by the
server, and notifications sent by the server. Part 2 explains how.
