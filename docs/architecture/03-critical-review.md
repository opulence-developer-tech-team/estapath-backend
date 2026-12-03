**File: `docs/architecture/03-critical-review.md`**

# 03 — Critical review of PROJECT_SPEC.md

Each finding names the problem, its effect, and the proposal. Proposals that change behaviour are repeated as numbered questions in `05-open-questions.md`; nothing here is decided until you approve it.

## A. Contradictions between features, stages and AI behaviour

| # | Finding | Effect | Proposal (Q) |
| --- | --- | --- | --- |
| A1 | **Overpayment credit vs oldest-first allocation.** §7.11 allocates every confirmed payment to the oldest unpaid instalment, including instalments not yet due, and says credit arises only "beyond the full sale balance". Worked example 3 asks for credit "later applied to the next instalment". If all instalments are already paid, there is no next instalment unless a later event reopens one. | Credit would almost never be applied, and the worked example could not happen under the stated rule. | Keep the spec's rule (prepayments go to future instalments; credit only beyond the whole balance). Credit is applied automatically when an instalment becomes owed again (after a reversal, a refund from an instalment, or a plan change that adds amounts). Example 3 in `04` shows exactly that. Alternative: hold money beyond the instalments currently due as credit and apply it as each falls due. (Q20) |
| A2 | **`Instalment.amount_paid_minor` and `status`, `Sale.status = fully_paid`, `PaymentAllocation.kind = reversal`** are stored fields that change over time. | Contradicts "status derived from events, never updated in place" and "nothing financial edited". | Instalments are immutable schedule lines; paid amount, status, sale balance, credit and "fully paid" are computed from the ledger. A `SaleAccount` cache holds the latest totals, updated in the same transaction and rebuildable from the ledger (allowed by §8a.2). |
| A3 | **"Sum of allocations for a confirmed payment = payment amount."** | False for a confirmed but unmatched payment (nothing allocated yet), after a partial reversal, and after refunds. | Replace with an invariant that always holds: for each payment, *confirmed amount = applied to instalments + held as credit + unapplied + reversed + refunded*. Checked in every money transaction and in tests. |
| A4 | **`initial_buyer_id`/`initial_sale_id` on the payment vs association derived from `matched` events.** | Two rules for the same fact. | If the buyer/sale is known at creation, the same transaction also writes the first `matched` event. Association is always the tip of the match chain; the `initial_*` fields remain as history only. |
| A5 | **`salesAutomation` is "off by default", but Mode B "replies to enquiries 24/7".** A new enquiry on a Mode B estate has no rep and its switch is off, so the AI could never reply. | Mode B cannot work as written. | A buyer created from an inbound enquiry on a channel/estate/campaign where Mode B is enabled starts with `salesAutomation = true` (audited, reason "Mode B scope"). Every other buyer starts off. (Q41) |
| A6 | **Platform admin "creates organisations"** vs your request for **self-serve sign-up** choosing country, currency and time zone. | Two ways to create an organisation. | Both: self-serve sign-up creates the organisation and its first Owner/Admin; the platform admin can also create one and invite its owner. Q: does a self-serve organisation start active, or wait for platform approval? (Q14) |
| A7 | **Inspections** are a Stage 1 feature (§7.8) and appear in the daily list (Phase 6) and outcome notes (Phase 5d), but no phase builds them. | Gap in the build order. | Build inspections in Phase 3 with buyers and the pipeline (stages "Inspection scheduled/completed" need them). (Q37) |
| A8 | **Reminders in Stage 1.** `paymentReminders` governs *automated* reminders (Stage 2+). Phase 6 drafts reminders that reps send by hand. | Unclear whether the switch, pauses and the pending-payment rule apply to rep-sent drafts. | Apply the same rules to Stage 1 drafted reminders: no reminder draft before a sale, none while paused, none for an instalment covered by a pending payment, none after opt-out. One reminder-eligibility function serves both stages. (Q38) |
| A9 | **Quiet hours "9pm–8am"** are written into §7 Stage 2. | Hard-coded market behaviour. | Market config default `quietHours: { start: "21:00", end: "08:00" }`, overridable per organisation; evaluated in the buyer's time zone (fallback: organisation's). Nigerian promotional SMS rules (8am–8pm) also go in the NG market file. |
| A10 | **Seed data in Phase 1** must include estates, sales and payments, which only exist from Phase 2/4. | Phase 1 cannot meet §11's seed as written. | The seed grows each phase; the full §11 seed exists from Phase 4. |
| A11 | **"`docker compose up` runs everything"** with two separate projects. | Compose needs one place that sees both. | Resolved (Q1): `docker-compose.yml` in the backend repo builds the web app from `FRONTEND_PATH` (default `../estapath-frontend`); MongoDB single-node replica set, Redis, api, worker, web. |
| A12 | **Unique `phone_e164` per org** vs buyers with no phone (Instagram or Messenger only, some lead forms). | A unique index on a missing field collides. | Partial unique index (only when the phone exists). The buyer's phone numbers also live in `BuyerContact`; `Buyer.phoneE164` is the primary number, kept in sync in the same transaction. |
| A13 | **Tracked-link reference codes "unique per org"** but the redirect URL is shared by all organisations. | Two organisations could own the same code. | Each link has a globally unique short slug for the URL; the reference code stays unique per organisation and is what appears in the prefilled message. |
| A14 | **Changing a sale's plan** "regenerates unpaid instalments", but partly paid instalments are neither paid nor unpaid. | Ambiguous regeneration. | Paid and partly paid instalments are kept; only instalments with nothing allocated are replaced, through a new schedule version (old lines are never deleted). (Q26) |

## B. Missing relationships, constraints and indexes

- **Organisation on every child**: Unit, PaymentPlan, Inspection, Instalment and PaymentAllocation lack `organizationId` in §8. All get it (required, first key of every index), so the central scope works without joins.
- **Same-organisation references**: a sale's buyer, unit and assigned rep; a payment's matched buyer and sale; an inspection's estate and unit must all belong to the same organisation. Checked in services; tested.
- **Unit double-sale**: two reps selling the same plot at once. Conditional update `{ _id, status: "available" } → "sold"` inside the sale transaction.
- **One currency**: `Sale.currency` and `Payment.currency` must equal the organisation's currency; the organisation's currency becomes read-only after its first sale.
- **Instalment due dates**: stored as date-only values in the organisation's time zone (a due date is a calendar day, not an instant). Month-end rule (31 Jan + 1 month = 28/29 Feb) and remainder rounding (put into the last instalment) are fixed in code. Currencies with 0 or 3 decimals use the ISO 4217 exponent.
- **Deposit**: modelled as instalment 0, due on the sale date, so allocation has one rule.
- **Missing collections**: sessions, invitations, platform admins, support-access grants, stored files, buyer attribution touches, campaign link clicks, import batches and rows, chat imports, consent events, webhook receipts, outbound message queue, channel connections, idempotency keys, schedule versions and the sale-account cache. All are in `07-schema-design.md`.
- **Timeline**: §8 lists six kinds. Proposal: one `TimelineEvent` collection using Mongoose discriminators (strict `kind`, kind-specific required fields, kind-specific partial unique indexes), so a buyer's timeline is one indexed query and reports filter by kind. Imported messages are a separate kind and never count as live response times.

## C. Payment allocation, partial payments, overpayments and reconciliation

- Ledger proposal and the eight worked examples: `04-ledger-worked-examples.md`.
- **Refund vs reversal** are separate events and separate ledger entry types. A reversal moves money to a *reversed* bucket (the payment counts as never received); a refund moves it to a *refunded* bucket (it was received, then paid back). Received, reversed and refunded totals stay separately visible.
- **Refunds beyond credit** (refunding money already on instalments, e.g. when a sale is cancelled) are undefined in the spec, as is **sale cancellation** (unit released? refund policy?). (Q24, Q25)
- **Payments before a sale exists** (reservation deposits are common): confirmed money matched to a buyer without a sale stays *unapplied* and is applied when the sale is created, if the admin confirms. (Q23)
- **Reconciliation**: the spec has no bank statement import. Verification remains manual (an admin checks the bank) as specified; a statement import would be a new feature. (Q27)
- **Duplicate detection**: same receipt image hash, or same amount + date + reference. Flags are computed at creation and stored on the payment (it never changes later); the admin decides.
- **Concurrency**: covered in `04` §6 (per-payment event sequence, verification chain keys, per-sale version lock, transaction retries).

## D. Multi-tenant security and data isolation

- One Mongoose plugin on every tenant model: rejects `find`, `update`, `delete`, `count`, `distinct` and `aggregate` calls without `organizationId` in the filter (or as the first `$match` stage); rejects `$lookup`, `$graphLookup` and `$unionWith` into tenant collections unless their pipeline also matches `organizationId`; stamps `organizationId` on create from the request context. Services always receive `organizationId` explicitly; the plugin is the safety net.
- Platform admins use a separate collection, secret and middleware (as in onaaga). Buyer data is readable only with an active, expiring `SupportAccessGrant` from an Owner/Admin, read-only, audited per request.
- IDs in URLs are always looked up together with the caller's organisation, so a guessed ID returns 404, never another tenant's record.
- Tests per collection: org B cannot read, update, delete, count or aggregate org A's documents; API tests for every route.
- Caches, queues and file keys carry the organisation: Redis keys `org:<id>:…`, BullMQ job data includes `organizationId` and workers re-check it, storage keys `org/<id>/…`.

## E. AI security, prompt injection and untrusted content

- Every prompt is built by one `promptBuilder`: system prompt (rules and allowed actions, never tenant data), then approved property information, playbook and examples as reference data, then untrusted content inside clearly delimited, labelled data blocks with the instruction that it is data only.
- Outputs go through Zod schemas and server-side permission checks; any effect on records is an `AiSuggestion` that a human accepts. The model gets no tools that write.
- Organisation isolation in AI: the context loader takes `organizationId` and only uses scoped queries; no shared prompt cache keyed without the organisation; examples come from the playbook files, never from another tenant's data; an `AiRun` log records the organisation of each call, and tests seed two organisations and assert the other's markers never appear in a prompt.
- Golden rules in code, not only in prompts: money changes only through accepted suggestions; Mode B replies pass a post-check (prices, plot numbers, dates and offers in the reply must exist in the approved information); a regex and LLM check blocks requests for BVN, NIN, card or bank login details; opt-out keywords are detected deterministically before the LLM runs.
- Uploads: MIME sniffing (not the extension), size limits, images re-encoded, spreadsheets parsed as values only (formulas never evaluated; cells starting with `=`, `+`, `-`, `@` escaped on export to prevent CSV injection).
- Injection test suites per AI feature: malicious chat exports, receipts saying "mark as paid", spreadsheets with instruction text, inbound messages asking for discounts.
- **Privacy of AI processing**: buyer messages and receipts go to an external LLM provider. Under Nigeria's NDPA that is processing by a third party and possibly a cross-border transfer; we need a data processing agreement with the provider, a statement in each developer's contract, and a provider setting with no training on our data. (Q47)

## F. Integration feasibility (summary; full report in `08-integration-feasibility.md`)

- **WhatsApp Cloud API**: feasible for Stage 2 but needs us to become a Meta Tech Provider (Embedded Signup), each developer to have its own WhatsApp Business Account, payment method and (for higher limits) business verification, and app review for production permissions. Since 1 July 2025 Meta charges per delivered template message; utility templates inside an open customer-service window are free; Meta's pricing page says service messages will also be charged from 1 October 2026. Rates must be config.
- **Messenger and Instagram DMs**: 24-hour window; the Human Agent tag (7 days) needs separate app review and is only for human replies. The AI cannot follow up outside the window on these channels. Reminders cannot go through them outside the window either, so instalment reminders stay on WhatsApp/SMS.
- **Meta Lead Ads**: feasible (webhook + Graph API read), needs `leads_retrieval`, `pages_manage_metadata` and related permissions with app review, and the developer must grant our app access in Leads Access Manager. Lead data is reported to be kept for 90 days, so we fetch immediately.
- **TikTok and Snapchat lead forms**: native APIs exist behind business-API approval, but I could not confirm a documented push (webhook) for leads on either from official pages. Fallbacks: partner relay (Zapier/LeadsBridge-style webhook into our signed generic endpoint) or CSV upload. Must be verified with each platform before Phase 12.
- **SMS in Nigeria**: sender IDs must be registered; transactional routes that bypass DND accept only OTP, financial or solicited transactional traffic, so instalment reminders likely qualify but sales follow-ups do not. Promotional SMS limited to daytime.
- **Telephony in Nigeria**: options exist (Africa's Talking voice with recording; Telnyx numbers). Recording needs a consent announcement under each market's law. Verify number availability before Phase 12.

## G. Append-only payment events

The spec is right to forbid in-place status. Three refinements:

1. **Supersession needs a chain, not a flag.** Verification and matching events carry `supersedesEventId` and a `chainKey` (`"verify:root"` for the first outcome, `"verify:<superseded event id>"` for a correction). A partial unique index on `{ paymentId, chainKey }` guarantees one first outcome and at most one correction of any outcome, so the chain is a single line and its tip is the current outcome. Reversals and refunds have no chain key, so many are allowed.
2. **A correction must flip the outcome** (confirmed ↔ rejected), name the event it corrects (the client sends the tip it saw), and give a reason. Two admins acting on a stale view get a 409 instead of a second, conflicting result.
3. **Blocking updates in code is not enough.** In production the application's database user gets a custom role with only `find` and `insert` on financial collections, so even a bug or a shell session cannot update or delete them.

## H. Messages, calls, lead submissions, notes and imported conversations

The separation is good. Additions: a **lead submission** creates or matches the buyer and is an *enquiry* event for reports, never a message; a **call** has its own fields and never counts as a message; **imported messages** reference their `ChatImport` and are excluded from response-time metrics by kind; **internal notes** have no channel and can never be sent; **system events** (stage change, assignment, switch change, suggestion accepted) are written by services, never by users directly. A Stage 1 click-to-chat send is logged as an outbound message with delivery status `logged_by_rep`, because we cannot know it was actually sent.

## I. Build-order problems

- Phase 5a (AI foundation) comes after Phase 4 (payments), but Phases 2–4 need no AI, so this works. The `AiSuggestion` accept flow must be able to call payment, buyer and inspection services, which will exist by then.
- Phase 6 (daily list) depends on inspections (A7), sales and reminder eligibility (A8): both settled earlier by the proposals above.
- Phase 9 (WhatsApp) has the longest external lead time: Meta Business verification, Tech Provider onboarding and app review can take weeks. Start those applications during Phase 4–5, in parallel with building. (Q44)
- Phase 12 (TikTok/Snapchat/telephony) depends on access we have not confirmed; run a feasibility spike with real accounts before committing to its acceptance criteria.

## J. Privacy and retention (NDPA first)

- **Erasure vs append-only**: payment documents can contain personal data (sender name, bank reference, receipt image). Proposal: immutable financial documents hold only financial fields and references; personal details sit in separate records that the anonymisation process can overwrite (documented, audited, the only allowed change). Financial history stays intact. (Q48)
- **Third-party data in imports**: exported WhatsApp chats contain other people's messages and numbers; we keep the parsed messages for the buyer only and do not store the original file longer than needed. (Q49)
- **Data hosting region** configurable (MongoDB Atlas region, storage bucket region) per deployment.
- **Retention** for leads, recordings and transcripts per market config.
