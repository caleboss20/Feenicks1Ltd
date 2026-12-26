# How Feenicks1 works: start here

> **In simple words:** this folder explains the whole Feenicks1 app, the part
> people see (the frontend) and the part that keeps the money and the
> accounts (the backend). It is written for someone new to backend work, so
> anyone on the team can read it and explain it to the CEO or an investor.

## Read in this order

| # | File | What it explains |
|---|---|---|
| 1 | [1-the-app-today.md](1-the-app-today.md) | The frontend as it is now: screens, folders, how data flows, demo mode |
| 2 | [2-backend-architecture.md](2-backend-architecture.md) | The backend we are building on Supabase: requests, login, the proxy, the database, money |
| 3 | [3-security-owasp.md](3-security-owasp.md) | How we protect users and money, checked against the OWASP Top 10 (2025) |
| 4 | [4-decisions.md](4-decisions.md) | What has been decided, what is still open, and who decides it |
| 5 | [5-code-organisation.md](5-code-organisation.md) | How the backend code is laid out: modules, layers, comments, and how it grows with teams |
| 6 | [6-challenges-and-fixes.md](6-challenges-and-fixes.md) | Every problem we hit (security holes found early, Supabase limits, tools, network) and how it was fixed |
| 7 | [7-setup-and-checks.md](7-setup-and-checks.md) | Run the app, the settings file and secrets, add a route safely, change the database, the checks before a commit |
| 8 | [8-what-each-part-does.md](8-what-each-part-does.md) | Each feature and guard: what it does for the user, the system and the company |
| 9 | [words.md](words.md) | Every technical word used in these docs, in plain English |
| 10 | [build-log.md](build-log.md) | A dated record of each backend change: what, why, and how it was checked |
| 11 | [api/](api/README.md) | **API reference**: every route, who may call it, what to send, every answer and status code, rate limits, examples; plus `openapi.yaml` for tools |

**New to the team?** Read 1, 2, 3 and 5 to understand the app, 7 to start
coding, 11 when you call or build a route, and 6 before you get stuck. **Explaining it to the CEO or an
investor?** Start with 8.

## Three rules for this project

1. **The design does not change.** The customer screens, styles and wording
   stay as they are. The backend connects through the `…Service.ts` files
   only (see part 1). A design change happens only when the backend developer asks for it.
2. **Document as we build.** Every backend change updates the part of these
   docs it touches, adds a line to [build-log.md](build-log.md), and adds any
   problem met to [6-challenges-and-fixes.md](6-challenges-and-fixes.md), in
   the same commit. The docs are pushed to GitHub with the code.
3. **Security first.** Every feature is checked against the OWASP Top 10
   before it ships (part 3). A money app that is easy to break will not
   survive.

## How each section is written

- It opens with **"In simple words"**: the idea without jargon.
- Each technical word is explained the first time and added to
  [words.md](words.md).
- Money maths is shown with **real numbers**.
- It says **what happens when the part fails**, and **why we built it this
  way** (and what we chose not to use).
- File names and details come after the simple version, for developers.

## The app in one picture

```
 ┌──────────────── The phone (frontend, already built) ────────────────┐
 │  Screens  ──call──▶  …Service.ts files  ──today──▶  demo store       │
 │                                         └─soon───▶  our API (below)  │
 └──────────────────────────────────────────────────────────────────────┘
                                   │ HTTPS
                                   ▼
 ┌──────────────── Our server (backend, being built) ──────────────────┐
 │  proxy.ts ─▶ API route ─▶ guard ─▶ check input ─▶ rate limit         │
 │            ─▶ database work (all-or-nothing) ─▶ audit log ─▶ answer  │
 └──────────────────────────────────────────────────────────────────────┘
                                   │
            ┌──────────────────────┼───────────────────────┐
            ▼                      ▼                       ▼
     Supabase (Postgres,     Payment provider        SMS and email
     Auth, Storage)          (MoMo in and out)       providers
```
