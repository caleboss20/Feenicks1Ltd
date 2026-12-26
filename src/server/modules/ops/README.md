# Module: `ops`, staff tools

> **In simple words:** staff roles, maker-checker approvals and the operations console at /ops.

| | |
|---|---|
| **Owner** | The backend developer, until the **Operations** team exists |
| **Built in** | Build step 7 (see [docs/2-backend-architecture.md](../../../../docs/2-backend-architecture.md), section 2.18) |
| **Status** | Empty for now. Staff log-in lives in `identity` (`/api/ops/auth/…`), ID review in `kyc` (`/api/ops/kyc…`), the staff screens in `src/features/ops`. Maker-checker and the full console come here in build step 7 |
| **Replaces in the app** | nothing yet (new, staff only) |

## Front door

Other modules may use only what `index.ts` exports. Never import another
file of this module from outside it (the ESLint border rule refuses it).
See [docs/5-code-organisation.md](../../../../docs/5-code-organisation.md).

## Files (once built)

`ops.routes.ts`, `ops.schema.ts`, `ops.service.ts`, `ops.rules.ts`,
`ops.repository.ts`, `ops.test.ts`, `index.ts`. Each opens with a comment
saying what it does and what it must never do.

## Tables

None yet. Every table comes in a migration in `supabase/migrations/`.
