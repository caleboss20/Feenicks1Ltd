# API: auth and security (module `identity`)

> **In simple words:** the doors for getting in and staying safe: create an
> account, prove the email, log in (with two-step if it's on), reset a
> forgotten password, the 4-digit PIN, Forgot PIN, the authenticator app,
> locking the app and signing out other devices.

Shared rules (answer shape, guards, status codes): [README.md](README.md).
Code: `src/server/modules/identity/` (`identity.routes.ts`, `identity.schema.ts`, `identity.service.ts`).
"Who" columns: **public** = no login; **logged in** = login cookie + two-step if on.

## At a glance

| Method and path | Who | Rate limit | Answer |
|---|---|---|---|
| `POST /api/auth/sign-up` | public | 10/hour per IP | `201 {}` |
| `POST /api/auth/verify-email/send` | public | 10/hour per IP, 3/hour per email | `200 {}` |
| `POST /api/auth/verify-email` | public | 20/15 min per IP, 5/15 min per email | `200 {}` + login cookies |
| `POST /api/auth/login` | public | 20/15 min per IP, 5/15 min per email | `200 { status, … }` |
| `POST /api/auth/login/verify` | half logged in | 5/15 min per user | `200 { nextStep }` |
| `POST /api/auth/logout` | public | 30/min per IP | `200 {}` |
| `POST /api/auth/password-reset/request` | public | 10/hour per IP, 3/hour per email | `200 {}` |
| `POST /api/auth/password-reset/verify` | public | 20/15 min per IP, 5/15 min per email | `200 { resetToken }` |
| `POST /api/auth/password-reset/complete` | public | 10/15 min per IP | `200 {}` |
| `POST /api/security/pin` | logged in, step `create-pin` | 5/15 min per user | `201 {}` |
| `POST /api/security/pin/verify` | logged in | 5/15 min per user | `200 {}` |
| `POST /api/security/pin/reset/request` | logged in | 3/hour per user | `200 {}` |
| `POST /api/security/pin/reset/verify` | logged in | 5/15 min per user | `200 { resetToken }` |
| `POST /api/security/pin/reset` | logged in | 5/15 min per user | `200 {}` |
| `POST /api/security/two-factor/authenticator/start` | logged in + PIN in last 5 min | 5/hour per user | `200 { secret, otpAuthUri }` |
| `POST /api/security/two-factor/authenticator/confirm` | logged in + PIN in last 5 min | 5/15 min per user | `200 {}` |
| `POST /api/security/lock` | logged in | 30/min per user | `200 {}` |
| `POST /api/security/devices/forget` | logged in | 5/15 min per user | `200 {}` |

Every route can also answer `403` (not from our app), `429` (too many
tries) and `500` (with a `reference`). They're not repeated below.

---

## Sign-up and email

### `POST /api/auth/sign-up`
Creates the account and emails a 6-digit code (valid 10 minutes).

```json
{ "email": "ama@example.com", "password": "Sunrise2026", "remember": true, "referralCode": "F1AB12" }
```

| Field | Rule |
|---|---|
| `email` | Valid email, trimmed, lower-cased, ≤ 254 |
| `password` | The screen's rules (`PASSWORD_RULES`: 8+ characters, …), ≤ 72 |
| `remember` | `true` keeps the login after the browser closes |
| `referralCode` | Optional, `F1` + up to 6 capital letters or digits |

| Status | Message |
|---|---|
| `201` | `{ "ok": true }`. Same answer if the email already has an account (so nobody can test which emails are customers) |
| `400` | "Some details aren't right. …" or "This password is too easy to guess. Choose a different one." |

Audit: `auth.sign-up`, `auth.sign-up-repeated`.

### `POST /api/auth/verify-email/send`
Sends the code again. `{ "email": "ama@example.com" }` → `200 { "ok": true }`
whether or not the address has an account. Audit: `auth.verify-email-sent`.

### `POST /api/auth/verify-email`
`{ "email": "ama@example.com", "code": "482913" }` → `200`, login cookies set, and
the account moves to `kyc-investment-goals`.
`400` "That code isn't right. Check your email and try again."
Audit: `auth.email-verified`, `auth.verify-email-failed`.

## Log in and out

### `POST /api/auth/login`
`{ "email": "ama@example.com", "password": "Sunrise2026", "remember": false }`

Two possible successes:

```json
{ "ok": true, "status": "signed-in", "email": "ama@example.com", "nextStep": "complete" }
```
```json
{ "ok": true, "status": "two-factor-required",
  "challenge": { "token": "aal2", "method": "authenticator-app", "maskedPhone": "", "expiresAt": 1798200000000, "rememberSession": false } }
```

With `two-factor-required` the session is only half logged in (AAL1): every
other logged-in route refuses it until `/api/auth/login/verify`. A device
remembered in the last 30 days skips this.

| Status | Message |
|---|---|
| `401` | "Incorrect email or password. Check them and try again." (never says which one) |

Audit: `auth.log-in`, `auth.log-in-password-ok`, `auth.log-in-remembered-device`, `auth.log-in-failed`.

### `POST /api/auth/login/verify`
`{ "code": "731045", "rememberDevice": true }` → `200 { "ok": true, "nextStep": "complete" }`.
`rememberDevice` sets a sealed 30-day cookie, so this device can skip the
code next time. The only route that skips the two-step check, because it is
the two-step check.
`400` "That code isn't right. Use the newest code from your app." `401` no half-login.
Audit: `auth.two-step-passed`, `auth.two-step-failed`, `auth.device-remembered`.

### `POST /api/auth/logout`
No body. Clears the login cookies, even if the session has already expired.
Audit: `auth.log-out`.

## Forgotten password (3 steps)

| Step | Body | Success |
|---|---|---|
| `POST /api/auth/password-reset/request` | `{ "method": "email", "contact": "ama@example.com" }` | `200 {}`, same answer for unknown emails. `sms` → `400` "Text-message codes aren't available yet. Please use email." |
| `POST /api/auth/password-reset/verify` | `{ "contact": "ama@example.com", "code": "559210" }` | `200 { "resetToken": "…" }`, a one-time pass for 10 minutes |
| `POST /api/auth/password-reset/complete` | `{ "resetToken": "…", "newPassword": "Harmattan2027" }` | `200 {}`; every session is signed out, then the user logs in with the new password |

Failures: wrong code `400`; weak password `400`; expired or used pass
`401` "This reset link has expired. Please ask for a new code."
Audit: `auth.password-reset-requested`, `auth.password-reset-code-ok` / `-failed`, `auth.password-reset`.

## The PIN

### `POST /api/security/pin`
First PIN, at step `create-pin`. `{ "pin": "4827" }` → `201`. Hashed with
Argon2id; the PIN itself is never stored.

| Status | Message |
|---|---|
| `400` | The reason an easy PIN is refused (e.g. 1234, 0000), or "You already have a PIN. Use Forgot PIN to change it." |
| `403` | "Please finish the earlier steps first." |

Audit: `security.pin-created`.

### `POST /api/security/pin/verify`
`{ "pin": "4827" }` → `200`; unlocks the app (money routes need this in the
last 5 minutes). The wrong-try count is kept on the server.

| Status | Message |
|---|---|
| `400` | "Wrong PIN. Please try again." or "You haven't created a PIN yet." |
| `403` | "Your PIN is locked after 5 wrong tries. Use Forgot PIN to choose a new one." |

Audit: `security.pin-verified`, `security.pin-locked`.

### Forgot PIN (3 steps, logged in)

| Step | Body | Success |
|---|---|---|
| `POST /api/security/pin/reset/request` | none | `200 {}`, emails a 6-digit code to the account's own address |
| `POST /api/security/pin/reset/verify` | `{ "code": "318204" }` | `200 { "resetToken": "<43 characters>" }`, valid 10 minutes, once |
| `POST /api/security/pin/reset` | `{ "resetToken": "…", "pin": "9051" }` | `200 {}`, unlocks and puts the tries back to 0 |

Failures: wrong code `400`; same PIN as before `400` "That's your current
PIN. Choose a different one."; expired pass `401` "This reset has expired.
Please ask for a new code."
Audit: `security.pin-reset-requested`, `security.pin-reset-code-ok` / `-failed`, `security.pin-reset`.

## Authenticator app (two-step)

Both need the PIN entered in the last 5 minutes (`403` "Please enter your PIN, then try again.").

| Step | Body | Success |
|---|---|---|
| `POST /api/security/two-factor/authenticator/start` | none | `200 { "secret": "JBSWY3DPEHPK3PXP", "otpAuthUri": "otpauth://totp/…" }`. Show the URI as a QR code |
| `POST /api/security/two-factor/authenticator/confirm` | `{ "code": "604117" }` | `200 {}`. Two-step is on from now on |

Failures: already on `400` "Two-step verification is already on."; wrong
code `400` "That code isn't right. Codes change every 30 seconds, so use the newest one."
Audit: `security.two-factor-setup-started`, `security.two-factor-on`.

## Lock and devices

- `POST /api/security/lock` (no body): the PIN is needed again before
  anything else. Audit `security.app-locked`.
- `POST /api/security/devices/forget` (no body): signs out every other
  device and forgets remembered devices. Audit `security.devices-forgotten`.
