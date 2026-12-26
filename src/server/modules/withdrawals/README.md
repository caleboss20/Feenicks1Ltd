# Module: `withdrawals`, money out

> **In simple words:** withdrawal requests, their approval by two different staff, and the payout to the investor's MoMo number.

| | |
|---|---|
| **Owner** | The backend developer, until the **Payments** team exists |
| **Built in** | Build step 5 (see [docs/2-backend-architecture.md](../../../../docs/2-backend-architecture.md), section 2.18) |
| **Status** | Empty: nothing built yet |
| **Replaces in the app** | withdrawalService |

## Front door

Other modules may use only what `index.ts` exports. Never import another
file of this module from outside it (the ESLint border rule refuses it).
See [docs/5-code-organisation.md](../../../../docs/5-code-organisation.md).

## Files (once built)

`withdrawals.routes.ts`, `withdrawals.schema.ts`, `withdrawals.service.ts`, `withdrawals.rules.ts`,
`withdrawals.repository.ts`, `withdrawals.test.ts`, `index.ts`. Each opens with a comment
saying what it does and what it must never do.

## Tables

None yet. Every table comes in a migration in `supabase/migrations/`.
