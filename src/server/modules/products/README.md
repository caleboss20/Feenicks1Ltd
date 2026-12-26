# Module: `products`, the portfolios

> **In simple words:** the four portfolios, their ranges, cycles, fees and the rate declared for each period. Read from the database so the company can change rates without a new app release.

| | |
|---|---|
| **Owner** | The backend developer, until the **Investments** team exists |
| **Built in** | Build step 4 (see [docs/2-backend-architecture.md](../../../../docs/2-backend-architecture.md), section 2.18) |
| **Status** | Empty: nothing built yet |
| **Replaces in the app** | investmentPackages.ts (read from the database instead) |

## Front door

Other modules may use only what `index.ts` exports. Never import another
file of this module from outside it (the ESLint border rule refuses it).
See [docs/5-code-organisation.md](../../../../docs/5-code-organisation.md).

## Files (once built)

`products.routes.ts`, `products.schema.ts`, `products.service.ts`, `products.rules.ts`,
`products.repository.ts`, `products.test.ts`, `index.ts`. Each opens with a comment
saying what it does and what it must never do.

## Tables

None yet. Every table comes in a migration in `supabase/migrations/`.
