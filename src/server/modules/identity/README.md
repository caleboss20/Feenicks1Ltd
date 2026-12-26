# Module: `identity`, accounts and log-in

> **In simple words:** who a person is: sign-up, log-in, sessions, the PIN, two-step codes, fingerprint and the devices they use.

| | |
|---|---|
| **Owner** | The backend developer, until the **Security** team exists |
| **Built in** | Build step 2 (see [docs/2-backend-architecture.md](../../../../docs/2-backend-architecture.md), section 2.18) |
| **Status** | Built: sign-up, email code, log-in, two-step (authenticator app), remembered devices, log-out, password reset, PIN, Forgot PIN (email), auto-lock, `GET /api/me`, account step. Waiting: SMS codes, fingerprint, the device list |
| **Replaces in the app** | authService, passwordResetService, securityService (PIN, authenticator, finish setup). Later: profileService |

## Front door (`index.ts`)

Other parts of the server may use only what `index.ts` exports:

- the routes, for the thin files in `src/app/api/auth/…`, `src/app/api/security/…`
  and `src/app/api/account/…`
- `advanceAccountStep(userId, step)`, for modules that move a user on (KYC, step 3)

Never import another file of this module from outside it (the ESLint border
rule refuses it). See [docs/5-code-organisation.md](../../../../docs/5-code-organisation.md).

## Files

| File | Its one job |
|---|---|
| `identity.routes.ts` | The doors: one `secureRoute` per endpoint, with its rate limit |
| `identity.schema.ts` | Valid input (zod), reusing the screens' password rules |
| `identity.service.ts` | The steps of each action, in order, with an audit line each |
| `identity.rules.ts` | Pure rules: PIN weakness, the 5-try lock, which step allows what |
| `identity.pinHash.ts` | Argon2id hashing of the PIN |
| `identity.repository.ts` | The only file that talks to Supabase (database and Auth) |
| `identity.test.ts` | Tests: rules, input checks, hashing, PIN lock |

## Tables

From `supabase/migrations/20261223000002_identity.sql` and `20261225000003_devices_and_pin_reset.sql`:

| Table | Holds | Who can read | Who can write |
|---|---|---|---|
| `profiles` | the account's step, the invite code used | the user, own row only | our server only |
| `security_settings` | PIN hash, PIN tries and lock, last PIN time, two-step method, "forget devices" time, Forgot-PIN pass fingerprint | the user, own row only, **never the PIN hash, the pass or the forget time** | our server only |

Database functions (server only): `advance_account_step` (forward only) and
`record_wrong_pin` (counts and locks in one step). The privacy test is
`supabase/tests/identity_rls.test.sql`.

## Audit lines it writes

`auth.sign-up`, `auth.sign-up-repeated`, `auth.verify-email-sent`,
`auth.email-verified`, `auth.verify-email-failed`, `auth.log-in`,
`auth.log-in-password-ok`, `auth.log-in-failed`, `auth.two-step-passed`,
`auth.two-step-failed`, `auth.log-out`, `auth.password-reset-requested`,
`auth.password-reset-code-ok`, `auth.password-reset-code-failed`,
`auth.password-reset`, `security.pin-created`, `security.pin-verified`,
`security.pin-wrong`, `security.pin-locked`, `security.two-factor-setup-started`,
`security.two-factor-on`, `account.setup-complete`, `auth.device-remembered`,
`auth.log-in-remembered-device`, `security.devices-forgotten`, `security.app-locked`,
`security.pin-reset-requested`, `security.pin-reset-code-ok`,
`security.pin-reset-code-failed`, `security.pin-reset`.
