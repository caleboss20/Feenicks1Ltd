# API: staff (ops), reviewing ID checks

> **In simple words:** the doors only staff can use. Staff log in on their
> own page (`/ops/login`) with a password and ALWAYS an authenticator code,
> then see the ID checks waiting, open one (photos for 60 seconds), and
> approve or reject it at `/ops/kyc`.

## Staff accounts, apart from customers (migration 8)

- Every account is a **customer** or **staff** (`profiles.account_kind`).
  Staff accounts are made by an admin (`npm run staff:role -- make-staff`),
  only from a new, unused account. Never the other way round.
- **Customer routes refuse staff accounts** and **staff routes refuse
  customer accounts** (`403`), checked by `secureRoute` on every request.
- The customer log-in refuses staff accounts, and the staff log-in refuses
  customer accounts, both with the same message as a wrong password.
- Staff: no "remember me", no remembered device, the code every log-in, and
  the session ends after **15 minutes without activity** (`401` "Your staff
  session has ended. Please log in again."), checked by the server.

## Staff log-in

| Method and path | Rate limit | Answer | Audit |
|---|---|---|---|
| `POST /api/ops/auth/login` | 20 per 15 min per IP; 5 per 15 min per email | `200 { nextStep: "set-up-two-step" \| "two-step" }` | `ops.log-in-password-ok`, `ops.log-in-failed`, `ops.log-in-refused-customer-account` |
| `GET /api/ops/auth/two-step` | 30/min | `200 { hasAuthenticator }` | |
| `POST /api/ops/auth/two-step/setup` | 5/hour | `200 { secret, otpAuthUri }` (only while there is none) | `ops.two-step-setup-started` |
| `POST /api/ops/auth/two-step/confirm` | 5 per 15 min | `200 {}`, two-step on, staff session starts | `ops.two-step-on` |
| `POST /api/ops/auth/two-step/verify` | 5 per 15 min | `200 {}`, staff session starts | `ops.log-in`, `ops.two-step-failed` |

The four steps after the password need the half-logged-in staff session
from `POST /api/ops/auth/login` (they are staff log-in steps, so they skip
the two-step check themselves). Log-out is `POST /api/auth/logout`, which
also ends the staff session. A lost authenticator: an admin runs
`npm run staff:role -- reset-two-step <email>`; the person sets up a new one
at their next log-in.

## Reviewing ID checks

Shared rules: [README.md](README.md). Code: `src/server/modules/kyc/` (staff part of routes and service).

### Who may call

All three need:
- a login with **two-step on and passed**. Staff must have an authenticator
  app; "only if they turned it on" is not enough;
- the role **`kyc_reviewer`** or **`admin`** in `staff_roles`. (Given and removed with `npm run staff:role`; see
  docs/7-setup-and-checks.md, 7.6b.)

Otherwise: `403` "You don't have access to this." How to give someone a role:
[part 7, 7.6b](../7-setup-and-checks.md).

Every route can also answer `401` (not logged in), `429` and `500`.

| Method and path | Rate limit | Answer | Audit |
|---|---|---|---|
| `GET /api/ops/kyc` | 120/min | `200 { waiting: [...] }` | |
| `GET /api/ops/kyc/{id}` | 60/min | `200 { check }` | `ops.kyc-opened`, every time |
| `POST /api/ops/kyc/{id}/review` | 60/min | `200 {}` | `ops.kyc-approved` / `ops.kyc-rejected` |

---

## `GET /api/ops/kyc`
Checks waiting for review, oldest first. No names or photos in the list.

```json
{ "ok": true, "waiting": [
  { "id": "6f1c2a4e-1b7d-4c55-9a43-2f8f7f0d9b11", "submittedAt": "2026-12-25T10:04:00Z",
    "document": "ghana-card", "nationality": "GH", "selfieSource": "camera" } ] }
```

## `GET /api/ops/kyc/{id}`
One check. `{id}` must be a UUID (`400` otherwise).

```json
{ "ok": true, "check": {
  "id": "6f1c2a4e-…", "status": "pending-review", "document": "ghana-card", "nationality": "GH",
  "selfieSource": "camera", "submittedAt": "2026-12-25T10:04:00Z",
  "customer": { "fullName": "Ama Mensah", "dateOfBirth": "1994-03-12", "gender": "female" },
  "provider": { "name": "smileid", "status": "clear", "reason": null, "checkedAt": "2026-12-25T10:06:00Z",
    "result": { "verdict": "clear", "message": "Verification passed", "reason": null, "riskLevel": "low",
      "document": { "fullName": "AMA MENSAH", "dateOfBirth": "1994-03-12", "idType": "IDENTITY_CARD",
        "country": "GH", "expirationDate": "2031-03-11" } } },
  "photos": { "front": "https://…", "back": "https://…", "photoPage": null, "selfie": "https://…" },
  "photoLinksExpireInSeconds": 60 } }
```

- Photo links **stop working after 60 seconds**: open the check again for new ones.
- `customer` can be `null` if the profile isn't saved yet: compare name and
  date of birth with the card once it is.
- `selfieSource: "upload"` means the selfie was chosen from the gallery, not
  taken live: look more carefully.
- `provider` is `null` with staff review only. With Smile ID it holds its
  verdict: `processing` (not back yet), `clear`, `attention` (look carefully),
  `block` (suggest rejecting: face mismatch, spoof, fraud) or `error` (images
  unusable: ask the customer to retake). `status` comes from Smile ID's own
  status API; `result.reason` and `result.document` come from its message and
  are notes, not the verdict. **You still decide.**

| Status | Message |
|---|---|
| `403` | "You can't review your own ID check." |
| `404` | "We couldn't find this check." |

## `POST /api/ops/kyc/{id}/review`

```json
{ "decision": "approved", "note": "Name and date of birth match the card." }
```
```json
{ "decision": "rejected", "reason": "The photo of the back of your card is blurred. Please take it again." }
```

| Field | Rule |
|---|---|
| `decision` | `approved` or `rejected` |
| `note` | Optional, ≤ 1000. **Staff only**, never shown to the customer |
| `reason` | Shown to the customer. **Required when rejecting**, 5–300 characters. Plain and kind; no internal words |

| Status | Message |
|---|---|
| `200` | Decided |
| `400` | Bad input, or a rejection without a reason |
| `403` | Not a reviewer, or their own check |
| `404` | "We couldn't find this check." |
| `409` | "This check was already decided." |

Decided **once**, in one database step (`review_kyc_submission`), which
checks again: the role, that the check is waiting, that it isn't the
reviewer's own. A rejected customer may start a new check. Telling them is
decision 18 (no screen yet).

---

## `POST /api/webhooks/smile-id`

> **In simple words:** Smile ID's server calls this when it has finished a
> job. It is not called by the app or by staff.

- **No login, no same-site check.** Smile ID proves itself with the
  `Response-Signature` header: HMAC-SHA256 of `Response-Timestamp` + our
  partner ID + `"sid_request"`, keyed with our API key, base64. Wrong
  signature, or a timestamp more than 5 minutes off → `401`.
- The signature doesn't cover the body, so the server then **asks Smile ID
  for the verdict** (`GET /v3/status/{job_id}`) and never trusts the body's
  `status`.
- Each job + verdict is kept **once** in `webhook_events` (Smile ID resends
  up to 3 times, in any order). Resends and unknown jobs answer `200` with
  nothing changed, so Smile ID stops resending.
- At most 64 KB, 300 a minute per IP. Smile ID waits 35 seconds for an
  answer; our calls to Smile ID give up after 10 seconds.
- Audit: `kyc.provider-result` (actor `system`).

