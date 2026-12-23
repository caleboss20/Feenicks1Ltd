# Build log

> **In simple words:** a dated diary of the backend work. Each entry says
> what changed, why, and how it was checked, so anyone can follow the history.

Newest first. One entry per change.

---

## 23 Dec 2026: the docs folder

- **What:** created `docs/` with start-here, the frontend guide, the backend
  architecture, the OWASP security guide, decisions and the word list.
- **Why:** the founder must understand and explain every part of the
  architecture; every later change updates these docs in the same commit.
- **Code changed:** none. No screens, styles or wording touched.
- **Checked:** facts in part 1 read from the code (`investmentPackages.ts`,
  `withdrawalModel.ts`, `paymentModel.ts`, `appLock.ts`, `referralService.ts`,
  `accountProgress.ts`, `next.config.ts`).
- **Next:** answers to the open questions in [4-decisions.md](4-decisions.md),
  then build step 1 (foundations).
