**File:** `estapath-backend/CLAUDE.md`

# Working on Estapath (backend)

Estapath is a sales and payments tool for Nigerian property developers. There are two repos:
- **estapath-backend** (this one): Express 5, Mongoose 9, Vitest, Joi. It also holds the docs.
- **estapath-frontend**: Next 16, React 19, Tailwind v4, Playwright.

## Source of truth: read before changing anything

| What | Where |
| --- | --- |
| The product, phases and approved decisions | `PROJECT_SPEC.md` (§13 phases and phase notes, §15 decisions) |
| What is built, decisions made while building, commit hashes | `PROGRESS.md` |
| How to run, test, seed, reset, verify; database users | `RUNBOOK.md` |
| Design documents and resolved questions | `docs/architecture/` (`05-open-questions.md`, the ledger `04`/`07`, imports `09`, first load `10`, receipts `11`, database users `12`, Phase 8 `18`, a new company's first hour `19`) |
| Walkthrough and security reports | `docs/qa/` |
| Design notes | `docs/design/` |

If the docs and the code disagree, ask the owner; don't guess.

## Conventions

- **Copy the shape of the owner's reference projects.** Copy patterns and structure only, never their secrets:
  - backend: module folders with `entity`, `interface`, `enum`, `service`, `controller`, `router`, `validator`;
  - frontend: as in the frontend's `AGENTS.md`.
- **Enums, never string-literal unions.**
- **`process.env` is read only in `src/config/index.ts`** (a test checks this).
- **Every collection has the tenant plugin, plus soft delete, append-only or never-deleted as `07` says.** Each also needs:
  - its indexes;
  - an import in `src/scripts/entities.ts`;
  - two-organisation isolation tests;
  - a row in `src/config/appRole.ts` (the database role; a test fails without it).
- **Every create route requires an `Idempotency-Key`** (`middleware/idempotency.ts`). Money routes use `idempotency`, which also gets the longer deadline.
- **Every bug fix comes with a test that fails first.**
- **Every `.md` file starts with its `**File:**` path line.**
- **Plain words in messages and docs.**
- **Never run prettier.**

## The money rule

- **Money is integer minor units, always.**
- **Each money operation is one transaction** (`07` §10), through `src/ledger`.
  - Caches are written with their version in the filter.
  - History is append-only: payments, events, ledger lines, instalments, schedule versions.
- **Never change the ledger rules, version checks or audit content to make something faster.** Every ledger, worked-example, concurrency and failure-halfway test must pass unchanged.
- **Walkthroughs, e2e tests and design shots touch only QA records:**
  - they never change a seeded sale or payment (`SEED-…`);
  - every money scenario makes its own QA buyer, sale and payments.

## Standing rules

- **Commit and push each slice as soon as it builds and passes:**
  1. Run `gitleaks protect --staged --no-banner` first.
  2. Stage files by name, never `git add -A`.
  3. Add no author or Co-Authored-By trailer.
- **Secrets:**
  - Never open, print, log, screenshot or commit `.env` or any value from it.
  - Filter command output so connection strings and database hosts never show.
  - Never print Playwright's `error-context.md`: it holds the seed password.
- **Atlas:**
  - Never change Atlas, and never widen a database role; the owner does that.
  - Never point anything at a database other than `estapath-test`.
- **The live AI check:** the owner runs `npm run test:live`; never run it.
- **Before every run, check disk:** stop if `df -h /` shows less than 10 GB free. Never delete the owner's files.
- **Phases:** stop for the owner's review at the end of each phase or part, as the prompt says.
- **Phase 8 and launch:** before any Phase 8 or launch work, read the "Production Atlas checklist" in `docs/architecture/12-atlas-least-privilege.md` §8.

## Testing

- **Unit and API tests:** `npm test` (in-memory replica set) and `npm run typecheck`.
- **Docker-stack, walkthrough and design-shot runs use the local test database** (`docker-compose.localdb.yml`; RUNBOOK §3, "The local test database").
- **Verifying a phase:**
  - three full passes on the local database, zero failures: production on a phone (slow 3G), production on a desktop, development on a desktop (the owner dropped development phone on 27 December 2026);
  - one short Atlas check (production, phone); rule B applies only there;
  - a seeded-money snapshot (`npm run walkthrough:money-snapshot`) before and after, on both databases.
- **The walkthrough's steps soft-fail**, so always read the results JSON, not just Playwright's summary.

## Speed budgets

- **Query budgets:** `tests/api/queryBudgets.test.ts` holds each endpoint's most database round trips. Lower a budget when you cut queries. Raise one only with a reason written beside it.
- **Production time budgets** are in RUNBOOK §14. First-load speed on phones is in `docs/architecture/10-first-load-speed.md`.
