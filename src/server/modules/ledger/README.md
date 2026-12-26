# Module: `ledger`, every money movement

> **In simple words:** the company's book of accounts. Every movement is written twice (out of one account, into another) in pesewas, and balances are added up from it. THE ONLY MODULE THAT MAY WRITE MONEY.

| | |
|---|---|
| **Owner** | The backend developer, until the **Finance** team exists |
| **Built in** | Build step 4 (see [docs/2-backend-architecture.md](../../../../docs/2-backend-architecture.md), section 2.18) |
| **Status** | Empty: nothing built yet |
| **Replaces in the app** | walletService, transactionsService |

## Front door

Other modules may use only what `index.ts` exports. Never import another
file of this module from outside it (the ESLint border rule refuses it).
See [docs/5-code-organisation.md](../../../../docs/5-code-organisation.md).

## Files (once built)

`ledger.routes.ts`, `ledger.schema.ts`, `ledger.service.ts`, `ledger.rules.ts`,
`ledger.repository.ts`, `ledger.test.ts`, `index.ts`. Each opens with a comment
saying what it does and what it must never do.

## Tables

None yet. Every table comes in a migration in `supabase/migrations/`.
