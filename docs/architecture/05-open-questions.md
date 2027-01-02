**File: `docs/architecture/05-open-questions.md`**

# 05 — Open questions and proposed resolutions

★ = blocks Phase 1.

## Status: all resolved (3 December 2026)

Every question is approved as proposed **except the changes below**, which override the table rows.

| Q | Decision |
| --- | --- |
| Q1 | **Changed twice; final:** two separate git repositories. `estapath-backend/` (new repo) holds the API, worker, `PROJECT_SPEC.md`, `PROGRESS.md`, `RUNBOOK.md`, `docs/` and `docker-compose.yml`. `estapath-frontend/` keeps its existing repo. `estapath/` is only a local folder, not a repo. Same commit message prefix per slice in both repos; PROGRESS.md records both hashes. npm in each app |
| Q2 | Joi for all HTTP input and webhooks; Zod only for LLM outputs |
| Q3 | Not blocking. Domain not bought yet: `COOKIE_DOMAIN`, `APP_URL`, `API_URL`, `SHORT_LINK_URL` env vars; localhost in development; `app.` / `api.` / `go.` subdomains in production |
| Q5 | Node 24 LTS everywhere: Dockerfiles, `.nvmrc`, `engines` |
| Q6 | Gmail SMTP in development; sending domain later |
| Q7 | **Changed.** Default model `claude-sonnet-5-5`. `claude-haiku-5-5` for bulk extraction (imports, receipt field extraction) where tests show it is accurate enough. `claude-opus-5-5` only for a task where tests show Sonnet is not good enough. One model per task through config. **Amended 6 December 2026** (PROJECT_SPEC.md §15, item 3): each AI task has its own model setting through the `llm` provider interface, open models included. The strongest model goes only where quality matters most; cheaper, faster models do simple bulk jobs such as extraction and classification. Every AI call is metered per organisation (tokens and cost on `AiRun`). Each plan has a monthly AI allowance, with a warning at 80% and a clear message at the limit, while the rest of the app keeps working. A platform-wide spending cap alerts the platform admin, and the Owner/Admin get an AI usage screen. After the pilot, models are compared on a set of real pilot examples, and a task moves to a cheaper model only where it scores as well (item 4) |
| Q17 | **Changed.** A grant must name one platform admin (`platformAdminId` required). Default 72 hours, maximum 30 days, revocable, every request audited |
| Q20 | Spec rule kept: credit applied automatically when an instalment becomes owed again |

Design corrections 1–9 from the same review are applied in `04` (§2, §3 rules 7–8, §6, example 9) and `07` (§1a, AuditEvent, SupportAccessGrant, Invitation, LedgerEntry, SaleAccount, PaymentState, §10, §12) and `RUNBOOK.md`.

The three mandatory questions from Section 0:
- **(a) Refunds vs reversals**: answered in `04-ledger-worked-examples.md` §5.
- **(b) Corrections vs conflicting results, concurrency**: answered in `04` §6.
- **(c) Foundational vs phase-specific schemas**: answered in `07-schema-design.md` §0.

## A. Structure and stack

| Q | Question | Why it matters | Proposed resolution |
| --- | --- | --- | --- |
| Q1 ★ | The spec asks for a pnpm monorepo; you asked for two folders following your conventions. How are they versioned and run together? | `docker compose up` must start everything; PROGRESS.md lives at "the repo root" | `estapath/` becomes one git repository holding `estapath-backend/`, `estapath-frontend/`, `docs/`, `PROGRESS.md`, `RUNBOOK.md` and a root `docker-compose.yml`. npm in each app. The frontend's current repository (one create-next-app commit) is replaced. No `packages/shared`: frontend enums mirror backend enums with "Mirrors …" comments |
| Q2 ★ | Joi (your convention) or Zod (spec) for input validation? | Every endpoint's validator | Joi for HTTP bodies, queries, params and webhooks, written as onaaga's validator classes; Zod only for LLM outputs |
| Q3 ★ | Product domain and subdomains? | Cookies must be shared between app and API; tracked links need a short host | `app.<domain>` (Next.js), `api.<domain>` (Express), short links on `go.<domain>` served by the API. Needs the domain name from you |
| Q4 | Hosting | Phase 8 | As the spec says: Docker on a VPS, MongoDB Atlas (region near the market; Atlas Johannesburg or Europe for Nigeria), S3-compatible storage in the same region |
| Q5 ★ | Node.js version | onaaga uses Node 20, which reached end of life in April 2026 | Node 24 LTS in Docker and locally |
| Q6 | Staff email provider | Verification, invitations, password reset | Same as onaaga: Gmail SMTP in development, ZeptoMail in production, Resend fallback. Needs a sending domain |
| Q7 | LLM provider and model | Cost and quality of every AI feature | Anthropic Claude behind the `llm` provider interface, chosen by env vars (`LLM_PROVIDER`, `LLM_MODEL`); default model `claude-opus-5-5` for every AI task, with structured outputs validated by Zod and image input for receipts and ledger photos. Using a cheaper model for bulk extraction is your call; the interface allows one model per task through config |
| Q8 | Logging format | Spec: JSON logs, masked phones, no bodies at info level | Keep `Logging.info/warn/error`; JSON in production, coloured text in development; `mask()` for phones and emails; message bodies and receipt text only at debug level |
| Q9 | File storage | Receipts and ledger photos are private | S3-compatible private bucket (Cloudflare R2, EU), read only through the API after an organisation check; no links to storage. Local folder in development. Not Cloudinary. (Changed by the owner on 29 December 2026, doc 18 §F2; it first said links that last a few minutes) |
| Q10 ★ | Test tools (neither reference codebase has tests) | Every slice needs tests; transactions need a replica set | Backend: Vitest + Supertest + `mongodb-memory-server` replica set. Frontend: Playwright end-to-end tests at a 390 px phone viewport, plus Vitest for utilities |

## B. Accounts, roles and tenancy

| Q | Question | Proposed resolution |
| --- | --- | --- |
| Q11 ★ | Session design | onaaga's access + refresh tokens, carried in `httpOnly`, `Secure`, `SameSite=Lax` cookies on the parent domain. Access JWT 15 minutes; refresh token random, stored as a SHA-256 hash in `Session` with device info, rotated on every refresh, reuse of an old token revokes that session. Writes also require an `Origin` check (as conversion-tool's proxy does) |
| Q12 ★ | Codes and links | 6-digit email OTP for verification and password reset, stored hashed, 10-minute expiry, 5 attempts, 30 s resend cooldown, reset requests always answer "if an account exists…". Invitations: a one-time link (token hashed, 7-day expiry) that opens "set your password" |
| Q13 ★ | Can one email belong to two organisations? | Not in Stage 1: email is globally unique, one user = one organisation. A rep moving company gets a new invitation after the old account is deactivated. (Multi-org membership can be added later with a membership collection) |
| Q14 ★ | Do self-serve organisations need platform approval? | No: active once the owner verifies their email; the platform admin can suspend. Sign-up is rate-limited |
| Q15 ★ | Roles and permissions | Roles `owner_admin` and `sales_rep` as specified. Per-user permission flags for reps, off by default: `recordPayments`, `verifyPayments`, `exportData`. Owner/Admins have all. The last active Owner/Admin cannot be demoted or deactivated |
| Q16 ★ | Which countries can sign up? | Only countries with a market config file (Nigeria at launch). Choosing the country fills currency, time zone and locale from the market file; currency and time zone stay editable at sign-up. Other countries see "not yet available, request access" (no data collected beyond an email) |
| Q17 | Platform support access | Owner/Admin grants read-only access for a chosen duration (default 72 hours), revocable; every request under it is audited and shown to the organisation |
| Q18 ★ | Session length | Refresh 30 days rolling; "log out" ends the current device; "log out everywhere" in settings; deactivating a user revokes all their sessions at once |
| Q19 | Audit log retention | Keep everything (no TTL); archive older than 2 years to cold storage later if size requires |

## C. Money and ledger

| Q | Question | Proposed resolution |
| --- | --- | --- |
| Q20 | Overpayment credit rule (review A1) | Spec rule: prepayments go to future instalments, credit only beyond the whole balance; credit applied automatically when an instalment becomes owed again. Alternative: keep money beyond currently-due instalments as credit and apply it as each falls due |
| Q21 | Approve the ledger design | Lots and adjustments in `LedgerEntry`, `PaymentEvent` chains, `SaleAccount` cache and lock, two history views (as recorded / as corrected), as in `04` |
| Q22 | Can the person who recorded a payment also verify it? | Yes by default (small teams); organisation setting "require a different person to verify" |
| Q23 | Money received before a sale exists (reservation deposits) | Allowed: payment matched to the buyer only; once confirmed it stays unapplied on the buyer; when the first sale is created, the admin is offered "apply ₦X unapplied money to this sale" (one tap) |
| Q24 | Refunds beyond credit | Allowed only for Owner/Admin, with explicit "refund from instalments" choice and reason; instalments become owed again unless the sale is cancelled in the same action |
| Q25 | Sale cancellation | Owner/Admin cancels with a reason; the unit goes back to `available`; reminders stop; money already paid stays on the ledger until refunded (refund screen offered next). Cancellation is recorded once and never edited |
| Q26 | Plan changes after payments | New schedule version: instalments with anything allocated are kept, those with nothing allocated are replaced; money is re-applied through the same rules; old versions remain for history |
| Q27 | Bank statement import for reconciliation | Not in the spec; out of scope. Verification stays a manual check against the bank, as specified |
| Q28 | Manual allocation override | Owner/Admin only, with a reason; recorded as release + allocation entries |
| Q29 | Schedule arithmetic | Due dates are calendar dates in the organisation's time zone; month-end clamps (31 Jan → 28/29 Feb); remainders from rounding go to the last instalment; deposit = instalment 0 due on the sale date; frequency monthly in Stage 1 (weekly/quarterly via config later, as the spec says) |

## D. Product behaviour

| Q | Question | Proposed resolution |
| --- | --- | --- |
| Q30 | i18n | `resources/en/*.ts` typed copy chosen by the organisation's locale; `Intl` for numbers, money and dates; English only at launch |
| Q31 | Buyer source list | The eight platforms plus `referral`, `realtor`, `walk_in`, `import`, `other`; organisations can hide entries but not add codes (reports stay comparable) |
| Q32 | Stage moves | Reps move buyers freely between the early stages (with a system event). `Purchased` is set when a sale is created; `Paying instalments` and `Fully paid` follow the ledger automatically; `Lost` requires a reason |
| Q33 | "The right rep" for new leads | Campaign's assigned rep if set, otherwise round-robin among active reps, otherwise the owner. Configurable per organisation |
| Q34 | Duplicates on manual entry | Same phone in the organisation: show the existing buyer and stop (unique index). Similar name without phone match: warn only. Cross-channel merge suggestions arrive in Phase 11 |
| Q35 | Deleting buyers | Owner/Admin soft delete only; personal-data deletion requests anonymise the buyer and related personal fields, keep financial records. (29 December 2026, doc 18 §E: how, and refused in production for a buyer who paid until a lawyer has answered) |
| Q36 | What counts as an enquiry in metrics | A buyer's `enquiredAt` (first contact) when the source is not `import`; imported buyers count only if the import gives a past enquiry date, and never in the period they were imported |
| Q37 | Inspections phase (review A7) | Phase 3 |
| Q38 | Stage 1 reminder drafts (review A8) | Same eligibility rules as automated reminders |
| Q39 | Daily list | Computed live: overdue and due-today follow-ups, inspections today and tomorrow, buyers with overdue instalments (excluding those covered by a pending payment), new unassigned leads for owners. Ordered by urgency; each item with a one-line reason and a drafted message (from Phase 6) |
| Q40 | Logging a click-to-chat send | One tap after returning from WhatsApp; recorded as an outbound message with status `logged_by_rep`; updates `lastContactAt` |
| Q41 | `salesAutomation` for Mode B (review A5) | Buyers created from inbound enquiries in a Mode B scope start with it on; all others off |
| Q42 | Approving property information | Any Owner/Admin may approve, including their own edit (small companies); the approver and time are recorded |
| Q43 | WhatsApp number in Stage 1 links | Each campaign has a destination phone number (default: the organisation's sales number in settings) |
| Q51 | Historical payments from imports (Excel, ledger photos) | Created as pending payments with source `import`. On the review screen an Owner/Admin can mark rows "already verified against our records", one by one or all at once; that writes a normal `verification_confirmed` event per payment, so golden rule 8 still holds |

## E. Integrations

| Q | Question | Proposed resolution |
| --- | --- | --- |
| Q44 | Meta approvals take weeks | During Phase 4–5, you create the Meta Business portfolio, complete business verification, and we apply for Tech Provider/Embedded Signup and app review, so Phase 9 is not blocked |
| Q45 | SMS provider for Nigeria (Stage 4) | Behind the messaging adapter; choose between Termii and Africa's Talking after a price and DND-route test. Sender ID registration starts a month before Phase 11 |
| Q46 | Telephony (Stage 5) | A one-week spike with Africa's Talking voice and one other provider before Phase 12, confirming number availability, recording, and the consent announcement |

## F. Privacy

| Q | Question | Proposed resolution |
| --- | --- | --- |
| Q47 | Buyer data sent to the LLM provider | Data processing agreement with the provider; no training on our data; developer contracts state AI processing; only the fields a task needs are sent; phone numbers are masked in prompts where not needed |
| Q48 | Anonymising personal data on immutable payments | Personal details (sender name, bank, receipt file reference) sit in `PaymentParty`, which anonymisation may overwrite; the payment itself stays immutable |
| Q49 | Imported chat files | Original files deleted 30 days after the import is reviewed; parsed messages kept on the buyer's timeline |
| Q50 | Data hosting region | One region per deployment, set by configuration (Atlas cluster and bucket); documented in RUNBOOK.md |

## G. Part 8.2, answered by the owner (1 January 2027)

The detail is in [19-first-hour-design.md](19-first-hour-design.md), G7 and G8.

| Question | Answer |
| --- | --- |
| Should sign-up stop telling whether an email has an account? | Yes, and so must every other public sign-in route (19 §D9) |
| Changing the price of many plots at once? | Yes, kept small: only the price, at most 500, all or none (19 §A4) |
| Who is the real person to time? | Somebody in a developer's office who has never seen Estapath. The owner finds them before launch |
