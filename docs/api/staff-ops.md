# API: staff (ops), reviewing ID checks

> **In simple words:** the doors only staff can use. Today: see the ID
> checks waiting, open one (photos for 60 seconds), and approve or reject
> it. The staff console screens come in build step 7; until then these are
> used from tools.

Shared rules: [README.md](README.md). Code: `src/server/modules/kyc/` (staff part of routes and service).

## Who may call

All three need:
- a login with **two-step on and passed**. Staff must have an authenticator
  app; "only if they turned it on" is not enough;
- the role **`kyc_reviewer`** or **`admin`** in `staff_roles`.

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
  "photos": { "front": "https://…", "back": "https://…", "photoPage": null, "selfie": "https://…" },
  "photoLinksExpireInSeconds": 60 } }
```

- Photo links **stop working after 60 seconds**: open the check again for new ones.
- `customer` can be `null` if the profile isn't saved yet: compare name and
  date of birth with the card once it is.
- `selfieSource: "upload"` means the selfie was chosen from the gallery, not
  taken live: look more carefully.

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
