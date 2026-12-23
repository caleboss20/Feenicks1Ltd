# Module: `identity`, accounts and log-in

> **In simple words:** who a person is: sign-up, log-in, sessions, the PIN, two-step codes, fingerprint and the devices they use.

| | |
|---|---|
| **Owner** | The founder, until the **Security** team exists |
| **Built in** | Build step 2 (see [docs/2-backend-architecture.md](../../../../docs/2-backend-architecture.md), section 2.18) |
| **Status** | Empty: nothing built yet |
| **Replaces in the app** | authService, passwordResetService, securityService, profileService |

## Front door

Other modules may use only what `index.ts` exports. Never import another
file of this module from outside it (the ESLint border rule refuses it).
See [docs/5-code-organisation.md](../../../../docs/5-code-organisation.md).

## Files (once built)

`identity.routes.ts`, `identity.schema.ts`, `identity.service.ts`, `identity.rules.ts`,
`identity.repository.ts`, `identity.test.ts`, `index.ts`. Each opens with a comment
saying what it does and what it must never do.

## Tables

None yet. Every table comes in a migration in `supabase/migrations/`.
