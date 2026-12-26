# Module: `payments`, money in

> **In simple words:** Mobile Money payments into a portfolio: asking the provider to charge the phone on the account, and the provider's webhook saying it was paid.

| | |
|---|---|
| **Owner** | The backend developer, until the **Payments** team exists |
| **Built in** | Build step 4 (see [docs/2-backend-architecture.md](../../../../docs/2-backend-architecture.md), section 2.18) |
| **Status** | Empty: nothing built yet |
| **Replaces in the app** | paymentService |

## Front door

Other modules may use only what `index.ts` exports. Never import another
file of this module from outside it (the ESLint border rule refuses it).
See [docs/5-code-organisation.md](../../../../docs/5-code-organisation.md).

## Files (once built)

`payments.routes.ts`, `payments.schema.ts`, `payments.service.ts`, `payments.rules.ts`,
`payments.repository.ts`, `payments.test.ts`, `index.ts`. Each opens with a comment
saying what it does and what it must never do.

## Tables

None yet. Every table comes in a migration in `supabase/migrations/`.
