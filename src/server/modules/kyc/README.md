# Module: `kyc`, identity checks

> **In simple words:** proving a person is real before they invest: why
> they invest, their ID (Ghana Card, licence or passport), a selfie, their
> profile, and their investor risk profile. A person on staff checks each
> ID. With `KYC_PROVIDER=smileid` (off by default), Smile ID's live camera
> takes the selfie and Smile ID's verdict helps the reviewer (decision 17).

| | |
|---|---|
| **Owner** | The backend developer, until the **Compliance** team exists |
| **Built in** | Build step 3 (see [docs/2-backend-architecture.md](../../../../docs/2-backend-architecture.md), section 2.18) |
| **Status** | Built: goals, ID document, ID photos, selfie, profile (one phone per account, picture), risk profile, onboarding finished, `GET /api/me`, staff review, Smile ID server side (switched off). Waiting: Smile ID keys, the name order (decision 19) and the Smile ID camera screen (decision 17), terms acceptances (with packages, step 4), a screen telling a rejected customer what to redo (design, decision 18) |
| **Replaces in the app** | kycService, investorProfileService (live branches) |
| **Depends on** | `identity` (the account step and `readMyAccount`). Never the other way round |

## Front door

Other modules may use only what `index.ts` exports: the routes. Never import
another file of this module from outside it (the ESLint border rule refuses it).

## Files

| File | What it does | Must never |
|---|---|---|
| `kyc.routes.ts` | 14 routes, each a `secureRoute` with its own rate limit | do work itself |
| `kyc.schema.ts` | Valid input; reuses the screens' rules (`profileValidation.ts`, `identityDocuments.ts`, `investmentGoals.ts`) | accept anything not listed |
| `kyc.rules.ts` | Which step allows what, which photos a document needs, storage paths, the risk score | touch the database |
| `kyc.service.ts` | Each step in order: check the step, store, audit | trust the phone's step, score or "done" photos |
| `kyc.repository.ts` | The only file that talks to Supabase (tables and the two private buckets) | give a storage path to a customer |
| `kyc.provider.ts` | Which provider is on (`smileIdSettings()`), the HTTP call with a 10-second limit, our documents → Smile ID's names | read `process.env` itself |
| `kyc.smileid.ts` | The only file that talks to Smile ID: session token, sealed package, job verdict, webhook signature, message summary | log or store the API key, a token, images or image links |
| `kyc.verification.ts` | The Smile ID steps: camera session → sealed package → result; audit lines | trust the browser or the message body for the verdict, the user or the product |
| `kyc.smileid.test.ts` | Smile ID with fake answers: binding, forwarding, signature, replays, bad job ids, input | call Smile ID |
| `kyc.test.ts` | Rules and schemas, including abuse cases | |

## Routes

| Method and path | Who | What it does |
|---|---|---|
| `GET /api/me` | logged in | Own account: step, two-step, PIN state, name, phone, picture link (1 hour), risk level, onboarding finished |
| `PUT /api/kyc/investment-goals` | logged in, from step `kyc-investment-goals` | Saves goals (empty = skipped) → step `kyc-profile` |
| `PUT /api/profile` | from `kyc-profile` | Profile fields + optional picture; one phone per account (409, field "phone") → step `kyc-verify-identity` (or `create-pin` if the ID was sent before the reorder) |
| `PUT /api/kyc/residency` | from `kyc-verify-identity` | Nationality + document; starts (or changes) the ID check |
| `POST /api/kyc/id-document` | from `kyc-verify-identity` | Photo upload: one side (front, back or passport photo page) |
| `POST /api/kyc/selfie` | from `kyc-verify-identity` | Photo upload: the selfie; the check now waits for review → step `create-pin`. Refused (409) with Smile ID on |
| `POST /api/kyc/smile-id/session` | from `kyc-verify-identity`, Smile ID on | After consent: a 15-minute Smile ID camera token, facts bound in |
| `POST /api/kyc/smile-id/job` | from `kyc-verify-identity`, Smile ID on | Smile ID's sealed package (≤ 4 MB) → forwarded; the check waits → step `create-pin` |
| `POST /api/webhooks/smile-id` | Smile ID's server (signed) | A job is done: verdict asked from Smile ID, kept once, shown to the reviewer |
| `POST /api/investor-profile` | step `complete` | Questionnaire; score worked out on the server; returns `{ level, score }` |
| `POST /api/me/onboarding-finished` | step `complete` | Records it once (safe to repeat) |
| `GET /api/ops/kyc` | staff: `kyc_reviewer`, `admin` | Checks waiting, oldest first |
| `GET /api/ops/kyc/[id]` | staff | One check, with photo links that expire after 60 seconds (audited) |
| `POST /api/ops/kyc/[id]/review` | staff | Approve, or reject with a reason for the customer |

## Tables (migration `20261225000004_kyc.sql`, server rights in `…05_server_access.sql`)

| Table | Holds | Users may read | Who writes |
|---|---|---|---|
| `customer_details` | goals, name, date of birth, gender, phone (unique), GhanaPost address, picture path, onboarding finished | own row | our server only |
| `kyc_submissions` | one ID check: document, photo paths, status, staff decision; Smile ID job id, verdict, camera session fingerprint, consent time (migration 6, server-only columns) | own rows; only id, nationality, document, status, dates, rejection reason (never paths, reviewer or staff note) | our server only |
| `risk_profiles` | every questionnaire, never edited | own rows | our server only (insert) |
| `staff_roles` | who on staff may do what | nobody | an admin in SQL (until the staff console) |
| `webhook_events` | each provider message once (a summary: no images or links) | nobody | our server only (migration 6) |

Storage: `kyc-documents` (3 MB, JPEG/PNG/WebP) and `avatars` (512 KB, JPEG),
both private, with **no** user policies.

## Statuses of an ID check

`collecting` → (selfie) → `pending-review` → `approved` or `rejected`. A
rejected customer may start a new check. At most one open check per customer
(a unique index). `review_kyc_submission()` decides a check in one step, only
once, only by a `kyc_reviewer` or `admin`, never your own.

## Audit lines

`kyc.goals-saved`, `kyc.document-chosen`, `kyc.id-photo-added`,
`kyc.submitted`, `kyc.profile-saved`, `kyc.risk-profile-saved`,
`ops.kyc-opened` (every time staff look at an ID), `ops.kyc-approved`,
`ops.kyc-rejected`. Never names, phone numbers or photos in the details.

## Making someone a reviewer (until the staff console exists)

Staff have their own staff accounts, separate from customers (migration 8):
the account is created in the Supabase dashboard, made staff with
`npm run staff:role -- make-staff`, and the person logs in at `/ops/login`
and sets up their authenticator the first time. Then, with the backend developer's yes:

```bash
npm run staff:role -- grant person@company.com kyc_reviewer
npm run staff:role -- list            # who has which role, and two-step on/off
npm run staff:role -- revoke person@company.com kyc_reviewer
```

Each grant and removal writes `ops.staff-role-granted` / `-revoked` in the
audit log. The full guide (changing the reviewer, someone leaving,
checks): docs/7-setup-and-checks.md, section 7.6b. They review at **`/ops/kyc`** (log in as usual, then open that
address). The SQL below does the same by hand, without the audit line:

In the Supabase dashboard, SQL editor (the person must have an account and
turn on two-step with an authenticator app first):

```sql
insert into public.staff_roles (user_id, role)
select id, 'kyc_reviewer' from auth.users where email = 'reviewer@example.com';
```
