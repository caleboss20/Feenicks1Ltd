# Part 7: Setting up, adding code safely, and checking it

> **In simple words:** the practical page. How a new developer gets the app
> running, which secrets go where, how to add a new API route without
> forgetting a guard, how to change the database, and which checks must pass
> before anything is committed.

---

## 7.1 Run the app on your computer

1. Install Node.js 22 and git. Clone the repository.
2. `npm ci` (exact versions from `package-lock.json`).
3. Copy `.env.example` to `.env.local` and fill it in (7.2).
4. `npm run dev`, then open `http://localhost:3000`.

With `NEXT_PUBLIC_DEMO_MODE=true` everything works with no backend: data
lives in the browser, codes are 4 digits (any 4 digits work in demo).

**Can't see `.env.local`?** Files starting with a dot are hidden in some
views. In VS Code use Ctrl+P and type `.env.local`, and check that the folder
open is the project itself. See [part 6, C5](6-challenges-and-fixes.md#c5-envlocal-isnt-there).

## 7.2 The settings file (`.env.local`)

`.env.local` is **never** committed (git ignores every `.env*` file except
`.env.example`), never pasted into chat, screenshots or tickets.

| Name | Secret? | What it is | Where it comes from |
|---|---|---|---|
| `NEXT_PUBLIC_SITE_URL` | no | The site's address | e.g. `http://localhost:3000` |
| `NEXT_PUBLIC_DEMO_MODE` | no | `true` = demo, no backend | You choose |
| `APP_ENV` | no | `development` or `production` | You choose |
| `NEXT_PUBLIC_SUPABASE_URL` | no | The Supabase project address | Supabase → Project Settings → API |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | no (public) | Key the browser may use; RLS still applies | Supabase → API keys |
| `SUPABASE_SECRET_KEY` | **yes** | Server key that skips RLS: rate limits, audit log, PIN storage | Supabase → API keys (`sb_secret_…`) |
| `TRUSTED_DEVICE_SECRET` | **yes** | Seals "remember this device" cookies | You make it (below) |
| `KYC_PROVIDER` | no | Who checks IDs: `manual` (staff, default) or `smileid` | You choose |
| `SMILE_ID_PARTNER_ID` | no | Our Smile ID partner number | Smile ID portal → Developers → Security Settings |
| `SMILE_ID_API_KEY` | **yes** | Makes Smile ID tokens and checks its webhook signatures. Rotate every 90 days | Smile ID portal (sandbox and production keys differ) |
| `SMILE_ID_ENV` | no | `sandbox` (test identities, free) or `production` (real, paid). Production refuses `sandbox` | You choose |

With `KYC_PROVIDER=smileid`, Smile ID also needs `NEXT_PUBLIC_SITE_URL` to be
the public `https://` address, because Smile ID sends results to
`<site>/api/webhooks/smile-id` (so it can't work on `localhost`: use a Vercel
preview). Anything missing → every check goes to staff, with a warning.

`NEXT_PUBLIC_…` values are sent to every browser, so a secret must **never**
have that prefix. The server refuses to start in production if it finds one.

**Comments:** a line starting with `#`, on its own line above the setting.
Never on the same line as a value.

**Making `TRUSTED_DEVICE_SECRET`** (PowerShell; writes it into the file without
showing it; run once):

```powershell
$b = New-Object byte[] 48; [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); Add-Content -Path .env.local -Value "`r`nTRUSTED_DEVICE_SECRET=$([Convert]::ToBase64String($b))"
```

Check it without showing it (should say 64 characters, once):

```powershell
Select-String -Path .env.local -Pattern '^TRUSTED_DEVICE_SECRET=(.+)$' | ForEach-Object { "Found. Length: $($_.Matches[0].Groups[1].Value.Length)" }
```

Changing it later forgets every remembered device (an emergency switch).
Production (Vercel) gets its **own** secret, different from yours.

Restart `npm run dev` after any change to `.env.local`.

## 7.3 Supabase login settings

They live in `supabase/config.jsonc` and `supabase/templates/`, not in the
dashboard. To change one: edit the file, `npx supabase config diff` (read-only
preview), backend developer's yes, `npx supabase config push --yes`, then `config diff`
again. Never click a login setting in the dashboard: the next push would
undo it. Status of each setting: [part 2, section 2.19](2-backend-architecture.md).
Real mode still needs our own email sender (decision 16).

## 7.4 Add a new API route (the recipe)

Every route lives in a module (`src/server/modules/<name>/`) and goes through
`secureRoute`. You get every guard by using it; you can't skip one by
accident.

1. **Name the risks first** (backend developer's rule): which OWASP Top 10 items does
   this touch? Start with A01: whose data is this?
2. **Schema** in `<name>.schema.ts` (zod): exact types, lengths, allowed values.
3. **Rules** in `<name>.rules.ts`: plain functions, no database, easy to test.
4. **Database work** in `<name>.repository.ts`: read as the user where you can
   (RLS applies); use the server client only when you must, and say why.
5. **The work** in `<name>.service.ts`: checks, then changes, then
   `writeAudit()` for anything important.
6. **The route** in `<name>.routes.ts`, for example:

   ```ts
   export const lockRoute = secureRoute({
     name: "security.lock",        // used in logs and audit lines
     auth: "required",             // two-step is checked by default
     rateLimit: LIMITS.lock,       // every route has one
     // input: schema.someInput,   // when it takes a body
     // recentPin: true,           // PIN in the last 5 minutes (money!)
     handle: async ({ user, request, requestId }) => {
       await service.lockApp(user!.id, factsOf(request, requestId));
       return answerSuccess({});
     },
   });
   ```

7. **Export** it from the module's `index.ts`, and add a one-line file under
   `src/app/api/…/route.ts`: `export const POST = lockRoute;`
8. **Frontend:** only the matching `src/features/*/…Service.ts` calls it, with
   a live branch next to the demo branch. Screens don't change.
9. **Tests** beside the code (`<name>.test.ts`), including the abuse cases.
10. **Docs:** the module README, part 2 if the design changed, part 3's
    ✅/🔜 marks, part 6 if you hit a problem, and a build-log entry.

Never: `twoStep: "not-checked"` (only the two-step code route uses it);
secrets in `NEXT_PUBLIC_…`; reading the request body yourself; returning a
raw error.

## 7.5 Change the database (migrations)

1. A new numbered file in `supabase/migrations/`, e.g.
   `20261226000004_kyc.sql`. Never edit a migration that was already pushed.
2. Every new table: RLS on, `revoke all` from `anon` and `authenticated`,
   then grant only what users truly need; secret columns get no grant.
   **And grant our server (`service_role`) exactly what its code does**
   (e.g. `grant select, insert on … to service_role`): this project gives it
   nothing by itself (part 6, A0).
3. A privacy test: add checks to `scripts/check-rls.mjs` (and to
   `supabase/tests/` for pgTAP).
4. Explain it to the backend developer in plain words, then
   `npx supabase db push --remote --dry-run`.
5. **Only after the backend developer's yes:** `npx supabase db push --remote --yes`,
   then `npx supabase migration list --remote` (local and remote must match).

## 7.6 The checks (all must pass before a commit)

| Command | What it proves | Needs |
|---|---|---|
| `npm test` | Rules, guards and services behave, incl. abuse cases, and the API docs list exactly the routes that exist (94 tests on 25 Dec 2026) | nothing |
| `npx @redocly/cli lint docs/api/openapi.yaml` | The API contract is valid OpenAPI (3 accepted warnings, see `docs/api/README.md`) | internet the first time |
| `npm run lint` | Code style and the module border rules (screens can't import the server, etc.) | nothing |
| `npm run typecheck` | Types line up across the whole app | nothing |
| `npm run build` | The app builds for production | nothing |
| `npm run check:rls` | On the **online** project: two throwaway users try forbidden things (36 checks: accounts, KYC tables, ID photo storage, Smile ID data), and some allowed ones must work. Deletes its users and rows after | both Supabase keys in `.env.local`; ask before running (it writes to the live project) |
| `npx supabase test db --remote` | The same privacy rules, inside the database (pgTAP) | Docker Desktop |
| Browser, demo mode | Sign-up → 4-box code → log-in still works; no console errors | `npm run dev` |

Then the checklist at the end of [part 3](3-security-owasp.md), and a
[build-log](build-log.md) entry.

## 7.6b Making someone staff, and changing reviewers later

> **In simple words:** a staff role (such as "reviewer of ID checks") is a
> line in the `staff_roles` table that no app user can read or change. Until
> the staff console exists (build step 7), a developer gives or removes roles
> with one command. Each change is written in the permanent audit log, so we
> can always see who had access to customers' IDs, and when.

**Who decides:** the backend developer (decision 18). Never give or remove a role
without their yes: it changes who can see customers' ID photos.

### The roles

| Role | May do |
|---|---|
| `kyc_reviewer` | Review ID checks at `/ops/kyc` (approve or reject) |
| `admin` | Everything a reviewer can, plus admin work later |
| `support`, `finance_maker`, `finance_checker` | Reserved for later builds (support, money with two people) |

### Staff accounts are not customer accounts (migration 8)

A staff member gets a **separate staff account**. It can't invest or do
customer KYC, and the customer app refuses it. If they also want to invest,
they use a separate customer account. Staff log in at **`/ops/login`** (never
the customer log-in), always with an authenticator code, and are logged out
after 15 minutes without activity.

### Making a new staff member (once per person)

1. **Create the account** (the person or an admin): Supabase dashboard →
   Authentication → Users → **Add user → Create new user**. Their work email,
   a password they choose, and tick **Auto Confirm User**. Use their own email,
   never a shared one: every decision is recorded against the person.
2. **Make it a staff account:** `npm run staff:role -- make-staff <email>`.
   Refused if the account was ever used as a customer (details, ID check,
   risk profile or PIN). A staff account never turns back into a customer one.
3. **Give the role:** `npm run staff:role -- grant <email> kyc_reviewer`.
   The database refuses roles for customer accounts.
4. **First log-in:** they open `/ops/login`, type the password, scan the QR
   code with an authenticator app (Google Authenticator, Microsoft
   Authenticator, 1Password) and type the code. Two-step is now on, and the
   ID checks open.

### The commands (from the project folder, `.env.local` in place)

```bash
# Staff accounts, their roles, and whether their two-step is set up
npm run staff:role -- list

# A new, unused account becomes a staff account
npm run staff:role -- make-staff new.reviewer@company.com

# Make someone a reviewer
npm run staff:role -- grant new.reviewer@company.com kyc_reviewer

# Lost or new phone: removes their authenticator and ends their staff session;
# they set up a new one at their next log-in
npm run staff:role -- reset-two-step person@company.com

# Stop someone being a reviewer (e.g. they left or changed job)
npm run staff:role -- revoke old.reviewer@company.com kyc_reviewer
```

**Changing the reviewer** = `grant` for the new person, check with `list`,
then `revoke` for the old one. Do it in that order so ID checks never wait
without a reviewer.

- A removed role works no more from their **next click**: the server checks
  the role on every page and every API call. Nothing to restart.
- Taking a role away never deletes what they did: their past decisions and
  the audit lines stay.
- Someone leaving the company: `revoke` every role they hold, then in the
  Supabase dashboard (Authentication → Users) sign them out or ban the account.

### Checking it worked

1. `npm run staff:role -- list` shows the change.
2. The new reviewer logs in at `/ops/login`, passes two-step, and sees the
   ID checks at `/ops/kyc`. A removed reviewer gets "not found".
3. The audit log has a line `ops.staff-role-granted` or
   `ops.staff-role-revoked` (Supabase → Table editor → `audit_log`).

### Rules that stay true whoever the reviewer is

- Nobody can review **their own** ID check (the server refuses).
- Each check is decided **once**; looking at a check and every decision are
  in the audit log.
- Keep **at least two** reviewers once there are real customers, so one
  person's own ID check, holiday or illness never blocks the queue.

### Without the script (emergency only)

In the Supabase SQL editor (no audit line is written, so add a note in the
build log). The account must already be a staff account
(`select public.make_staff_account(id) from auth.users where email = '…';`):

```sql
insert into public.staff_roles (user_id, role)
select id, 'kyc_reviewer' from auth.users where email = 'reviewer@example.com';

delete from public.staff_roles
where role = 'kyc_reviewer'
  and user_id = (select id from auth.users where email = 'reviewer@example.com');
```

## 7.7 Commit and push

- Commit with the company email, and a message saying what and why.
- `git push` only after the backend developer says yes.
- If a push fails with a network error, check `git status -sb` before trying
  again: "ahead 2" means nothing arrived.
