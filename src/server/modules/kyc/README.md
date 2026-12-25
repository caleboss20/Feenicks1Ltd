# Module: `kyc`, identity checks

> **In simple words:** proving a person is real before they invest: why
> they invest, their ID (Ghana Card, licence or passport), a selfie, their
> profile, and their investor risk profile. A person on staff checks each
> ID; later a KYC provider does it automatically (decision 17).

| | |
|---|---|
| **Owner** | The founder, until the **Compliance** team exists |
| **Built in** | Build step 3 (see [docs/2-backend-architecture.md](../../../../docs/2-backend-architecture.md), section 2.18) |
| **Status** | Built: goals, ID document, ID photos, selfie, profile (one phone per account, picture), risk profile, onboarding finished, `GET /api/me`, staff review. Waiting: the KYC provider (decision 17), terms acceptances (with packages, step 4), a screen telling a rejected customer what to redo (design, decision 18) |
| **Replaces in the app** | kycService, investorProfileService (live branches) |
| **Depends on** | `identity` (the account step and `readMyAccount`). Never the other way round |

## Front door

Other modules may use only what `index.ts` exports: the routes. Never import
another file of this module from outside it (the ESLint border rule refuses it).

## Files

| File | What it does | Must never |
|---|---|---|
| `kyc.routes.ts` | 11 routes, each a `secureRoute` with its own rate limit | do work itself |
| `kyc.schema.ts` | Valid input; reuses the screens' rules (`profileValidation.ts`, `identityDocuments.ts`, `investmentGoals.ts`) | accept anything not listed |
| `kyc.rules.ts` | Which step allows what, which photos a document needs, storage paths, the risk score | touch the database |
| `kyc.service.ts` | Each step in order: check the step, store, audit | trust the phone's step, score or "done" photos |
| `kyc.repository.ts` | The only file that talks to Supabase (tables and the two private buckets) | give a storage path to a customer |
| `kyc.provider.ts` | Where a KYC provider plugs in; today "manual review only" | approve a check without the provider saying so |
| `kyc.test.ts` | Rules and schemas, including abuse cases | |

## Routes

| Method and path | Who | What it does |
|---|---|---|
| `GET /api/me` | logged in | Own account: step, two-step, PIN state, name, phone, picture link (1 hour), risk level, onboarding finished |
| `PUT /api/kyc/investment-goals` | logged in, from step `kyc-investment-goals` | Saves goals (empty = skipped) → step `kyc-verify-identity` |
| `PUT /api/kyc/residency` | from `kyc-verify-identity` | Nationality + document; starts (or changes) the ID check |
| `POST /api/kyc/id-document` | from `kyc-verify-identity` | Photo upload: one side (front, back or passport photo page) |
| `POST /api/kyc/selfie` | from `kyc-verify-identity` | Photo upload: the selfie; the check now waits for review → step `kyc-profile` |
| `PUT /api/profile` | from `kyc-profile` | Profile fields + optional picture; one phone per account (409, field "phone") → step `create-pin` |
| `POST /api/investor-profile` | step `complete` | Questionnaire; score worked out on the server; returns `{ level, score }` |
| `POST /api/me/onboarding-finished` | step `complete` | Records it once (safe to repeat) |
| `GET /api/ops/kyc` | staff: `kyc_reviewer`, `admin` | Checks waiting, oldest first |
| `GET /api/ops/kyc/[id]` | staff | One check, with photo links that expire after 60 seconds (audited) |
| `POST /api/ops/kyc/[id]/review` | staff | Approve, or reject with a reason for the customer |

## Tables (migration `20261225000004_kyc.sql`, server rights in `…05_server_access.sql`)

| Table | Holds | Users may read | Who writes |
|---|---|---|---|
| `customer_details` | goals, name, date of birth, gender, phone (unique), GhanaPost address, picture path, onboarding finished | own row | our server only |
| `kyc_submissions` | one ID check: document, photo paths, status, staff decision | own rows; only id, nationality, document, status, dates, rejection reason (never paths, reviewer or staff note) | our server only |
| `risk_profiles` | every questionnaire, never edited | own rows | our server only (insert) |
| `staff_roles` | who on staff may do what | nobody | an admin in SQL (until the staff console) |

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

In the Supabase dashboard, SQL editor (the person must have an account and
turn on two-step with an authenticator app first):

```sql
insert into public.staff_roles (user_id, role)
select id, 'kyc_reviewer' from auth.users where email = 'reviewer@example.com';
```
