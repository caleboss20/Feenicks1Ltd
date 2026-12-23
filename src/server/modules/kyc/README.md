# Module: `kyc`, identity checks

> **In simple words:** proving a person is real before they invest: Ghana Card, selfie, proof of residency, the investor risk profile and which terms they accepted.

| | |
|---|---|
| **Owner** | The founder, until the **Compliance** team exists |
| **Built in** | Build step 3 (see [docs/2-backend-architecture.md](../../../../docs/2-backend-architecture.md), section 2.18) |
| **Status** | Empty: nothing built yet |
| **Replaces in the app** | kycService, investorProfileService, investmentService (terms) |

## Front door

Other modules may use only what `index.ts` exports. Never import another
file of this module from outside it (the ESLint border rule refuses it).
See [docs/5-code-organisation.md](../../../../docs/5-code-organisation.md).

## Files (once built)

`kyc.routes.ts`, `kyc.schema.ts`, `kyc.service.ts`, `kyc.rules.ts`,
`kyc.repository.ts`, `kyc.test.ts`, `index.ts`. Each opens with a comment
saying what it does and what it must never do.

## Tables

None yet. Every table comes in a migration in `supabase/migrations/`.
