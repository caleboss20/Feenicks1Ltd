# Module: `engagement`, staying in touch

> **In simple words:** notifications, referral codes and rewards, and support messages.

| | |
|---|---|
| **Owner** | The backend developer, until the **Customer** team exists |
| **Built in** | Build step 6 (see [docs/2-backend-architecture.md](../../../../docs/2-backend-architecture.md), section 2.18) |
| **Status** | Empty: nothing built yet |
| **Replaces in the app** | notificationsService, referralService, supportService |

## Front door

Other modules may use only what `index.ts` exports. Never import another
file of this module from outside it (the ESLint border rule refuses it).
See [docs/5-code-organisation.md](../../../../docs/5-code-organisation.md).

## Files (once built)

`engagement.routes.ts`, `engagement.schema.ts`, `engagement.service.ts`, `engagement.rules.ts`,
`engagement.repository.ts`, `engagement.test.ts`, `index.ts`. Each opens with a comment
saying what it does and what it must never do.

## Tables

None yet. Every table comes in a migration in `supabase/migrations/`.
