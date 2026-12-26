# Module: `documents`, statements and letters

> **In simple words:** account statements and proof-of-funds letters, each with a number the server issues, and the /verify page's check.

| | |
|---|---|
| **Owner** | The backend developer, until the **Operations** team exists |
| **Built in** | Build step 6 (see [docs/2-backend-architecture.md](../../../../docs/2-backend-architecture.md), section 2.18) |
| **Status** | Empty: nothing built yet |
| **Replaces in the app** | statementService |

## Front door

Other modules may use only what `index.ts` exports. Never import another
file of this module from outside it (the ESLint border rule refuses it).
See [docs/5-code-organisation.md](../../../../docs/5-code-organisation.md).

## Files (once built)

`documents.routes.ts`, `documents.schema.ts`, `documents.service.ts`, `documents.rules.ts`,
`documents.repository.ts`, `documents.test.ts`, `index.ts`. Each opens with a comment
saying what it does and what it must never do.

## Tables

None yet. Every table comes in a migration in `supabase/migrations/`.
