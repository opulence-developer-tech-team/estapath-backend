**File: `docs/architecture/README.md`**

# Estapath architecture package (Section 0)

Read in this order. Approved on 3 December 2026 with corrections (applied). Phase 1 is in progress; see `PROGRESS.md`.

| File | Contents |
| --- | --- |
| [01-summary.md](01-summary.md) | 15-point summary of the product, customer, stages, AI roles and limits |
| [02-conventions.md](02-conventions.md) | Your backend (onaaga) and frontend (conversion-tool) conventions, mapped, plus the deviations the spec forces |
| [03-critical-review.md](03-critical-review.md) | Contradictions, missing constraints, money, tenancy, AI security, integrations, build order, privacy |
| [04-ledger-worked-examples.md](04-ledger-worked-examples.md) | Ledger design, worked examples 1–9 (9: reservation deposit with no sale) with documents and transaction boundaries, answers to mandatory questions (a) and (b) |
| [05-open-questions.md](05-open-questions.md) | Q1–Q51, all resolved; decisions table at the top |
| [06-folder-structure.md](06-folder-structure.md) | Root, backend and frontend folder trees, by phase |
| [07-schema-design.md](07-schema-design.md) | Every collection: fields, types, enums, references, validators, indexes, transactions, deletion; tenant isolation (§1a); database users (§12); mandatory question (c) |
| [../../RUNBOOK.md](../../RUNBOOK.md) | Running locally, environment, database users |
| [08-integration-feasibility.md](08-integration-feasibility.md) | Official API requirements, approvals, permissions, costs, limits and regional restrictions for every platform, with sources |
| [09-import-design.md](09-import-design.md) | Phase 5b: importing a developer's existing records |
| [10-first-load-speed.md](10-first-load-speed.md) | First-visit speed on phones; design C (content before the JavaScript) |
| [11-receipt-design.md](11-receipt-design.md) | Phase 5c: receipt reading |
| [12-atlas-least-privilege.md](12-atlas-least-privilege.md) | Database users with least privilege |
| [13-chat-notes-design.md](13-chat-notes-design.md) | Phase 5d: chat import and notes AI (design, waiting for approval) |
| [14-product-principles.md](14-product-principles.md) | Product principles and the passages they are drawn from (design, waiting for approval; never in the product) |
| [15-daily-list-design.md](15-daily-list-design.md) | Phase 6: daily action list and drafted messages (approved 26 December 2026) |
| [16-metrics-design.md](16-metrics-design.md) | Phase 7: dashboard and metrics (approved 27 December 2026) |
| [17-receipts-and-inspection-days-design.md](17-receipts-and-inspection-days-design.md) | Phase 7b: buyer receipts, statements and group inspection days (approved 28 December 2026) |
| [18-ready-for-real-companies-design.md](18-ready-for-real-companies-design.md) | Phase 8: speed, removing a buyer's details, cloud files (8.1 in full); running it for real (8.3) in outline; what the owner must arrange (approved 29 December 2026, with corrections; 8.1 approved 1 January 2027) |
| [19-first-hour-design.md](19-first-hour-design.md) | Phase 8.2: a new company's first hour, the checklist, the rep's tour, Sign in with Google (approved 1 January 2027, with eleven corrections) |

## Phase 1 plan once approved

Shared foundation first, then one slice at a time (endpoint + tests → seed and check data → phone-first screen → connect → end-to-end test).

1. **Foundation:** root repo and `docker-compose.yml` (MongoDB single-node replica set, Redis, api, web); backend skeleton copied from onaaga (`server.ts`, `app.ts`, `config`, `utils`, `middleware`, `Logging` JSON); `connectDB`; `tenant`, `appendOnly`, `softDelete` plugins and `transactionUtil` with their tests (cross-org reads, updates, deletes, aggregations all refused; failure halfway leaves nothing); `AuditEvent`; market config loader with `NG.json`; health check; frontend skeleton copied from conversion-tool (`useHttp`, axios with credentials, Redux store, `RequestErrorModal`, theme tokens, i18n `resources/en`, `format` utils, `proxy.ts`).
2. **Sign-up:** `POST /api/v1/auth/sign-up` (organisation with country, currency, time zone, locale from the market file + first Owner/Admin), verification OTP email, `GET /api/v1/markets`; screens Sign-up and Verify email; end-to-end test on a phone viewport.
3. **Login and logout:** cookies, refresh rotation, logout and log out everywhere; screens Sign-in and a role-based home placeholder.
4. **Roles and permissions:** `requireRole`, `requirePermission`, team list, change role/permissions, deactivate (last Owner/Admin protected); Team screen.
5. **Invite a sales rep:** invitation email with a one-time link, accept-invite screen (set password).
6. **Password reset:** request and reset with OTP; screens.
7. **Platform admin:** separate login, organisation list, create organisation and invite its owner, system health, support-access grants.
8. **Seed and acceptance:** seed one demo organisation (owner, two reps) and a platform admin; tenant-isolation suite green; `docker compose up` runs everything; login works for each role. Then I stop for your review.
