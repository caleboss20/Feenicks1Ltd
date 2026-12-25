# API: account and KYC (module `kyc`, plus `identity` for setup)

> **In simple words:** the doors a new customer goes through after proving
> their email: why they invest, their ID and selfie, their profile, their
> PIN and two-step, then the investor questionnaire. Also "who am I?"
> (`GET /api/me`), which the app asks after every step.

Shared rules: [README.md](README.md). Code: `src/server/modules/kyc/`
(routes, schema, service); setup-complete is in `identity`.
All routes here need **login + two-step if on**. Every route can also answer
`401`, `403` (not from our app), `429` and `500`; they're not repeated below.

## The order of the journey

The server keeps each account's step and opens each door only once the
account has reached it (`403` "Please finish the earlier steps first." otherwise).

```
verify-email → kyc-investment-goals → kyc-profile → kyc-verify-identity → create-pin → two-factor → complete
                 PUT goals              PUT profile   PUT residency          POST pin     POST setup-complete
                                                      POST id-document ×1–2
                                                      POST selfie (or Smile ID)
```

The profile comes **before** the ID check (decision 19): Smile ID needs the
name when the selfie is sent. Someone who sent their ID before this change
(they were waiting at `kyc-profile`) goes from the profile straight to
`create-pin`; someone who was waiting at the ID check without a profile was
moved back to `kyc-profile` by migration 7.

After `complete`: `POST /api/investor-profile`, `POST /api/me/onboarding-finished`.
Going back is fine: a route also works at any later step.

## At a glance

| Method and path | Step from | Rate limit | Answer |
|---|---|---|---|
| `GET /api/me` | any | 120/min | `200 { account }` |
| `PUT /api/kyc/investment-goals` | `kyc-investment-goals` | 20/hour | `200 {}` → step `kyc-profile` |
| `PUT /api/profile` (photo optional) | `kyc-profile` | 10/15 min | `200 {}` → step `kyc-verify-identity` (or `create-pin` if the ID was already sent) |
| `PUT /api/kyc/residency` | `kyc-verify-identity` | 20/hour | `200 {}` |
| `POST /api/kyc/id-document` (photo) | `kyc-verify-identity` | 20/hour | `200 {}` |
| `POST /api/kyc/selfie` (photo) | `kyc-verify-identity` | 10/hour | `200 {}` → step `create-pin` (staff review only) |
| `POST /api/kyc/smile-id/session` | `kyc-verify-identity` | 6/hour | `200 { session }` (Smile ID only) |
| `POST /api/kyc/smile-id/job` (up to 4 MB) | `kyc-verify-identity` | 6/hour | `202 {}` → step `create-pin` (Smile ID only) |
| `POST /api/account/setup-complete` | `two-factor` | 10/min | `200 {}` → step `complete` |
| `POST /api/investor-profile` | `complete` | 10/hour | `200 { level, score }` |
| `POST /api/me/onboarding-finished` | `complete` | 30/min | `200 {}` |

All rate limits are per user.

---

## `GET /api/me`

The logged-in person's own account. Nothing secret (no PIN hash, no photo
paths). The app calls it after every step (`refreshCurrentAccount`).

```json
{
  "ok": true,
  "account": {
    "email": "ama@example.com",
    "step": "complete",
    "twoFactorMethod": "authenticator-app",
    "pinEnteredAt": 1798190000000,
    "fullName": "Ama Mensah",
    "gender": "female",
    "phone": "241234567",
    "avatarUrl": "https://<project>.supabase.co/storage/v1/object/sign/avatars/…",
    "riskLevel": "moderate",
    "investorSegment": "investor",
    "hasFinishedOnboarding": true
  }
}
```

| Field | Meaning |
|---|---|
| `step` | Where the journey is (see above). The app sends the user to the right screen from this |
| `twoFactorMethod` | `"authenticator-app"` or `null` |
| `pinEnteredAt` | When the PIN was entered (ms since 1970), `null` while locked |
| `phone` | 9 digits, without +233 |
| `avatarUrl` | A link that works for **1 hour**, then the app asks again |
| `riskLevel` | `conservative`, `moderate`, `aggressive`, or `null` before the questionnaire |

## `PUT /api/kyc/investment-goals`

```json
{ "goals": ["grow-wealth", "children-education"] }
```
Allowed: `grow-wealth`, `retirement`, `regular-income`, `children-education`,
`home-property`, `other`, each at most once. **An empty list means "skipped"**.
Audit: `kyc.goals-saved`.

## The ID check (3 calls)

An ID check moves `collecting` → (selfie) → `pending-review` → `approved` or
`rejected`. One open check per customer. The customer carries on with their
profile while staff review; money (step 4) waits for `approved`.

### 1. `PUT /api/kyc/residency`
```json
{ "nationality": "GH", "identityDocument": "ghana-card" }
```
Starts the check, or changes the document (earlier photos are thrown away).
Documents: `ghana-card`, `non-citizen-ghana-card`, `drivers-licence`, `passport`,
as allowed for the nationality (`identityDocuments.ts`).

| Status | Message |
|---|---|
| `400` | "This ID can't be used with your nationality. Choose another one." |
| `409` | "Your ID is already being checked. We'll let you know when it's done." or "Your ID is already verified." |

Audit: `kyc.document-chosen`.

### 2. `POST /api/kyc/id-document` (photo upload, once per side)
`multipart/form-data` with `document`, `side` (`front`, `back` or
`photo-page`) and `photo` (≤ 3 MB, a real JPEG/PNG/WebP). A Ghana Card needs
`front` and `back`; a passport needs `photo-page`. Sending a side again
replaces it.

```ts
const form = new FormData();
form.set("document", "ghana-card");
form.set("side", "front");
form.set("photo", await shrinkPhoto(file), "id.jpg");
await sendFormToApi("/api/kyc/id-document", "POST", form);
```

| Status | Message |
|---|---|
| `400` | "Please choose your ID document first.", "This photo is for a different ID. Start again with the ID you chose.", a side this ID doesn't have, or no photo |
| `409` | Already checking / already verified |
| `413`, `415` | "We couldn't use that photo. Take it again as a JPEG or PNG under 3 MB." |

Audit: `kyc.id-photo-added` (never the photo itself).

### 3. `POST /api/kyc/selfie` (photo upload)
`multipart/form-data` with `source` (`camera` or `upload`) and `photo`. Every
side must be in first. The check is then **sent for review**, and the account
moves to `create-pin`. The server compares the selfie with the ID photo it
stored itself; the phone never sends the ID photo for this.

| Status | Message |
|---|---|
| `400` | "Please photograph every side of your ID first." |
| `409` | Already checking / already verified / "Please take your selfie with the camera in the app." (Smile ID is on) |
| `413`, `415` | Photo not accepted |

Audit: `kyc.submitted`.

## The selfie with Smile ID (only with `KYC_PROVIDER=smileid`)

> **In simple words:** with Smile ID switched on, Smile ID's own camera takes
> the selfie and checks it is a live person (strict mode, no uploads). Our
> server opens the camera session, forwards Smile ID's sealed package, and
> receives the verdict later. Staff still decide. While it is off (the
> default), these two routes answer `503` and `POST /api/kyc/selfie` is used.

The order in the app: consent screen → `POST /api/kyc/smile-id/session` →
Smile ID's camera (web component, `skip_api_submission`) →
`POST /api/kyc/smile-id/job` with what the camera hands back → "We're
checking your ID". The verdict arrives on `POST /api/webhooks/smile-id`
([staff-ops.md](staff-ops.md#post-apiwebhookssmile-id)).

### `POST /api/kyc/smile-id/session`
`{ "consent": true }`, sent after the customer agrees. Every side of the ID
must be in, and the profile name must be known (decision 19). Answer:

```json
{ "ok": true, "session": { "token": "eyJhbGciOi…", "partnerId": "2290",
  "environment": "sandbox", "expiresInSeconds": 900 } }
```

The token is for **this camera session only** and stops working after 15
minutes. The customer's email, name, country, document type and our callback
are bound into it on the server, so the browser can't change them. We keep
only its SHA-256 fingerprint. Audit: `kyc.provider-session-opened`.

| Status | Message |
|---|---|
| `400` | "Please photograph every side of your ID first." |
| `409` | Already checking / "Please fill in your profile first." |
| `503` | Smile ID isn't switched on here |

### `POST /api/kyc/smile-id/job`
`{ "capturedJob": { … } }`: exactly what Smile ID's camera hands back
(`headers`, `encryptedPackage`, `packageNonce`, `packageTag`, `selfieImage`,
6–8 `livenessImages`, optional `frontDocument`/`backDocument`, base64 JPEGs).
Up to **4 MB**, read only after the login, two-step and rate-limit checks.
Send it **straight away**: the token lasts 15 minutes and Smile ID's seal key
changes daily.

The server checks the package's `smileid-token` is the one it made for this
check and uses the session up (once), keeps the selfie for the reviewer,
and forwards the package unchanged. Answer `202 {}`; the account moves to
`create-pin`. Audit: `kyc.submitted` (or `kyc.provider-refused`).

| Status | Message |
|---|---|
| `400` | Bad input (extra fields or headers, too few liveness frames, broken seal) |
| `409` | "Your camera session has ended. Please take your selfie again." |
| `413` | Over 4 MB |
| `503` | "We couldn't send your selfie. Please take it again." (Smile ID refused), or Smile ID is off |

## `PUT /api/profile` (form, picture optional)

`multipart/form-data` fields, checked by the screen's own schema (`profileValidation.ts`):

| Field | Rule |
|---|---|
| `fullName` | First and last name as on the ID; letters, spaces, `' . -` |
| `dateOfBirth` | `YYYY-MM-DD`, from 1960-01-01, at least 18 years old |
| `gender` | `male` or `female` |
| `phone` | A Ghana number (`024 123 4567`, `+233 24…`); stored as 9 digits |
| `digitalAddress` | GhanaPost GPS, e.g. `GA-123-4567` |
| `photo` | Optional. JPEG only, ≤ 512 KB (the app sends a 256 × 256 square) |

| Status | Message |
|---|---|
| `200` | Saved; step → `kyc-verify-identity` (or `create-pin` if the ID check was already sent) |
| `400` | "Some details aren't right. …" |
| `409` | `{ "message": "This number is already registered to another account. Use a different number.", "field": "phone" }` |
| `415` | "Please choose a JPEG picture." |

One phone number per account is enforced by a unique index, so two people
saving the same number at once can't both win. Audit: `kyc.profile-saved`.

## `POST /api/account/setup-complete`
No body. At step `two-factor`, after the authenticator was set up or
skipped: the account moves to `complete`. Audit: `account.setup-complete`.

## `POST /api/investor-profile`

```json
{ "segment": "investor",
  "answers": { "horizon": 1, "income": 2, "priority": 1, "share-of-savings": 0, "market-drop": 1, "experience": 2 } }
```
`answers`: question id → index of the chosen answer
(`riskProfileQuestions.ts`). Every question, nothing extra. The server works
out the score itself; the phone's own result is never trusted.

```json
{ "ok": true, "level": "moderate", "score": 13 }
```
Score 6–18: ≤ 10 conservative, ≤ 14 moderate, above aggressive. Every
questionnaire is kept and never edited (a suitability record). `400` "Please
answer every question." Audit: `kyc.risk-profile-saved`.

## `POST /api/me/onboarding-finished`
No body. Records that the start-investing journey is over, so the app shows
the in-app versions of those screens on every device. Safe to call again.
