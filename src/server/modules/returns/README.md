# Module: `returns`, profit each period

> **In simple words:** calculating each investor's return from the period's declared rate, with its full breakdown, and posting it to the ledger.

| | |
|---|---|
| **Owner** | The backend developer, until the **Investments** team exists |
| **Built in** | Build step 5 (see [docs/2-backend-architecture.md](../../../../docs/2-backend-architecture.md), section 2.18) |
| **Status** | Empty: nothing built yet |
| **Replaces in the app** | the demo's sample returns |

## Front door

Other modules may use only what `index.ts` exports. Never import another
file of this module from outside it (the ESLint border rule refuses it).
See [docs/5-code-organisation.md](../../../../docs/5-code-organisation.md).

## Files (once built)

`returns.routes.ts`, `returns.schema.ts`, `returns.service.ts`, `returns.rules.ts`,
`returns.repository.ts`, `returns.test.ts`, `index.ts`. Each opens with a comment
saying what it does and what it must never do.

## Tables

None yet. Every table comes in a migration in `supabase/migrations/`.
