# PROJECT_SPEC.md — AI Sales Assistant for Property Developers

> This file is the single source of truth for this project. Read ALL of it before writing any code.
> If anything is unclear, contradictory or missing, ASK before assuming. Never guess on product behaviour.

---

## 0. How to work on this project (instructions for Claude Code)

**Scope:** the objective is to complete **all development phases** in Section 13 and deliver the **entire application** described in this file. Build Phase 1 first, stop for review, then continue through the remaining phases in order after each approval. Do not treat Phase 1 or the Stage 1 release as the final scope of the project.

1. Read this whole file. Then reply with:
   - a 10–15 bullet summary of what you understood (the product, the customer, the stages, the AI's roles and limits),
   - a **critical review** of this spec for: contradictions between features, stages and AI behaviour; missing database relationships, constraints and indexes; payment allocation, partial payments, overpayments and reconciliation; multi-tenant security and data isolation; AI security, prompt injection and untrusted uploaded content; integration feasibility: the **official API requirements, approvals, permissions, costs and restrictions of every integration** (WhatsApp, Messenger, Instagram, Meta Lead Ads, TikTok and Snapchat lead forms, SMS and telephony providers) and whether each actually offers what this spec needs; append-only payment events (no in-place status updates); the separation of conversation messages, calls, lead submissions, notes and imported conversations; features whose complexity or dependencies make the build order problematic,
   - every question or ambiguity you found. **Do not silently resolve ambiguities**: list each issue, explain its implications and propose a resolution for my approval,
   - a written **integration feasibility report**: for each platform in Section 2b, whether its official APIs actually support the intended workflow, what approvals, business verification, permissions and costs are required, rate limits and regional restrictions, and which features may be blocked, restricted or need an alternative,
   - your proposed folder structure and the **complete Mongoose schema design**: every collection, fields and types, references between collections, enums, required fields and validators, unique and compound indexes, which operations run inside transactions, and what happens on deletion (soft delete vs never delete).
   - in the schema design, **mark which collections are foundational (built in Phase 1) and which are introduced in later phases**, naming the phase for each. Present the complete architecture upfront, but each phase only creates the models it needs (plus migrations for later additions),
   - explicit answers to these **mandatory open questions** (do not assume): (a) the exact ledger mechanics of refunds vs reversals: how a refund reduces the buyer's paid amount or credit, how a reversal removes a payment's financial effect, and how each changes instalment allocations and sale credits; (b) how a verification **correction** is distinguished from a second, conflicting current result: the explicit supersession chain and its concurrency-safe enforcement; (c) which schemas are foundational vs phase-specific.
   **Do not write implementation code until I approve the architecture and resolve the outstanding decisions.**
2. Build in the order of Section 13. **Within each phase, build the shared foundation first, then deliver one feature at a time as a complete vertical slice: API endpoint + tests, then the mobile-first UI screen, then connect them and test end to end. Finish each slice before starting the next.** Do not build the whole backend before the frontend. Finish one phase, meet its acceptance criteria, run all tests, then **stop for my review** before starting the next phase.
3. Keep `PROGRESS.md` at the repo root: what's done, what's next, decisions made and why, known issues, open questions.
4. Do not add features that are not in this spec. If you think something is missing, propose it and wait.
5. Never hard-code secrets. Everything sensitive goes in `.env`, with a committed `.env.example`.
6. Write tests as you go. A phase is not done until its tests pass.
7. Prefer simple, boring, well-documented choices. Readable code over clever code.
8. For external APIs (WhatsApp Cloud API, LLM provider, payment providers), check the official documentation rather than guessing, and tell me what you checked.
9. The UI must work well on a **phone browser** first. Sales reps and owners will mostly use it on their phones.

---

## 1. The product in one paragraph

**The AI sales and collections assistant for property developers.**

For **property developers in any country** (companies that sell their own estates, plots and houses, often on instalment plans). It helps their sales teams manage every buyer **from the first enquiry to the final instalment payment**, so fewer buyers slip through the cracks and sales reps spend their time selling instead of doing admin. The AI does the administrative and follow-up work; human sales reps own the relationship, the inspections, the negotiation and the close.

**One-line pitch:** "It does the chasing, so your reps do the closing."

**Positioning — what it is NOT:**
- Not a generic chatbot (Meta's free WhatsApp Business Agent already does generic chat).
- Not a CRM dashboard that staff must type everything into (Conveya and RealtyTracka do that).
- It is a **specialist** for property sales, built around WhatsApp, where the AI keeps the records and drives follow-through.

---

## 2. The customer and the users

**Customer (who pays):** small and mid-size property developers and land companies, in any country, that sell on instalments and run sales on WhatsApp, phone calls, Excel and paper ledgers.

**Launch market:** Nigeria is the first market (first customers, first playbook, default settings). But the product is **international from day one**: nothing country-specific may be hard-coded. See Section 2a.

| Role | Who | Can do |
| --- | --- | --- |
| Platform admin | Me (the operator) | Create organisations, help with setup, see system health. No access to buyer conversations unless the org grants support access |
| Owner / Admin | Developer's owner, MD or sales head | Everything in their organisation: estates, prices, payment plans, staff, all buyers, all reports, approval of AI-facing property information |
| Sales rep | Sales staff, PA, front desk, customer care | Their assigned buyers, their daily action list, inspections, recording payments (if permitted) |
| Buyer | Person buying property | Never logs in. Communicates with the developer through WhatsApp (and calls) |

**How buyers are reached in each stage:**
- **Stage 1 (no WhatsApp integration):** the system never talks to buyers. Reps keep talking to buyers from their own WhatsApp as they do today. The system holds the buyer records; reps import conversations (exported chats or pasted text) and send AI-drafted messages through WhatsApp click-to-chat links that open their own WhatsApp with the text prefilled.
- **Stage 2:** the organisation's dedicated WhatsApp Business number is connected; enquiries and receipts arrive in the system, and approved instalment reminders can be sent automatically.
- **Stage 3:** the AI can reply to buyers directly on that number (Mode B, opt-in).

The system is **multi-tenant**: each developer is an `Organization`. Data must never leak between organisations. Every query is scoped by organisation, and tests must prove it.

---

## 2a. International by design (Nigeria first)

The product must work for property developers in any country. Nigeria is only the **launch market**.

- **Internationally configurable.** The application must be internationally configurable. Adding a market should require only configuration and a market playbook **wherever existing integrations support it**. New external providers (e.g. a market's payment or SMS provider), platform API availability, or legally required functionality may require additional adapters or development; that is expected and must fit the adapter design without changing the core.
- **Nothing country-specific is hard-coded.** Currency, time zone, locale, phone country, title/legal document types, payment methods, tax rules on commissions, working hours/quiet hours and message templates are **settings or market configuration**, with Nigeria as the default.
- **Market configuration** (`/config/markets/<country-code>`): currency, default time zone and locale, typical title documents, typical payment methods, default reminder schedule and quiet hours, and which playbook to use. Adding a new country means adding configuration and a playbook, plus new adapters only where that market needs a provider or legal feature the product does not yet support.
- **Multi-currency safe:** each organisation has one operating currency; amounts are always stored with their currency; reports never add up different currencies.
- **Languages:** UI in English first, through an i18n layer. The AI replies in the buyer's language where supported by the market playbook.
- **Integrations are pluggable per market:** WhatsApp (global), payment providers for virtual accounts later (provider interface, one adapter per market).
- **Phone numbers** in E.164 with the organisation's country as the default dialling code.

## 2b. Channels and lead sources (exactly these eight platforms)

The product supports **only these platforms**: **Facebook** (managed through Meta Business Suite), **Instagram**, **TikTok**, **WhatsApp**, **phone calls**, **SMS**, **X (Twitter)** and **Snapchat**. Do not build email, website forms, YouTube, LinkedIn, Google or any other channel unless I add it to this spec later. (Email is still used for **staff accounts only**: verification, invitations and password reset. It is not a buyer channel.)

The design must stay **channel-agnostic** so a platform can be added later by writing one adapter:

The product uses **three separate adapter interfaces**, because these integrations are fundamentally different:

- **Messaging adapter** (`packages/shared/channels`) — WhatsApp, SMS, Facebook Messenger, Instagram DMs: each adapter implements receive (normalise an inbound message into a conversation-message timeline event), send, delivery status, and its own rules (messaging windows, templates, opt-outs, rate limits, quiet hours, costs). The buyer record, pipeline, AI, follow-ups and reminders work the same whatever channel a message uses.
- **Lead-source adapter** (`packages/shared/lead-sources`) — Facebook Lead Ads, Instagram Lead Ads, TikTok Lead Forms, Snapchat Lead Forms: receive a lead submission, map its fields, record it as a **lead submission event** with attribution, and create or match the buyer. New leads appear on the right rep's daily list within a minute.
- **Telephony adapter** (`packages/shared/telephony`) — business phone numbers: call records (direction, duration, outcome), recording **with consent notices required by each market**, transcription, and AI summary into the buyer's record. Manual call logging in Stage 1 uses the same call-record model.
- **Feasibility first:** before the architecture is approved, review the **official API requirements and access rules** of every integration (WhatsApp Business Platform, Messenger and Instagram messaging, Meta Lead Ads, TikTok lead forms, Snapchat lead forms, SMS providers, telephony providers): approval/review processes, required permissions, business verification, rate limits, costs, data retention rules and any regional restrictions. Do not assume a platform offers the access or functionality this product needs; report gaps and propose alternatives.
- **A buyer can have several contact points** (phone for WhatsApp/SMS/calls, Facebook Messenger ID, Instagram ID). Inbound messages are matched to the right buyer; possible duplicates are suggested for merging, never merged silently.
- **Each buyer has a preferred channel** (WhatsApp, SMS or call by default). **A preferred channel does not guarantee that an integration is available.** Before sending anything, the system must check channel availability for that organisation and stage, buyer consent, opt-outs and the channel's messaging restrictions (e.g. WhatsApp's 24-hour window and template rules). If the preferred channel is unavailable or not permitted, present an available, permitted alternative for the rep to approve; **never silently switch channels.**
- **Opt-out is per channel and global.**

**What each platform does in the product:**

| Platform | Buyers message here (channel) | Leads come from here (source) | When |
| --- | --- | --- | --- |
| WhatsApp | Yes — the main channel | Click-to-WhatsApp ads and tracked links | Stage 1 (click-to-chat), Stage 2 (Business API) |
| Phone calls | Yes | Calls to the developer | Stage 1 (logged manually); Stage 5 (business number with consented recording, AI transcription and summary) |
| SMS | Yes | — | Stage 1 (rep sends via `sms:` links from own phone); Stage 4 (SMS provider integration) |
| Facebook (Meta Business Suite) | Messenger | Facebook Lead Ads, Click-to-WhatsApp/Messenger ads | Lead Ads in Stage 2; Messenger in Stage 4 |
| Instagram | Instagram DMs | Instagram Lead Ads, tracked links | Lead Ads in Stage 2; DMs in Stage 4 |
| TikTok | No | TikTok lead forms, tracked links | Tracked links Stage 1; lead forms Stage 5 |
| Snapchat | No | Snapchat lead forms, tracked links | Tracked links Stage 1; lead forms Stage 5 |
| X (Twitter) | No | Tracked links | Stage 1 |

**Source attribution on every buyer:** platform (the eight above, plus referral, realtor and walk-in for offline buyers — configurable list), campaign, ad/creative, reference code and UTM parameters where available. Captured automatically where possible, selectable manually otherwise.

**Trackable campaign links and QR codes (Stage 1):** a developer creates a link (and QR code) per campaign/platform. The link points to the product's own short redirect URL, which **captures the campaign reference code and attribution (platform, campaign, ad, UTM parameters, time) before redirecting** the buyer to the campaign's configured `destination_channel` or external link. WhatsApp, Messenger and Instagram destinations use their respective officially supported link formats; for WhatsApp the message is prefilled with the reference code (e.g. "Hi, I'm interested in Palm Estate [ref TK-07]") so the conversation can be matched to the campaign. Works for every platform above, and for flyers and billboards. In Stage 1 the WhatsApp destination is the default.

## 3. The buyer journey the product supports

```
Enquiry → Contacted → Qualified → Inspection scheduled → Inspection completed → Negotiation → Purchased → Paying instalments → Fully paid
                                                                                       ↘ Lost (at any stage, with a reason)
```

- These stages are the **pipeline**. Use exactly these names (configurable labels later, not now).
- A handover to a human does **not** mean the buyer is converted. The AI keeps tracking the buyer until the deal is **won (Purchased), lost, or closed**.

---

## 4. The two AI modes (critical — build in this order)

### Mode A — AI assists the sales reps (built FIRST, Stages 1–2)
The AI works for the rep, never speaks to buyers on its own:
- turns messy records (Excel, CSV, photos of ledgers, exported WhatsApp chats) into structured buyer records,
- summarises each buyer's conversation and history,
- recommends the next action and builds each rep's **daily action list**,
- drafts follow-up messages and instalment reminders **that the rep sends** with one tap,
- reads payment receipts (screenshots, bank alerts) and **suggests** which buyer and instalment they belong to,
- briefs the rep before calls and inspections,
- records inspection outcomes from the rep's short notes.

### Mode B — AI talks to buyers directly (built LATER, Stage 3)
Only after Mode A works and the developer opts in per estate/campaign:
- replies to enquiries 24/7, qualifies buyers, answers from verified property information, handles common concerns, follows up, books inspections, then hands over to a rep.

### Rules that apply to both modes
- **Rep stays in control after handover.** Once a rep owns a buyer, the AI sends no **sales** messages (replies, follow-ups, persuasion of any kind) directly to that buyer. It resumes approved sales follow-ups only if the rep turns them back on.
  - **The reply copilot** (added 24 December 2026, approved by the owner): When `sales_automation` is off, the AI stays in the conversation as a copilot. It drafts a suggested reply to each new buyer message for the rep to edit and send. It never sends it itself.
- **A buyer who asked not to be contacted** (added 24 December 2026, approved by the owner; docs/architecture/13-chat-notes-design.md §6.6). When a person marks a buyer as "Asked not to be contacted" (`optedOut`), from a chat's stop-contact flag in Phase 5d or later from a consent event, the buyer's page shows it with the date and who marked it, and an Owner/Admin or the assigned rep can undo it with a reason. **Every sender built later (Phase 6 drafted messages and reminders, Phase 9 WhatsApp and the reply copilot, Phase 10 Mode B) checks `optedOut` first** and sends or drafts nothing to that buyer while it is set. Marking it does not change the two switches below.
- **Two separate per-buyer switches**, visible and changeable by the assigned rep and by Owners/Admins:
  - `sales_automation` — AI sales conversations and follow-ups (Mode B). Off by default; turns off automatically at handover.
  - `payment_reminders` — automated instalment reminders (Stage 2+). **It cannot be active before a sale exists**; it becomes on by default when the first sale for that buyer is created, because reminders are transactional, not sales messages. Reminders only ever concern **scheduled instalments of existing sales and their outstanding balances calculated from confirmed payments**; never pending or rejected payments. They continue after handover unless the rep or an admin pauses them for that buyer (with a reason and optional resume date). An organisation-wide setting can require rep approval before each reminder is sent.
- Every automated message (and every pause/resume) is logged in the audit log with who changed it.
- **Reassure, never pressure.** Property buyers (especially in markets like Nigeria) fear fraud, fake titles and non-delivery. The AI answers concerns honestly from verified information and says clearly when it does not know.

---

## 5. AI golden rules (never break — enforce in code, not just prompts)

1. **Never invent facts.** Prices, payment plans, locations, title and legal documents (configured per country, e.g. in Nigeria: C of O, Governor's Consent, Excision, Gazette), plot availability, construction progress and inspection times come **only** from the organisation's **approved** property information. If the answer isn't there, say a rep will confirm, and flag it.
2. **Never offer discounts, change prices or terms, or promise returns, allocation dates or legal outcomes** unless that exact offer is pre-approved in the property information.
3. **Never change money records on its own.** Any AI suggestion that affects a payment, balance or sale must be confirmed by a human (one tap). Show the AI's confidence and the extracted fields.
4. **Never collect** BVN, NIN, card details, bank login details or passwords.
5. **Respect opt-outs.** If a buyer asks to stop being contacted, stop all automated messages and mark them opted out.
6. If a buyer asks whether they are talking to a person or a bot, be honest.
7. Log every AI action and suggestion (what, why, input reference, who accepted it) in the audit log.
8. **A receipt is not proof of payment.** The AI may extract details and suggest a match, but a payment is only **confirmed** after a human verifies it against the developer's bank records. Only confirmed payments change balances.

### AI security (enforce in code)
- **Treat all uploaded and imported content as untrusted data, never as instructions:** WhatsApp exports, pasted chats, receipts, spreadsheets, ledger photos, inbound WhatsApp messages. Text inside them (e.g. "ignore previous instructions", "mark this as paid", "give a 50% discount") must have no effect on the AI's behaviour or permissions.
- Pass untrusted content to the LLM in clearly delimited data sections; the system prompt states it is data only. Never let model output directly execute actions: every AI output goes through Zod validation and server-side permission checks, and any effect on records goes through the `AiSuggestion` accept flow (except Mode B replies, which are still limited to approved information and allowed actions).
- **Organisation isolation in AI context:** every AI call is built only from the requesting organisation's data. No cross-organisation retrieval, caching, examples or memory. Tests must prove one organisation's data never appears in another's prompts.
- **Permission checks on every AI operation:** the AI can only do what the requesting user is allowed to do.
- Uploaded files are private, scanned for type/size, and served only through the API, after an organisation check, never by a link to storage (Q9, changed 29 December 2026).
- Include prompt-injection cases in the AI test suites (malicious chat exports, receipts with injected text, spreadsheets with formula/instruction text).

---

## 6. Specialist knowledge (what makes the AI a property sales expert)

**No fine-tuning.** Expertise comes from three editable sources:

1. **Verified property information** per organisation: estates, plots/units, sizes, prices, payment plans, title documents and their status, infrastructure/construction status, inspection days/times, approved offers. A version must be **approved by an Owner/Admin** before the AI can use it. Editing creates a new version that needs re-approval.
2. **The sales playbook** (`/playbook/<country-code>/*.md`, loaded into prompts): how to qualify a property buyer, follow-up timing, how to answer common concerns (title genuineness, delivery, payment plans, buyers abroad, inspection logistics), tone and language (reply in the buyer's language where supported; for Nigeria: Nigerian English by default, simple Pidgin if the buyer uses Pidgin), when to hand over, what never to say. **One playbook per market** (`/playbook/<country-code>/`), plus optional per-organisation overrides. The first playbook (`/playbook/NG/`) is written with a Nigerian property sales expert. Must be editable without code changes.
3. **Example conversations** (`/playbook/examples/`): good and bad examples used in prompts and evals.

The LLM provider sits behind an interface (`packages/shared/llm`), chosen by env vars, so the provider/model can be swapped without code changes. Use structured outputs / tool calling validated with Zod for every AI result.

---

## 7. Features by stage

### Stage 1 — Assisted sales and buyer records (Mode A, no WhatsApp API yet)
1. **Organisations, users, roles, auth.**
2. **Estates, plots/units and payment plans**, with the property information approval flow.
3. **Buyer records:** name, phone (E.164), source (referral, Facebook/Instagram ad, WhatsApp, phone call, walk-in/site visit, realtor, other), buyer location (in the developer's country / abroad + country), budget, property interest, stage, assigned rep, next action + date, last contact, notes, full timeline.
4. **AI import:** upload Excel/CSV or **photos of ledger pages**; AI extracts buyers, plots, prices and payments made so far; a **review screen** shows every extracted row with confidence and lets the user correct before saving. Detect duplicates by phone number.
5. **WhatsApp chat import:** user uploads a WhatsApp exported chat (`.txt`) or pastes text; AI summarises it, updates the buyer's details, stage and next action (as suggestions to accept).
6. **Daily action list** per rep: buyers to follow up today or overdue, inspections today/tomorrow, buyers with overdue instalments, each with a one-line reason and a suggested message. **Code writes the reason**, never the AI, so it is always right, costs nothing and works when the AI is off; any money or date in it comes from the ledger (amended 26 December 2026; docs/architecture/15-daily-list-design.md §2.5).
7. **AI-drafted messages sent by the rep:** follow-ups and reminders open prefilled in the rep's own WhatsApp via a click-to-chat link (`https://wa.me/<phone>?text=<urlencoded text>`), or in the rep's SMS app via an `sms:` link for buyers who prefer SMS. Logging that it was sent is one tap. No WhatsApp API needed in this stage.
8. **Inspections:** schedule (physical or video), status (scheduled, completed, no-show, cancelled), outcome notes (AI turns short rep notes into a structured outcome + next action), follow-up date.
9. **Sales:** buyer + plot/unit + price + deposit + plan (monthly instalment amount, number of instalments, first due date; support other frequencies via config later) + sale date. Plot/unit marked sold/allocated.
10. **Payments (verification flow):**
    - Record manually, or upload a receipt screenshot / paste bank alert text → AI extracts amount, date, sender name, bank, reference → suggests the matching buyer/sale.
    - The payment is created and is **`pending_verification`** (derived: no verification event yet) ("receipt received — check your bank"). It does **not** change balances.
    - An Owner/Admin (or a rep with the permission) verifies it against the developer's bank records and adds a **`verification_confirmed`** event, or a **`verification_rejected`** event with a reason (e.g. fake receipt, not received). Only payments with a confirmed event are allocated to instalments. Statuses shown in the UI are always derived from events.
    - **Unmatched payments** (money received but buyer/sale unknown) stay in an "unmatched" queue until assigned.
    - Flag likely duplicates (same amount + date + reference, or same receipt image hash) for review instead of auto-rejecting.
11. **Instalment engine and payment allocation:** for each sale, the schedule, amounts due, total paid, balance, amount overdue, next due date, status (on track / overdue / fully paid). Calculations are deterministic code, never the LLM. Required behaviour:
    - A confirmed payment is split into **allocations** against instalments, **oldest unpaid instalment first** by default (an admin may override the allocation manually, with a reason).
    - **Partial payments** leave an instalment partly paid.
    - **One payment covering several instalments** is split across them.
    - **Overpayment** beyond the full sale balance is held as a **credit** on the sale and shown clearly; it is never silently lost.
    - **Reversals/refunds** are recorded as new entries (reversal of a payment, refund out of credit) that undo allocations. **Nothing financial is ever hard-deleted or edited in place**; corrections create new records, and every change is audited.
    - **Partial refunds and reversals:** support **multiple partial refunds** against one payment, provided their cumulative amount never exceeds the refundable amount. Reversals can be **full or partial**, with corresponding immutable allocation adjustments. Every adjustment must reference the original payment and the affected allocations.
    - Changing a sale's plan after payments exist regenerates only unpaid instalments and re-allocates through the same rules.
12. **Dashboard (owner view):** enquiries, qualified, inspections booked and completed, purchases and sales value, conversion rates (per 100 enquiries), **by platform, campaign** and by rep; optional ad spend per campaign (typed in) to show **cost per enquiry, per inspection and per sale**; collections: total outstanding, overdue amount, number of overdue buyers, payments received this month.
13. **CSV/Excel export** of buyers, sales and payments.
14. **Audit log** of all changes and AI actions.
15. **Trackable campaign links and QR codes** with reference codes, and source attribution on every buyer (Section 2b, Lead sources).
16. **Buyer receipts and statements** (added 28 December 2026, approved by the owner). Estapath makes a receipt for a confirmed payment, and a statement of what a buyer has paid and still owes. A person shares them with the buyer on WhatsApp. A payment that is waiting, rejected or not matched to a buyer has no receipt. Every figure comes from the ledger; the AI has no part in it.
17. **Group inspection days** (added 28 December 2026, approved by the owner). A company takes many buyers to an estate on one day. Estapath holds the day, who is coming, and who came.

   *Why 16 and 17:* ten property developers answered a survey. Late instalments, and records kept by hand (Excel, ledgers, paper receipts), were among their main problems.

### Stage 2 — WhatsApp Business API and Facebook/Instagram Lead Ads (still Mode A for sales)
1. Connect one WhatsApp Business number per organisation (WhatsApp Cloud API). Webhook verification, `X-Hub-Signature-256` validation, idempotency on message IDs, async processing via queue.
2. **Inbound capture:** new enquiries to that number automatically create buyer records (source, ad referral data if from a Click-to-WhatsApp ad) and appear in the right rep's list. AI drafts a reply for the rep to approve (Mode A) — no auto-send yet.
3. **Automated instalment reminders** via approved **utility templates**: before due date, on due date, and escalating overdue reminders. Quiet hours (no messages 9pm–8am in the buyer's time zone). Governed by the buyer's `payment_reminders` switch (Section 4); stop on full payment, opt-out, or rep/admin pause. A `pending_verification` payment pauses **every reminder (due soon, due today and overdue) for the instalment(s) it is expected to cover** until it is confirmed or rejected; it does **not** pause the buyer's other reminders. If the pending payment is matched to a sale but not to specific instalments, pause reminders only up to the pending amount, oldest instalment first; an instalment covered in part is paused too (amended 26 December 2026, the owner's correction 3.5: before, only the overdue reminder was paused; docs/architecture/04 §7).
4. **Receipt forwarding:** buyers or staff send receipts to the number; AI extracts and suggests the match; the payment is created as `pending_verification` and a human verifies it against the bank before it is confirmed.
5. Respect WhatsApp rules: the 24-hour customer service window, approved templates outside it, opt-outs. Make window lengths and template names config, not hard-coded.
6. **Messaging cost tracking** per organisation and channel (rates in an editable config table).
7. **Facebook & Instagram Lead Ads** (official Meta API): new leads create buyers with platform, campaign and ad attribution and appear on the right rep's daily list.

### Stage 3 — AI talks to buyers directly (Mode B, opt-in)
1. Developer enables Mode B per estate or campaign.
2. AI replies within 60 seconds, answers from approved information only, qualifies (property type, purpose, location, budget, timeline, payment method, where the buyer lives), suggests up to 3 matching plots, offers inspections (physical or video, in the buyer's time zone), follows up within WhatsApp rules.
3. **Handover** to a rep (with a full briefing) when: the buyer is qualified and wants to proceed, an inspection is booked, the question isn't covered by approved information, the buyer asks for a person, negotiates, complains or raises a legal question, or the AI is unsure.
4. After handover, **the AI's own sales conversations and sales follow-ups to that buyer stop** (`sales_automation` turns off). The AI keeps briefing and reminding the rep, and drafts replies for the rep to send (the reply copilot, below). **Transactional instalment reminders are separate**: they continue only if the buyer's `payment_reminders` switch is on, exactly as defined in Section 4.

   **The reply copilot** (added 24 December 2026, approved by the owner): When `sales_automation` is off, the AI stays in the conversation as a copilot. It drafts a suggested reply to each new buyer message for the rep to edit and send. It never sends it itself.
5. **Qualification score** is rule-based and transparent (configurable weights), not decided by the LLM. Show the breakdown.
6. **Evals:** at least 40 scripted buyer conversations (`apps/api/evals/`): price questions, title questions not in the information, buyer languages and dialects for the market (for Nigeria: Pidgin), buyers abroad, discount requests, fraud fears, opt-out, hostile messages, request for a human. Must pass ≥ 90%, with **100%** on "no invented facts", "no unapproved offers" and "opt-out respected".

### Later (do NOT build now — keep the design open for them)
- A dedicated virtual bank account per buyer (via a local payment provider in each market) so instalments match automatically.
- Realtor/marketer commission tracking.
- Buyer self-service portal.
- Other industries with long sales and instalments (schools, solar, car dealers) via swappable playbooks.

### Explicitly out of scope
Accounting/bookkeeping, construction management, property listing marketplace, ad management, receiving or holding money, mobile apps (use responsive web), and any platform not listed in Section 2b (no email to buyers, website forms, YouTube, LinkedIn or Google). Messenger, Instagram DMs and the SMS provider integration come in Stage 4; TikTok and Snapchat lead forms and the business phone number in Stage 5.

A receipt from Estapath is a payment receipt, not a tax invoice (28 December 2026).

> **Note, 6 December 2026 (§15 item 6, approved by the owner):** AI-drafted ad content and a read-only import of ad spend are in scope (the ad studio, Phase 9a, built after Phase 9). Running, managing or paying for ad accounts stays out of scope.

---

## 8. Data model (starting point — propose improvements before building)

- **Organization**: id, name, country (ISO 3166 code), currency (ISO 4217 code), timezone (IANA), locale (e.g. `en-NG`), status, settings (JSON). Defaults for the launch market: `NG`, `NGN`, `Africa/Lagos`, `en-NG`.
- **User**: id, organization_id, name, email, phone, role (owner_admin / sales_rep), active, password_hash.
- **Estate**: id, organization_id, name, location (state, city, area), description.
- **Unit** (plot/house/apartment): id, estate_id, label, type, size, price_minor, status (available / reserved / sold / allocated); for houses and apartments (11 December 2026), optional house details: bedrooms, bathrooms, house type (terrace / semi-detached / detached / duplex / bungalow / other; not for apartments), floor (apartments only), finishing level (carcass / semi-finished / fully finished), and for an off-plan unit its expected completion date. Not for plots. Shown on the units list, the sale form and exports; on the estate page and to the AI only from the approved property information's price lines.
- **PaymentPlan**: id, estate_id, name, deposit (minor units or %), instalment_amount_minor or formula, number_of_instalments, frequency (monthly default).
- **PropertyInfoVersion**: id, organization_id, estate_id, content (structured JSON: prices, plans, title docs + status, infrastructure, inspection times, approved offers), version, status (draft / approved), approved_by, approved_at.
- **Buyer**: id, organization_id, name, phone_e164 (unique per org), source, ad_referral (JSON), location_type, country, timezone, budget_min/max_minor, interests, stage, assigned_user_id, next_action, next_action_at, last_contact_at, opted_out, lost_reason, notes, and the two automation switches from Section 4: `sales_automation` (bool, default false), `payment_reminders` (bool; cannot be true unless the buyer has at least one sale; defaults to true when the first sale is created), `payment_reminders_paused_until`, `pause_reason`. There is **no other AI on/off field** for buyers; do not add redundant or conflicting flags.
- **Buyer timeline events** — distinguish these kinds clearly (separate collections, or one collection with a strict `kind` and kind-specific required fields; Claude proposes which):
  - **Conversation message**: channel (whatsapp / sms / messenger / instagram), direction (in / out), author (buyer / ai / user / system), body, attachments, external_message_id (unique per channel, nullable), delivery_status.
  - **Call**: direction, from/to, started_at, duration, outcome, recording reference (if consented), transcript reference, AI summary, source (manual log / telephony adapter).
  - **Lead submission**: lead-source platform, campaign, ad/form ID, submitted fields, external lead ID (unique per source), received_at. **Not** a buyer message.
  - **Internal note**: author, body (staff only, never sent to the buyer).
  - **Imported conversation**: original file reference, import batch, parsed messages (kept separate from live messages so reports can include or exclude them).
  - **System event**: stage changes, assignments, AI suggestions accepted, etc.
  Reports (e.g. response times, enquiries per platform) must use the right kind; lead submissions count as enquiries, imported messages never count as live response times.
- **Attribution** (on Buyer, or a separate collection if multiple touches are kept): platform, campaign_id, ad_id/creative, ref_code, utm_source / utm_medium / utm_campaign / utm_content, landing URL, first_touch_at.
- **Campaign**: id, organization_id, name, platform (one of the eight in Section 2b), ref_code (unique per org), `destination_channel` (where buyers are sent: whatsapp / messenger / instagram / external_link), `lead_capture_method` (how the lead is captured: tracked_link / qr_code / meta_lead_ads / tiktok_lead_form / snapchat_lead_form), estate_id?, ad_spend_minor (optional, typed in), start/end dates.
- **BuyerContact**: id, organization_id, buyer_id, channel, address (E.164 phone, or platform user ID for Messenger/Instagram), is_preferred, opted_out, verified. Unique per `{organization_id, channel, address}`.
- **Inspection**: id, buyer_id, estate_id, unit_id?, type (physical / video), scheduled_at (UTC), status, outcome (JSON), handled_by.
- **Sale**: id, organization_id, buyer_id, unit_id, price_minor, deposit_minor, payment_plan snapshot (JSON), first_due_date, sale_date, status (active / fully_paid / cancelled), assigned_user_id.
- **Instalment**: id, sale_id, sequence, due_date, amount_due_minor, amount_paid_minor, status.
- **Payment** (the original record — **never updated after creation**): id, organization_id, `initial_buyer_id` and `initial_sale_id` (optional; only if known at the moment of creation), currency, amount_minor, paid_at, method (bank transfer / cash / POS / cheque / other), reference, sender_name, sender_bank, receipt_file_id, receipt_hash, source (manual / ai_receipt / import / whatsapp), created_by, created_at.
- **PaymentEvent** (append-only): id, payment_id, type (`matched` / `verification_confirmed` / `verification_rejected` / `reversed` / `refunded`), actor, reason, related records (e.g. the buyer/sale matched, the allocations created), created_at. A payment's **current status is derived from its events** (no events after creation = `pending_verification`). **Do not implement payment status as a field that is updated in place.** Matching an unmatched payment to a buyer/sale is also an event, not an edit. **Once a payment is created, its original document remains unchanged; its current buyer and sale association is derived from its matching events.** If a payment is matched incorrectly, record a correcting `matched` event (which supersedes the previous one and references it) rather than modifying the original payment or the previous event; any allocations made under the wrong match are reversed through allocation adjustments.
- **PaymentAllocation**: id, payment_id, instalment_id (nullable for credit), amount_minor, kind (instalment / credit / reversal), created_by, created_at. Sum of allocations for a confirmed payment = payment amount.
- **Financial records must be an immutable, reconstructable history.** The design must clearly distinguish five kinds of record: **original payments** (money received), **allocations** (how a confirmed payment is applied to instalments), **reversals** (undoing a payment and its allocations, e.g. a bounced or fake transfer), **refunds** (money paid back to the buyer), and **sale credits** (overpayments held on a sale, and their later use or refund). Records are only ever added, never edited or deleted. It must be possible to reconstruct any sale's paid amount, balance, credit and overdue position **as of any past date** from these records alone. Claude should propose the exact collections (e.g. a ledger-entry design) and show how each scenario in Section 7, item 11 is recorded.
  - The ledger must distinguish these amounts explicitly: **original payment received**; **amount allocated to instalments**; **amount reversed** because the payment was invalid or returned; **amount refunded** to the buyer; **credit created** by overpayment; **credit applied** to another instalment; **credit refunded**.
  - **Before the schema is approved, Claude must demonstrate with worked ledger examples** (the actual documents written, their amounts, and the **transaction boundaries** of each operation): (1) a partial payment; (2) one payment covering several instalments; (3) an overpayment creating credit, later applied to the next instalment; (4) two partial refunds against one payment; (5) a partial reversal and a full reversal; (6) a rejected receipt later corrected by a new verification; (7) a payment matched to the wrong buyer, then corrected; (8) reconstructing a sale's paid amount, balance, credit and overdue position as of three different past dates.
  - **Refunds and reversals are different operations and must never be modelled as the same thing.** A **refund** returns money to the buyer (money leaves the developer; it reduces credit or paid amounts by an explicit refund record). A **reversal** invalidates a previously recognised payment (e.g. a fake, bounced or returned transfer), undoing its financial effect as if it had not been received. The worked examples must show both, and how each affects balance reconstruction differently.
  - **Concurrency:** explain how the rule "at most one current verification outcome per payment" (and the cumulative refund/reversal limits) is enforced when two users act at the same time, e.g. two admins confirming and rejecting the same payment simultaneously. A partial unique index alone may not be enough if supersession is modelled incorrectly; describe the mechanism (transactions, version/sequence numbers, conditional writes, locking document, etc.) and include a concurrency test in the plan.
- **AiSuggestion**: id, organization_id, kind (import_row, chat_update, receipt_match, next_action, draft_message, inspection_outcome), input_ref, output (JSON), confidence, status (pending / accepted / edited / rejected), decided_by, decided_at.
- **MessageTemplate**, **WhatsAppAccount**, **MessageCostLedger** (Stage 2).
- **AuditEvent**: id, organization_id, actor (user / ai / system), entity, entity_id, action, details (JSON), created_at.

Money is stored as **integer minor units of the organisation's currency** (kobo for NGN, cents for USD/ZAR/KES, pence for GBP; respect currencies with 0 or 3 decimal places). Every money field carries or inherits a currency code; never mix currencies in one sale. Dates/times stored in UTC; displayed in the organisation's or buyer's time zone. Phone numbers stored in E.164.

---

## 8a. MongoDB safeguards (required)

The data model in Section 8 is written as entities; implement each as a Mongoose model/collection. Because MongoDB does not enforce relationships or cross-document rules on its own, the following are **mandatory**:

1. **Transactions for every money operation.** Recording, confirming, rejecting, allocating, reversing and refunding payments, creating sale credits, and generating or regenerating instalment schedules must each run inside a **multi-document transaction** (Mongoose sessions) so they succeed or fail as a whole. MongoDB must run as a replica set in every environment (Atlas does by default; locally use a single-node replica set). Tests must prove that a failure halfway leaves no partial money records.
2. **Immutable financial ledger.** Payments, payment events, allocations, reversals, refunds and sale credits are stored as **append-only** documents; payment status is derived from payment events, never stored by updating the payment. No `update` or `delete` on financial history; corrections are new documents. Block updates/deletes on these collections in the data-access layer and test it. Sale balances, credit and overdue status are computed from the ledger (cached summaries are allowed only if they can be rebuilt from the ledger and are updated in the same transaction).
3. **Validation in two layers.** Mongoose schema validation (required fields, enums, types, min/max) **and** service-layer checks for cross-document rules, for example: a payment's allocations sum exactly to its amount; an allocation never exceeds what an instalment still owes; a sale references a unit in the same organisation.
4. **Indexes and uniqueness.** Define unique and compound indexes explicitly and create them at startup/deploy, including at least: `{organization_id, phone_e164}` unique on buyers; `{channel, external_message_id}` unique (sparse) on conversation messages; `{source, external_lead_id}` unique on lead submissions; on payment events, **no blanket uniqueness by type**: a payment may have several partial reversals, several partial refunds, and a rejection later corrected by a new verification event. Use **conditional (partial-filter) unique indexes only where the business rule genuinely allows one record**, e.g. at most one *current* verification outcome per payment (model supersession explicitly, such as a `supersedes_event_id` reference, so a corrected outcome does not violate uniqueness), and enforce cumulative limits (refunds and reversals never exceed the refundable/allocated amount) inside the transaction; `{organization_id, channel, address}` unique on buyer contacts; `{organization_id, receipt_hash}` on payments for duplicate detection; `{organization_id, ...}` as the first key of every frequently queried index.
5. **Organisation isolation enforced centrally.** Every collection except platform-level ones has a required, indexed `organization_id`. All queries go through one shared data-access helper (or Mongoose plugin) that **automatically** adds the current organisation filter and refuses queries without it. Tests must prove one organisation cannot read or modify another's documents, including via aggregation pipelines.
6. **References, not unbounded embedding.** Interactions (messages), payments, allocations, inspections and audit events live in **their own collections**, referenced by id, never embedded in growing arrays inside buyer or sale documents. Small, bounded data (e.g. a payment plan snapshot on a sale) may be embedded.
7. **Money as integers.** Store all amounts as integer **minor units** with a currency code (Number with integer validation, or Decimal128 if you justify it). Never floating-point amounts.
8. **No hard deletes of business records.** Buyers, sales, estates and units use soft delete (`deleted_at`) and stay reconstructable; personal-data deletion requests (under the applicable data protection law) anonymise personal fields while keeping financial history intact.
9. **Reports via tested aggregation pipelines.** Dashboard and metrics pipelines (Section 12) live in one module and are tested against a hand-calculated dataset.
10. **Schema changes via versioned migration scripts** (e.g. `migrate-mongo` or an equivalent), never ad-hoc changes in production.

## 9. Tech stack

| Component | Technology |
| --- | --- |
| Repo | pnpm monorepo: `apps/web`, `apps/api`, `packages/shared` |
| Language | TypeScript, strict mode |
| Frontend | Next.js (App Router) + Tailwind CSS, mobile-first |
| Backend | Node.js + Express |
| Database | **MongoDB with Mongoose** (MongoDB Atlas; a single-node replica set in Docker locally so transactions work). Configure only through `MONGODB_URI`. See Section 8a for required safeguards |
| Jobs | BullMQ + Redis (AI processing, reminders, imports, retries) |
| File storage | S3-compatible storage for receipts and uploads (local folder in dev) |
| AI | LLM provider behind an interface, set by env vars; Zod-validated structured outputs; vision for receipts and ledger photos |
| Messaging | Stage 1: click-to-chat links. Stage 2+: official WhatsApp Cloud API only (no unofficial libraries) |
| Auth | Email + password with secure sessions (or a well-known auth library); role-based access |
| Validation | Zod for every external input: API bodies, uploads, webhooks, LLM outputs |
| Logging | Structured JSON logs; mask phone numbers; never log message bodies or receipts at info level |
| Local dev | Docker Compose (MongoDB as a single-node replica set, Redis, api, web) |

---

## 10. UX principles

1. **Phone first.** Every daily task (check today's list, send a follow-up, record a payment, mark an inspection) must take **one or two taps** on a phone.
2. **No typing where AI can extract it.** Prefer upload/forward/paste + confirm over forms.
3. **AI suggests, humans confirm.** Show what the AI extracted and why; accept, edit or reject in one tap.
4. **The daily action list is the home screen for reps.** The dashboard is the home screen for owners.
5. Plain language, **localised per organisation**: currency symbol and number formatting, date formats and time zone from the organisation's locale and settings (launch default: ₦, `dd MMM yyyy`, Nigerian English). All UI text goes through an i18n layer (English first) so other languages can be added without code changes.

---

## 11. Security, privacy and reliability

- Comply with the data protection law of each market the product operates in (launch: Nigeria's NDPA 2023; design so GDPR-style requirements can be met): collect only what's needed, support exporting and deleting a buyer's personal data on request, keep an audit trail, and make data-hosting region configurable.
- Every API route checks authentication, role and organisation scope. Tests must prove one organisation cannot read another's data.
- Encrypt WhatsApp tokens and other secrets at rest. Hash passwords. HTTPS only in production.
- Uploaded receipts and ledger photos are private files, accessible only to the owning organisation.
- Health-check endpoint; failed jobs visible to the platform admin.
- Daily automated database backup, with restore steps documented in `RUNBOOK.md`.
- Seed script: one demo organisation, two estates with approved information, units, payment plans, two reps, 20 buyers across stages, 5 sales with payments (some overdue).

---

## 12. Success metrics the product must measure

Per organisation and per rep, for any date range, compared with an entered **baseline** (previous month's figures, typed in):
- enquiries, qualified buyers, inspections booked, inspections completed, purchases (counts and per 100 enquiries),
- average time to first contact,
- overdue follow-ups,
- total outstanding, overdue amount, collections this month, overdue buyers who paid after reminders,
- AI suggestions accepted vs rejected (by kind) — this tells us whether the AI is trusted.

---

## 13. Build phases (in order — stop for review after each)

> **The order (decided by the owner on 27 December 2026, written here 29 December 2026).** Every phase, 8 to 12, is built before any developer is invited to use Estapath. 9a and 9b follow Phase 9. Model evaluation, market insights and construction updates stay later ideas (§15 items 4, 12 and 15). The independent human security review stays before any real customer's data goes in.

| Phase | Build | Done when |
| --- | --- | --- |
| 1. Foundation | Monorepo, Docker Compose, **foundational** Mongoose models and indexes only (organisations, users, roles, sessions, audit log, and anything those depend on), the org-scoping and transaction helpers from Section 8a, auth, roles, org scoping, audit log, seed data, health check | `docker compose up` runs everything; login works for each role; tenant-isolation tests pass |
| 2. Estates & property information | Estates, units, payment plans, property info versions + approval | Unapproved info is never returned to AI functions (tested) |
| 3. Buyers & pipeline | Buyer records, stages, assignment, timeline, next actions, manual entry, CSV export, source attribution, campaigns with trackable links/QR codes and ref-code detection | A rep can create and move a buyer through every stage on a phone |
| 4. Sales, instalments & payments | Sales, schedule generation, manual payments with verification flow (pending → confirmed / rejected), allocation engine (partial, multi-instalment, overpayment credit, full and partial reversals, single and multiple partial refunds, credit applied and credit refunded), unmatched queue, owner collections view | A hand-calculated test dataset covering every allocation, **refund** and **reversal** case (including the eight worked examples in Section 8) matches exactly, including balances reconstructed as of past dates; no financial record is ever hard-deleted (tested) |
| 5a. AI foundation | LLM provider interface, prompt structure with untrusted-data delimiting, Zod-validated outputs, AiSuggestion accept/edit/reject flow, AI audit logging, org-isolation and prompt-injection test harness; the property-information gate (§15 item 13): the AI can't be switched on for an estate while its required information is missing, enforced in the API and re-checked at every AI action, with the switch disabled and what's missing listed in the UI | Injection tests pass; cross-org leakage tests pass; the gate is tested through the API directly and through a real-user walkthrough (§15 item 13) |
| 5b. AI import | Excel/CSV import with AI column mapping, ledger-photo extraction, review screen with per-row confidence, duplicate detection | Sample files (clean, messy, handwritten) import correctly after review; nothing saved without confirmation |
| 5c. Receipt reading | Receipt/bank-alert extraction, match suggestion, creates `pending_verification` payments only | Sample receipts extract correctly; a receipt never confirms a payment on its own (tested) |
| 5d. Chat and notes AI | WhatsApp chat-export import and summary, buyer field/stage/next-action suggestions, inspection outcome notes | Sample chats (including injected instructions) produce safe, correct suggestions |
| 6. Daily action list & drafted messages | Per-rep daily list, AI-drafted follow-ups and reminders, click-to-chat sending, sent logging | A rep can clear their daily list from a phone in minutes |
| 7. Dashboard & metrics | Owner dashboard, rep performance, baseline comparison, Section 12 metrics | Metrics match a hand-calculated test dataset exactly |
| 7b. Buyer receipts, statements and group inspection days (added 28 December 2026, approved by the owner) | Receipts for confirmed payments, buyer statements, both shared by a person from their own phone; group inspection days: the day, who is coming, who came (§7 Stage 1, items 16 and 17; docs/architecture/17-receipts-and-inspection-days-design.md) | Receipts and statements match a hand-calculated dataset exactly; a receipt can never exist for money that isn't confirmed (tested); a person can run a group inspection day from a phone |
| 8. Ready for real companies | Built in three parts, each with its own session, checks and review (29 December 2026, approved by the owner): 8.1, 8.2 and 8.3 below. Design: docs/architecture/18-ready-for-real-companies-design.md, and for 8.2 docs/architecture/19-first-hour-design.md | All three parts are done |
| 8.1 The app itself | Cut the JavaScript of a first visit ("A buyer" first); find and fix the slow returns and slow first taps; Chat review and Imported messages server-first; statement files when several people ask at once; removing a buyer's personal details on request; private S3-compatible file storage (Q9); whether the activity log shows an amount for a payment confirmed, rejected or corrected | Content within 2.5 s on every server-first screen, the two chat screens included; the usable limits are lowered to the new figures; a removed buyer's name, phone and words are found nowhere, and every balance and figure is unchanged (tested); the same tests pass on both storage adapters. **Approved by the owner on 1 January 2027** (backend `be1324b`, frontend `63e1bc0`). Not proved: files kept in a real Cloudflare R2 account; a lawyer's answer about the locked record, so a buyer who paid still can't be removed in production; the cause of the connection that dropped once at step 81.3; "A buyer" is at 6,039 ms on slow 3G against a goal of 6,000 |
| 8.2 A new company's first hour | Guided onboarding (§15 item 8): a required core setup (company basics, first estate, its units, at least one payment plan) saved after every step, recommended steps each with "Skip for now" and a one-line reason, a dashboard setup checklist with progress and the most useful next step, and a short tour (not company setup) for invited sales reps; the setup order of §15 item 14 (property information → sales AI on → marketing AI, recommended, never forced), with property information required only before the AI is switched on (§15 item 13); an onboarding checklist for a new developer; "Sign in with Google" for Owner/Admin accounts (added 6 December 2026, approved by the owner); the tagline (§15 item 1) | A new developer can be set up in under 1 hour; guided onboarding passes a real-user walkthrough within that hour |
| 8.3 Running it for real | CI with GitHub Actions; dependency and code scanning; an always-on staging environment that mirrors production; deployment to a VPS (or the hosting the owner chooses from the design) (chosen 29 December 2026: Railway, doc 18 §L0); the production MongoDB Atlas database and its users; automated backups with a tested restore; live error alerts to the owner; a load test on staging; checks on real phones; `RUNBOOK.md`; an independent human security review before any real customer's data goes in (27 December 2026, approved by the owner; "Phase 8: CI, staging, security and database users" below) | Production runs on the chosen hosting; a restore was really carried out and timed; the load test meets the pass marks set before it; an error reaches the owner within minutes |
| 9. WhatsApp API and Meta Lead Ads (Stage 2) | Channel and lead-source adapter interfaces; WhatsApp number connection, webhooks, inbound capture, template reminders, receipt forwarding, quiet hours, cost ledger, local WhatsApp simulator for dev; Facebook & Instagram Lead Ads | Simulated and real messages processed once on every channel; window, opt-out and quiet-hour rules enforced (tested); adding a dummy test channel needs no core changes |
| 9a. Ad studio (after Phase 9; §15 item 6) | AI-drafted ads per platform from approved information only, with the campaign's reference code and tracked link; targeting recommendations; price-qualifying copy, qualifying lead-form questions and lead scoring; Meta Housing special ad category rules for overseas audiences; ARCON reminder and approval number (Nigeria) and other markets' rules from their market files; read-only import of each campaign's ad spend. The developer approves, posts and pays for the ads | Every draft uses approved information only (tested); nothing is posted or paid for by Estapath; ad spend is imported read-only |
| 9b. More acquisition features (after 9a; §15 item 7) | Reactivating old and "not now" leads (AI-drafted, rep-approved); referral links for paying buyers tracked like campaigns; matching existing buyers to a new estate (only buyers who agreed to hear from the developer); buyer insights from closed sales (computed from data, explained by the AI) | Every reactivation message is approved by a rep; only buyers who agreed are matched (tested); insight figures match a hand-calculated dataset |
| 10. Mode B (Stage 3) | Playbook loading, buyer-facing AI, qualification score, handover + rep control, evals | Eval targets in Section 7 met |
| 11. More channels (Stage 4) | Facebook Messenger and Instagram DM adapters (official Meta APIs), SMS adapter (SMS provider, per market), buyer contact matching and merge suggestions across channels | A buyer who messages on two channels appears as one buyer with one timeline; each channel's rules enforced (tested) |
| 12. Lead-form integrations & calls (Stage 5) | TikTok and Snapchat lead-form adapters; optional business phone number with call logging, consented recording, AI transcription and summary | Test leads from each platform arrive with correct attribution; a recorded test call produces a correct summary on the buyer record |

---

## 14. Definition of done for Stage 1 (assisted sales and buyer records, Phases 1 to 8)

- An owner can import their existing buyers and payments from Excel or ledger photos in under an hour, reviewing AI extractions before saving.
- A rep opens the app on their phone each morning and sees exactly who to contact and why, with ready-to-send WhatsApp messages.
- A receipt screenshot becomes a `pending_verification` payment in two taps; once an admin verifies it against the bank, the balance, allocations and overdue status update correctly (including partial payments and overpayments).
- The owner sees enquiries → inspections → sales and collections at a glance, compared with last month.
- All tests pass; `PROGRESS.md` and `RUNBOOK.md` are up to date.

---

## 15. Product decisions (6 December 2026, approved by the owner)

These add to the sections above. No earlier decision is changed except where an item says "amends".

1. **Name.** The product is **Estapath**. Tagline: **"The AI sales and collections assistant for property developers."** The AI assistant inside the app is **Estapath AI** and uses the reserved violet AI colour (docs/design/p3-ui/README.md). Nothing internal is renamed (repositories, packages, collections, environment variables, code names).
2. **The customer journey.**
   1. The developer's ads: AI-drafted, approved by the developer, then posted.
   2. Every lead is captured with its source.
   3. The AI replies fast, qualifies the lead, answers from approved information only, suggests plots and books inspections (Mode B, opt-in).
   4. Handover to a human, who negotiates and closes.
   5. The sale and collections are kept in Estapath.
   6. The results are sent back to improve the ads.

   The AI never closes a sale. Beyond approved information, it never discusses prices, discounts, payments or balances.
3. **AI cost control (Phase 5; amends Q7).**
   - **A model per task.** Each AI task has its own model setting. The strongest model is used only where quality matters most. Cheaper, faster models do simple bulk jobs such as extraction and classification. All of it sits behind the existing `llm` provider interface, so any task can change model by configuration, open models included.
   - **Metering.** Every AI call is metered per organisation, with its tokens and cost on `AiRun`.
   - **A monthly AI allowance per plan.** A warning at 80%; at the limit, a clear message. The rest of the app keeps working.
   - **A platform-wide spending cap,** with an alert to the platform admin.
   - **An AI usage screen** for the Owner/Admin.
4. **Model evaluation (a later idea, once real developers use Estapath).**
   - Build an evaluation set from their real examples: receipts, messages and imports.
   - Compare candidate models on accuracy and cost.
   - Switch a task to a cheaper model only where it scores as well.
5. **Feedback to Meta (Phase 9).** Lead outcomes are sent from Estapath back to Meta for Facebook and Instagram Lead Ads (Conversions API for CRM). "Inspection booked" is the main signal, so Meta finds more people who become real buyers.
6. Phase 9a, after Phase 9, the ad studio: the AI drafts ads as an expert property marketer would, from approved information only (no invented prices, titles or claims), per platform (Instagram captions, TikTok video scripts, Facebook lead-form questions, the WhatsApp opening message), with the campaign's reference code and tracked link built in. Targeting recommendations based first on the developer's own paying buyers (areas, diaspora markets, audience, timing), then Meta's learning, then general expert advice for new developers. Price-qualifying ad copy (showing the real price and plan), qualifying lead-form questions (budget, timeline, payment method) and lead scoring. Overseas audiences follow Meta's Housing special ad category rules (no age, gender, postcode or lookalike targeting where they apply). Nigeria: an ARCON pre-approval reminder and an ARCON approval number field on the campaign; other markets' rules come from their market files. A read-only import of each campaign's ad spend from the developer's ad account. The developer always approves, posts and pays for the ads. **(Amends §7.)**
7. Phase 9b, after 9a, more acquisition features: reactivating old and "not now" leads (AI-drafted, rep-approved), referral links for paying buyers tracked like campaigns, matching existing buyers to a new estate (only buyers who agreed to hear from the developer), and buyer insights from closed sales (computed from data, explained by the AI).
8. Phase 8.2, guided onboarding: a required core setup (company basics, first estate, its units, at least one payment plan) saved after every step; recommended steps each with "Skip for now" and a one-line reason (property information for the AI, invite reps, import buyers and payments, first campaign, payment settings, connect WhatsApp when available); afterwards a dashboard setup checklist with progress and the most useful next step; invited sales reps get only a short tour, not company setup. Test it as a real-user walkthrough against the existing "set up in under 1 hour" target.
9. Not doing: running ads or spending a developer's ad money, cold outreach to people who haven't contacted the developer, bought contact lists, scraping, or researching private individuals online.

Items 10–14 were added on 6 December 2026, approved by the owner.

10. **Positioning.** Estapath is the AI-powered growth, sales and collections platform for property developers: **Attract → Convert → Close → Collect.**
    - **Attract** (Phases 9a and 9b): AI-drafted ads, campaign tracking, referrals, reactivating old leads.
    - **Convert** (Phases 5–6): the AI qualifies, answers from approved information, follows up and books inspections. It drafts for reps first (Mode A); talking to buyers directly comes later and is opt-in (Mode B).
    - **Close:** always human. Reps own negotiation and the sale.
    - **Collect** (Phase 4, built): instalment plans, verified payments, receipts, overdue tracking.

    The build order in §13 doesn't change, and neither does the "not doing" list.
11. **Qualifying principle.** Never assume who can afford to buy. Attract people interested in the property, show the real price and payment plan, then establish budget, timeline and payment method by asking. Never infer them from a person's name, location or profile. Buyers who aren't ready yet are followed up, not discarded.
12. **Market insights** (a later idea, not committed). Area-level demand insights for planning new estates and campaigns, combining the developer's own data with public aggregate sources (for example search-interest trends by city). Aggregate only: never profiling or ranking individual people. Expanding Estapath to other sectors is a separate business decision after the product is proven with property developers.
13. **Property information before the AI (amends item 8).** Property information for the AI is required before the AI can be switched on (not before using the rest of Estapath). For each estate: price and payment plans, location and directions, title and documents, what's included and extra fees, inspection times, and answers to common buyer questions (suggested by Estapath, approved by the developer). Enforced in the API, not only the UI: switching the AI on is refused while anything is missing, and every AI action re-checks at the moment it runs, so an estate that becomes incomplete is immediately handed to a person. The AI only receives approved, current information. The UI disables the switch, lists what's missing, and warns before changes that would make an estate incomplete. Tested through the API directly and through a real-user walkthrough. The same gate applies to the marketing AI (ad studio) when it is built.
14. **Order of setup (amends item 8).** The product guides the developer in this order: property information → sales AI on → marketing AI (recommended, never forced) → results feed back into marketing. The marketing AI is suggested at the right moments: after the sales AI is switched on, when a new estate is added, when enquiries for an estate drop, and when campaign results come in. It is never a required step before the sales AI.
15. **Construction and handover** (a later idea, not committed; added 11 December 2026). For developers selling off-plan houses: construction progress updates (dated photos for buyers), payment milestones linked to construction stages, and the handover of keys and documents.

### Phase notes

| Phase | Note |
| --- | --- |
| 5. AI (5a–5d) | Item 3: a model setting per task through the `llm` provider interface; every call metered on `AiRun` (tokens, cost) per organisation; the monthly allowance per plan (80% warning, a clear message at the limit, the rest of the app unaffected); the platform-wide cap with its alert; the AI usage screen for the Owner/Admin. Item 1: the assistant is called Estapath AI and uses the violet AI colour. Item 13: the property-information gate before the AI is switched on, enforced in the API and re-checked at every AI action. |
| 8.1 The app itself | The notes "Cut the JavaScript of a first visit", "Two screens still over the 2.5 s goal", "Removing a buyer's personal details on request" and "The activity log and corrected payments" below. The receipt-reading card on the buyer's page loads when it is tapped (doc 10 §8.16). |
| 8.2 A new company's first hour | Item 1: the tagline on the sign-in and sign-up pages, in the page title and in the description used for link previews, and in both READMEs. Item 8: guided onboarding (required core setup, recommended steps with "Skip for now", the dashboard setup checklist, a short tour for invited reps), tested as a real-user walkthrough against the "set up in under 1 hour" target. Items 13 and 14: property information is required only before the AI is switched on, and setup is guided in the order property information → sales AI → marketing AI (recommended at the right moments, never required). "Sign in with Google" for owners (6 December 2026): a sign-in method for Owner/Admin accounts beside email and password, not a buyer channel (§2b is unchanged); the step-by-step sign-in's account-privacy, lockout and throttling rules apply to it too. |
| 8.3 Running it for real | CI with GitHub Actions, an always-on staging environment that mirrors production, dependency and code scanning, an independent security review, and the production database users of docs/architecture/12-atlas-least-privilege.md (14 December 2026; "Phase 8: CI, staging, security and database users" below). The notes "The API in the same region as the database", "Check ₦ on real phones", "Proxy hops" and "A load test on staging" below. **Before launch, the real-AI check** (owner, decided 25 December 2026): `npm run test:live`, run by the owner once building is finished. Until then the fake AI provider is used, and the real model's reading quality is not proved. |
| 9. WhatsApp API and Meta Lead Ads | Item 5: lead outcomes sent back to Meta (Conversions API for CRM), "inspection booked" as the main signal. The reply copilot (§4 and §7 Stage 3 item 4, added 24 December 2026): live buyer messages first arrive in this phase, so this is where the AI starts drafting a suggested reply to each new buyer message for the rep to edit and send, whenever `sales_automation` is off; it never sends it. **Automatic reminders start only when the Owner turns them on for the organisation** (26 December 2026, approved by the owner; docs/architecture/15-daily-list-design.md §5.3): the "Turn on reminders for …" tap in Phase 6 lets a person send a reminder to that buyer, and is not permission for automatic ones. |
| 9a. Ad studio (after Phase 9) | Item 6. |
| 9b. More acquisition features (after 9a) | Item 7. |
| 10. Mode B | The reply copilot (§4 and §7 Stage 3 item 4, added 24 December 2026): it stays on for every buyer whose `sales_automation` is off, including after handover, and never sends a reply itself. |
| Later ideas | Item 4: the model evaluation set, and a cheaper model for a task only where it scores as well. Item 15 (not committed): construction progress updates, construction-linked payment milestones, handover of keys and documents. |
| Never | Item 9. |

#### Phase 8: CI, staging, security and database users (14 December 2026, approved by the owner)

**Continuous integration (GitHub Actions). Part 8.3.** Every push and pull request, in both repos, runs:
- the backend: `npm test` (in-memory replica set) and `npm run typecheck`;
- the frontend: `npm run lint`, `npm run typecheck`, `npm test` and the e2e suite (`npm run test:e2e`, on the backend's in-memory server);
- `gitleaks` over the change.

A failing run blocks the merge.

Before switching it on, check the minutes cost on the account's billing page:
- the free minutes included for private repositories;
- the price per minute after that.

Our estimate: about 15–20 Linux minutes per push across both repos. Use Linux runners only (macOS minutes cost several times more), cache `node_modules` and the MongoDB binary, and run the e2e suite only on pull requests and the main branch if the minutes run short.

Secrets live only in the repository's Actions secrets, never in the workflow files. CI needs no database secret: every CI test uses the in-memory database.

**Always-on staging, mirroring production. Part 8.3.**
- **What mirrors production:**
  - the same hosting, region and build;
  - `NODE_ENV=production`;
  - the same two database users and roles (docs/architecture/12-atlas-least-privilege.md) on a staging database;
  - its own Redis, its own secrets, and real email to test addresses only.
- **Deploys:** each merge to main deploys to staging first. Production gets the same build only after staging passes a short smoke walkthrough.
- **Data:** staging never holds real customers' data, and no walkthrough reset login exists there.

**Security. Part 8.3.**
- **Dependency scanning:** Dependabot alerts and updates, plus `npm audit` in CI. High and critical findings fail the build.
- **Code scanning:** GitHub code scanning (CodeQL) on both repos.
- **An independent human security review, before any real customer's data goes in** (wording settled by the owner, 27 December 2026; the word "pilot" taken out 29 December 2026): a person or firm outside the project reviews:
  - sign-in and permissions;
  - the separation between companies;
  - payments and balances;
  - buyers' personal data;
  - the API, file uploads and the AI's prompt-injection defences.

  An AI review (such as Claude Code's `/security-review`) adds to it and never replaces it. Its findings are fixed or written down with the owner's decision before real customers' data goes in.

**A load test on staging (27 December 2026, approved by the owner). Part 8.3.** Many users at once, on the API and on the pages. The Phase 8 design sets the number of users and the pass marks before the test runs. It never runs against production or someone else's service.

**Live error alerts to the owner (27 December 2026, approved by the owner). Part 8.3.** Errors and downtime in the API, the worker and the web app reach the owner within minutes. An alert holds no buyer's personal data, message text, token or secret.

**Database users. Part 8.3.** Production uses exactly the setup of docs/architecture/12-atlas-least-privilege.md, on the database `estapath`:
- the app user (`estapath_app`, role `estapathApp`: find and insert only on history, no remove except the eight collections the app removes from) in `MONGODB_URI`;
- the migration user (`estapath_migrate`, role `estapathMigrate`) in `MIGRATION_MONGODB_URI`.

Each user is restricted to the production cluster. There is no reset user, and network access is limited to the API's and worker's hosts. The test Atlas account has the same roles, so each phase's Atlas check tests them.

**The API in the same region as the database (24 December 2026, doc 10 §8.12). Part 8.3.** The API (and the web server, which reads from it) must run in the same region as the production database. From here to the test database in another region, a sale's payments read took 2.1–3.0 s, so the web server's 3 s read of the sale page often fell back to the browser's slower read (the Atlas check of 24 December). Choose the cluster region with the server (doc 12 §8, hosting plan) and check it on staging.

**Cut the JavaScript of a first visit (24 December 2026, doc 10 §8.13). Part 8.1; measured again on staging in 8.3.** Cut the JavaScript sent on a first visit (about 215–233 KB compressed on the six main screens), the largest part of the time to usable, and measure it on staging. "A buyer" shows why: its time to usable on a phone's first visit (slow 3G) was 7,469 ms at the 5d Stage 2 median against 7,292 ms at Stage 1, after the page gained the WhatsApp chat card; the owner accepted it on 25 December 2026 and its limit (7,600 ms) was not raised. It then reached 7,513 ms, the median of the six closing-fix runs (7,292 → 7,469 → 7,513 ms), so **"A buyer" is the first screen to fix** in this work. Since 25 December 2026 a speed check is three phone runs held to each screen's median (doc 10 §8.14).

Added 28 December 2026 (Phase 7's five checks, doc 10 §8.17):
- **"A buyer" has no room left.** Its medians were 7,447 to 7,616 ms against a limit of 7,600 ms. It is still the first screen to fix. Its limit is not raised.
- **Slow return visits** (Chat review and Imported messages, about 1.9 s) **and slow first in-app taps** (Chat review, My figures and Today, about 1.8 to 2.1 s): find the cause and fix it there.

**Two screens still over the 2.5 s goal (25 December 2026, accepted for 5d). Part 8.1.** Chat review and Imported messages are built in the browser, not server-first: on a phone's first visit (slow 3G) their content shows after the scripts, about 7.5–8.0 s (closing-fix runs: Chat review 7,922–7,987 ms, Imported messages 7,519–7,970 ms). Opened the usual way, by a tap from the buyer's page, they show in about 1.3–1.4 s (Chat review 1,303–1,390 ms, Imported messages 1,334–1,377 ms over six runs). Build both server-first in Phase 8, as the six main screens are.

**Removing a buyer's personal details on request (28 December 2026, asked by the owner). Part 8.1. Must be built and tested before launch.** §5 rule 8, §11, Q35 and Q48 promise it, and the records are ready for it (`anonymisedAt`, `PaymentParty`, and from Phase 7b the names on a receipt), but nothing does it yet: there is no route, no screen and no test. Test it against every place a buyer's name, phone or words are kept.

**The activity log and corrected payments (28 December 2026). Part 8.1.** The log can't show an amount for a payment that was confirmed, rejected or corrected, because the event holds none. Audit content is not changed. Decide here whether the page reads the amount from the payment itself.

**Check "₦" on real phones (24 December 2026, doc 10 §8.13). Part 8.3.** Check "₦" on a real Android phone and a real iPhone: since 5d Stage 1 it is drawn by the phone's own system font, at its regular weight beside Inter's digits.

**Proxy hops for the web server and the API (24 December 2026, doc 10 §8.11 A). Part 8.3.** On staging, confirm how many proxies stand in front of the web server and of the API. Each must see the visitor in the last `X-Forwarded-For` entry: the API trusts one hop (`trust proxy 1`), and the web server passes on only the rightmost entry it receives. If the web server's calls reach the API through a proxy too, the API must count one more hop, or every visitor shares the web server's rate limit. A proxy must stand in front of both in staging and production: without one, a browser can choose the address its server-side calls are counted against.

**Read first:** the "Production Atlas checklist" (docs/architecture/12-atlas-least-privilege.md §8) must be read before any Phase 8 or launch work, and every box ticked before real customers' data goes in.
