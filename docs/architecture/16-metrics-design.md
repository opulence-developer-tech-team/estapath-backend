**File:** `estapath-backend/docs/architecture/16-metrics-design.md`

# 16. Dashboard and metrics (Phase 7)

Written 27 December 2026, before the build. **Approved by the owner on 27 December 2026** ("APPROVED: BUILD PHASE 7") with the answers in §15 and corrections 3.1 to 3.7, which are written into the sections below. §17 lists each correction, where it now lives and the test that proves it.

Spec: §7 item 12 (the owner's dashboard), §8 rule 9 (one tested module), §12 (the metrics), §13 row 7. Decisions: Q36 (what an enquiry is), Q39 (covered sales). Ledger: `04` §6 and examples 1–9. The baseline: `07` §7. The daily list: `15`. Principles: `14`.

**Done when (§13 row 7):** the metrics match a hand-calculated test dataset exactly.

**Not in Phase 7:**
- onboarding and the setup checklist (Phase 8);
- automatic reminders and WhatsApp (Phase 9);
- alerts, AI commentary and forecasts;
- a new download (the spec does not ask for one).

## 1. What it does, in one paragraph

The Owner opens **Performance** and sees, for any dates, how many people enquired, how far they got, what was sold, what was collected, what is owed, how each rep and each source is doing, and whether people use the AI's suggestions. Every figure has one written definition, one tap away. Each can be compared with an earlier period, or with figures typed in for a month before Estapath. A sales rep sees the same figures for themselves only. Nothing on these screens changes a payment, a sale, a balance, a stage or a buyer.

## 2. The definitions

### 2.1 One module

All figures come from a new module, `src/metrics`. The existing dashboard and Collections read their shared figures from the same functions, so one figure cannot have two answers. Each definition's screen text lives in the frontend's `src/resources/metrics.ts`, under the same key (`MetricKey`) as its function. A test fails if a key has no text.

"In the period" means from the start of the first day to the end of the last day, in the organisation's time zone. A buyer who was removed is left out of every count.

### 2.2 Things that happen (counted in the period)

| Metric | Definition in plain words | Records read | Date that decides | Left out | For a rep | Nothing to count |
| --- | --- | --- | --- | --- | --- | --- |
| **Enquiries** | People who got in touch for the first time | `Buyer` | `enquiredAt` | Imported buyers (Q36) | The first sales rep given the buyer (§7.3) | 0 |
| **Qualified buyers** | Buyers who reached "Qualified", or any stage past it, for the first time | `TimelineEvent` (`stage_changed`, `buyer_created`) | The day they first got there | Stages set by an import; a move undone the same day | The buyer's rep at that moment | 0 |
| **Inspections booked** | Visits put in the diary | `Inspection` | The day it was booked (`createdAt`) | Nothing: a cancelled visit was still booked, and is shown beside the figure | Whoever handles the visit, otherwise the buyer's rep at that moment | 0 |
| **Inspections completed** | Visits the buyer came to | `Inspection`, status completed | The day of the visit (`scheduledAt`) | No-shows and cancellations. No-shows are shown beside the figure | As above | 0 |
| **Purchases** | Sales recorded, one per sale | `Sale` | The sale date | Nothing: a sale cancelled later stays in its month (§4.5) | The rep on the sale | 0 |
| **Sales value** | The agreed price of those sales | `Sale` | The sale date | As above | As above | ₦0 |
| **Sales cancelled** | Sales cancelled in the period, and their value | `Sale` | The day it was cancelled | — | The rep on the sale | Not shown |
| **Per 100 enquiries** | For every 100 enquiries, how many qualified, booked, came or bought | The counts above | As above | Imported buyers' sales | The rep's own counts | "Not enough enquiries yet" (§4.7) |
| **Time to first contact** | How long people waited, from enquiry until someone from your team really reached them | `Buyer`, `TimelineEvent`, `Inspection` | The day they enquired | §5 | The rep who had the buyer when they were reached | "No one to time yet" |
| **Collected** | Confirmed payments, by the day the buyer paid, less anything reversed | `PaymentState` | `paidAt` | Pending and rejected payments | The buyer's rep now | ₦0 |
| **Refunded** | Money paid back to buyers | `LedgerEntry` | The day it was paid back | — | The buyer's rep now | Not shown |
| **Paid after a reminder** | Overdue buyers who were sent a reminder and then paid within 14 days | `TimelineEvent`, ledger | The day of the reminder | §6.5 | The rep who sent the reminder | "No reminders sent" |
| **AI suggestions** | What people did with each suggestion | `AiSuggestion` | The day it was made | — | Whoever decided it | "None in these dates" |

### 2.3 Things that stand (one date)

| Metric | Definition in plain words | Records read | As at | For a rep | Nothing to count |
| --- | --- | --- | --- | --- | --- |
| **Total outstanding** | What buyers still owe on active sales | Ledger | The last day of the period, or now | The buyer's rep now | ₦0 |
| **Overdue amount** | The part of it whose due date has passed | Ledger | Same | Same | ₦0 |
| **Overdue buyers** | How many buyers owe it | Ledger | Same | Same | 0 |
| **Not yet contacted** | People who enquired in the period whom nobody has reached | As time to first contact | **Now** | The buyer's rep now | 0 |
| **Overdue follow-ups** | Buyers whose next action was due before today | `Buyer` (`overdueFollowUpQuery`, the same rule as Today and the dashboard) | **Now**, always | The buyer's rep now | 0 |
| **Waiting to be verified** | Payments recorded but not yet confirmed | `PaymentState` | **Now** | The buyer's rep now | Not shown |

**Collections and the dashboard show the same "waiting to be verified" figure:** all of it, whatever the month. Until 1 January 2027 they left out payments from earlier months.

### 2.4 A fault this puts right

The dashboard's "enquired this month" counts imported buyers in the month they were imported, against Q36. The new module leaves them out. The build starts with a failing test for it.

The card's own list has the same fault, and another: it opens the buyers list with `enquiredFrom`, which counts imported buyers and, for a rep, today's buyers instead of the first rep's. **The card and the list it opens use this module's rule and have the same number of rows**, for an Owner and for a rep (correction 3.7). Both are fixed in slice 7.1.

## 3. Dates

**Any range**, first and last day included, from 1 January 2000 to today. A date in the future is refused.

**Quick choices:** This month (the default), Last month, Last 3 months, This year, Choose dates.

**What a period is compared with:**

| Chosen | Compared with | On screen |
| --- | --- | --- |
| A whole month | The month before it | "July 2026, compared with June 2026" |
| This month, not finished | The same days of last month | "1–20 August, compared with 1–20 July" |
| This year, not finished | The same days of last year | "1 January–20 August 2026, compared with the same days of 2025" |
| Any other dates | The same number of days just before | "5–14 August, compared with 26 July–4 August" |

If last month is shorter (31 March against February), the comparison ends on its last day, and the screen gives the dates.

**Standing figures at a past date.** Money comes from the ledger. Overdue follow-ups cannot, because no history of them is kept. Three ways were compared:

| Way | For | Against |
| --- | --- | --- |
| **Show it as now, labelled "Now"** (recommended; also the owner's view) | True, nothing to keep | No trend |
| A nightly record | A trend from the day it starts | A new collection and a nightly job; silent gaps if the job fails; nothing before launch |
| Work it out from the activity log | No new record, and it reaches back before Phase 7 | The log keeps the date each time a next action is changed, but not the date typed when a buyer is added, nor when a message marked not sent puts the old date back. Every buyer's changes would have to be replayed with their stages, and those gaps would make the answer nearly right, not right |

"Now" figures sit apart from the period's figures, with the time. They are not compared with an earlier period measured by Estapath, so today's figure is never shown as last month's.

## 4. Counting buyers, stages and sales

### 4.1 Enquiries

By `enquiredAt`, which a rep may set to an earlier day. An imported buyer (`source` = import) never counts, because the file doesn't say when they enquired.

### 4.2 Qualified: once per buyer, the first time

| Case | What happens |
| --- | --- |
| Jumps past Qualified (booking a visit does this) | Counts that day: they are at least qualified |
| Added at Qualified or later | Counts the day they were added |
| Goes back, then forward again | Counts once, the first time |
| Moved back to Enquiry or Contacted the same day | A correction: that day does not count. If they qualify again on a later day, they count on the later day (correction 3.6) |
| Marked Lost the day they qualified | Still counts: Lost is not "moved back" |
| Moved back on a later day | Still counts: they did reach it |
| Stage set by an import | Never counts, and neither do that buyer's later moves |
| Lost after qualifying | Still counts |
| Lost without qualifying | Does not count: Lost is not past Qualified |
| Removed | Does not count |

### 4.3 Inspections booked: the day it was booked

It measures the rep's work, which happens on that day. The visit's own day is used for "completed". A rescheduled visit is one booking, on its first day. A cancelled visit stays counted, with "1 later cancelled" beside it. A visit marked no-show is not completed.

### 4.4 Purchases: once per sale

A buyer with two sales is two purchases. The date is the sale date, so a sale typed in late lands in its real month.

### 4.5 A sale cancelled in a later month

It stays in the month it was made and appears under "Sales cancelled" in the month it was cancelled. A closed month never changes afterwards, and the two halves of any period add up.

### 4.6 Per 100 enquiries

| | A: everything in the period (recommended) | B: follow the buyers who enquired in it |
| --- | --- | --- |
| Means | July's purchases ÷ July's enquiries | Of July's enquirers, how many have bought so far |
| Good | Settled once the month ends; the only one a typed baseline can match | The same people above and below the line |
| Bad | The people may differ, and it can pass 100 | Recent months always look worse, because buying takes months |

**Recommended: A.** B would make every recent month look like a failure. The screen says: "Counts everything that happened in these dates. The people who bought may have enquired earlier." Sales to imported buyers are left out of the rate because their enquiry is not in it, and the screen says so when there are any.

### 4.7 Small numbers

- 0 enquiries: no rate.
- 1 to 19 enquiries: no rate, only the counts: "2 qualified from 3 enquiries". With 10 enquiries, one person moves the rate by 10.
- 20 or more: a whole number, halves rounded up, with its counts beside it: "28 per 100 (7 of 25)".

## 5. Time to first contact

**The clock starts** at `enquiredAt`. **It stops** at the first of:
- a call that was answered;
- a message the rep confirmed sending, unless it was later marked not sent;
- an inspection the buyer came to.

**It is not stopped by** a call with no answer, an unanswered "Did you send it?", a note, a message inside an imported chat, or a message the buyer sent us: first contact is ours (28 December 2026; `tests/metrics/firstContact.test.ts`).

**Not timed, but still counted as enquiries:**
- walk-ins and phone calls, because the enquiry was itself the contact;
- buyers added at a stage past Enquiry, or with a contact dated before the enquiry, because the first contact happened before Estapath knew them.

The screen says how many: "2 not timed". Imported buyers are neither.

**Average and median.** The spec asks for the average, so it is the main figure. The median sits beside it: "Average 5 h 20 min. Half were reached within 4 h." One buyer forgotten over a holiday can double an average, and the median shows that.

**Nights and Sundays count.** The buyer waited through them, and Estapath keeps no working hours. The definition says so.

**Not yet contacted** is always beside the figure. Without it, ignoring people would make the average look better.

**For a rep,** the clock starts at the later of the enquiry and when they were given the buyer. A rep is not blamed for hours before the buyer was theirs. The company's figure always starts at the enquiry, because the buyer was waiting.

## 6. Money

### 6.1 The same functions as Collections

Every figure is integer minor units, in the organisation's one currency. Collections' monthly query becomes `collectedBetween(from, to, buyers)` and is used by Collections, the dashboard and Performance. Overdue uses `overdueOf`. A sale at a past date uses the ledger's existing reconstruction, made to work on many sales in one query. A test compares it with `ledgerHistory.salePosition` for every sale that existed on that date.

**A sale counts only from its sale date** (correction 3.4). For a date before the sale, `salePosition` gives the first schedule with nothing paid, so S3 would show ₦7,000,000 owed on 30 June, three weeks before it was made. Outstanding and overdue leave such a sale out.

### 6.2 The day each thing counts

| Thing | Day |
| --- | --- |
| A confirmed payment | The day the buyer paid, not the day it was confirmed |
| A reversal | The original payment's day, as if the money never came |
| A refund | The day it was paid back, on its own line |
| A pending or rejected payment | Never |

"Collected" is not reduced by refunds: the money did come in, and Collections and `04` example 4 say the same. The screen shows Collected, Refunded, and "Kept after refunds" when there were any.

**Proof against `04`** (examples 1–8, sale S1; ₦):

| Period | Collected | Refunded | How |
| --- | --- | --- | --- |
| January | 600,000 | 0 | P1 |
| February | 1,900,000 | 0 | P2 2,400,000 less 500,000 reversed on 5 April |
| March | 2,300,000 | 150,000 | P3; refunds of 100,000 and 50,000 |
| 1–10 April | 0 | 0 | P4 350,000, reversed in full |
| 11–24 April | 350,000 | 0 | P5 |

Collected less refunded up to 10 April is 4,800,000 − 150,000 = **4,650,000**. Up to 24 April it is **5,000,000**. Both equal "Paid" in example 8, view 2.

### 6.3 A past date: as corrected or as recorded

| | As corrected (recommended) | As recorded |
| --- | --- | --- |
| Means | The true position, with everything known today | What the books said that evening |
| A later reversal | Changes the earlier month | Leaves it alone |
| Equals Collections | Yes: Collections already counts this way | No |
| Two halves add up | Yes | Yes |

**Recommended: as corrected.** A figure for June can then change in July if a June payment is reversed; the definition says so. The sale page still shows both views for any one sale. The owner chose this (§15, answer 1).

### 6.4 Overdue, and payments being checked

Collections leaves out sales whose pending payments cover what is overdue (Q39). No record says what was pending on a past date, so:
- **today:** the same figure as Collections, with "₦X more is covered by payments being checked" beneath it;
- **a past date, and any comparison:** everything overdue in the ledger, on both sides of the comparison. The screen says "including payments being checked" when that differs from the figure above it.

### 6.5 Overdue buyers who paid after a reminder

- **Which reminders:** a confirmed send of the "instalment overdue" message, not later marked not sent, to a buyer with something overdue at that moment. "Due soon" and "due today" messages do not count: those buyers were not overdue.
- **Which payments:** confirmed, dated from the day after the reminder to 14 days after it, for a sale that was overdue. Only the date of a payment is kept, so one dated the same day could have come before the reminder; it is left out. The figure may be slightly low, never flattering.
- **Why 14 days:** instalments are usually monthly. Thirty days would count the next ordinary instalment as an answer to the reminder; seven is short for someone waiting for a salary.
- **A reversed payment** counts only for what is left. If nothing is left, the buyer did not pay.
- **Two reminders:** the buyer counts once in a period, and the payment counts once.
- **Still inside the 14 days:** shown apart, so recent reminders don't look like failures. **While any reminder in the period is still inside its 14 days, the figure is shown but not compared** with any other period (correction 3.5): a recent period would always look worse. The line says "Not compared yet: 1 buyer is still inside the 14 days." The same holds if the earlier period has one.

The screen says: "2 overdue buyers were reminded. 1 paid within 14 days after." Its definition says: "They paid **after** the reminder. We can't know they paid because of it."

### 6.6 Currency

An organisation has one currency, fixed from its first sale. The module takes it from the organisation and refuses to add a record in another one: an error, not a wrong total.

## 7. Platform, campaign and rep

### 7.1 Sources

The buyer's **first** source decides, as attribution records it: the first-touch platform and campaign, otherwise `Buyer.source`. A later click on another advert changes nothing.

- "Other or not known" is always its own row. Estapath has one value for both, `other`, so the screen doesn't claim to tell them apart.
- "Imported" is its own row, so that sales and money add up. It never has enquiries.
- By campaign there is a "No campaign" row.

Every column adds up to the company's figure.

### 7.2 Ad spend and cost

A campaign has one typed amount with no dates.

| | Spread it by days | Whole life of the campaign (recommended) |
| --- | --- | --- |
| Good | Follows the chosen dates | Uses only what was typed |
| Bad | Invents a daily spend nobody entered; wrong whenever spending was uneven | Ignores the chosen dates |

**Recommended: whole life.** Costs sit in their own table, headed "Since each campaign began", and don't move with the dates. Cost per enquiry, per inspection completed and per sale (cancelled sales left out) is the spend divided by the count, to the nearest naira. With a count of zero the cell says "No enquiries yet", never ₦0. With no spend typed, it offers "Add ad spend", which opens the existing campaign form.

### 7.3 Which rep gets the credit

| Metric | Rep | Why |
| --- | --- | --- |
| Enquiries | The first **sales rep** given the buyer. Never given to one: the first Owner or Admin who had them; "No rep" until anyone has | The rep works the enquiry; a later move is not a new one |
| Qualified | The buyer's rep at that moment | They did the work |
| First contact | The rep who had the buyer when reached; not yet contacted: the rep now | They made it, or still have to |
| Inspections | Whoever handled it, otherwise the buyer's rep then | Same |
| Purchases, value, cancellations | The rep on the sale | It is recorded there |
| Outstanding, overdue, collected, refunded | The buyer's rep now | The same as that rep's Collections page |
| Paid after a reminder | Whoever sent the first reminder that counted | They sent it |

**Whose an enquiry is** (the owner's answer, 27 December 2026). The walkthrough found that a buyer added by an Owner, with "Assign to: Me" left as it was, stayed the Owner's enquiry after a rep was given them. The rule now:

- The enquiry belongs to the first sales rep given the buyer, even if an Owner or Admin had the buyer first.
- If no sales rep has ever had the buyer, it stays with the first Owner or Admin who did, and with "No rep" until anyone has them.
- Once a sales rep has it, a later move does not move it.
- It stays in the month of the enquiry, not the month of the hand-over. A past month's row can therefore change when a buyer is handed over later; the company's total does not.
- Only the enquiry moves. Every other row of the table above is as it was. The rate per 100 enquiries follows, because it divides by the enquiries.

**Sales rep when?** The role the person had when they were given the buyer. The hand-over itself does not record it, but every change of role is in the activity log, written with the change and never edited: the role at a moment is what the first change after it changed from, or the role now if there is none (`src/metrics/roles.ts`). Tests, with figures worked out by hand: `tests/metrics/enquiryCredit.test.ts`.

Moving a buyer moves the money figures to the new rep, past months included, and leaves the work figures where they were. This is the owner's answer 2.

**Say that the money moved** (correction 3.2). After a move, a rep can have a sale of ₦10,000,000 and ₦0 collected. On the Reps section and on "My figures", one line beside the money says: "Money follows the buyer's rep today. Sales stay with the rep who made them."

People who no longer have access keep their rows, marked "No longer has access". "No rep" is a row. Rows with nothing in them are left out. Every column adds up to the company's figure.

## 8. Reps, without shaming (doc 14)

- **An Owner/Admin** sees every rep. **A rep** sees only themselves. The API enforces it: a rep who asks for another person gets "Not found", and gets no company total and no other name.
- Order is by name, always. There is no sorting by result, rank, medal, red name, "best" or "worst".
- Every rate shows the counts behind it, and rates follow §4.7.
- **The list behind a rep's figure never names a buyer they no longer have** (correction 3.1). Work figures stay with the first rep, so Bayo's June enquiries include Bola, now Ada's buyer. For a rep, a row whose buyer is no longer theirs has no name, phone, plot, amount or link, only "A buyer now with another rep". The number of rows still equals the figure. The same holds for inspections and sales, in every section of "My figures". A buyer now with no rep, or removed since, is hidden the same way. An Owner sees every row in full.
- Comparisons are with the rep's own earlier figures, never with another rep's.
- The first line of the section says: "Reps get different buyers and different numbers of them."
- **Where a rep sees it:** "My figures", under More. Today stays their home. It has the Sales and Collections sections and no source, rep or AI tables.

## 9. The baseline

### 9.1 What is typed

One `MetricBaseline` per organisation, person (or the whole organisation) and month, as in `07` §7. Fields: enquiries, qualified, inspections booked, inspections completed, purchases, average time to first contact, overdue follow-ups, outstanding, overdue amount, collected, and buyers who paid after a reminder. **Every one is optional**: an empty field is "not known", never 0. The record keeps its currency.

- **Who:** Owner/Admin only, for the organisation or for one rep.
- **Which months:** any finished month before the current one.
- **A month Estapath already measured:** not offered. A month is measured if the organisation existed on its first day. The form says "Estapath already has June 2026", and the API refuses it. One month never has two answers.
- **Changes:** may be corrected at any time. Each save writes the old and new values to the activity log (`metric_baseline.saved`). Two people at once: the second is told, by a version check. Nothing is deleted; a field is cleared by emptying it.

### 9.2 How a comparison reads

| Metric | Up is | Words |
| --- | --- | --- |
| Enquiries, qualified, booked, completed, purchases, sales value, collected, paid after a reminder | Good | "12 more than June", "₦1,000,000 less than June" |
| Time to first contact | Bad | "Faster by 3 hours", "Slower by 40 minutes" |
| Overdue amount, overdue buyers, overdue follow-ups | Bad | "2 fewer than June" |
| Outstanding, refunded, cancelled | Neither: more sales mean more owed | Plain words, no colour |

The words carry the meaning; an arrow and colour only repeat it. The same figure says "The same as June". There are no percentages: "up 100%" from 1 to 2 misleads.

### 9.3 When there is nothing to compare with

No arrow and no zero. One quiet line at the top, not one per figure: "No figures for May 2026. **Add them** to compare." A rep sees only "No figures for May 2026".

### 9.4 When the dates are not one whole month

| Compared with | Counts and money that happened | Averages, and figures at one date |
| --- | --- | --- |
| An earlier period Estapath measured | Compared, like for like | Compared |
| A baseline, whole month chosen | Compared | Compared |
| A baseline, part of a month chosen | **Not compared.** Shown as "May 2026, whole month: 24" with no arrow. Dividing a typed month into days would invent figures | Average compared; figures at one date not |

A typed "overdue follow-ups" is the one earlier value that figure can have. It is shown with its month's name beside "Now", and compared in words only.

## 10. Is the AI trusted?

By kind, in plain names, by the day the suggestion was made:

| Shown as | Status |
| --- | --- |
| Used as it was | `accepted` |
| Changed, then used | `edited` |
| Turned down | `rejected` |
| Not answered | `expired`, or still `pending` after its `expiresAt` |
| Waiting | `pending`, not past `expiresAt` |

Plain names: Receipt reading, Drafted message, Chat summary, Next step, Buyer details, Change of stage, Chat warning, Visit notes, Questions to ask.

What each number does and doesn't show:
- **Drafted message.** "Used" means the rep sent those words. "Turned down" means they sent other words. "Not answered" means the draft was shown and nothing was sent within 14 days. That may mean a poor draft, a call instead, or no need. It is not counted against the AI.
- **Receipt reading.** "Used" means a person saved a payment from the reading. It does not mean the payment is real: an Owner still verifies it.
- **All kinds.** "Used as it was" shows that someone agreed, not that it was right.

No single "trust score" is shown. Records say who decided a suggestion, not who it was made for, so the rep figure covers decided ones only; the rest go in a "No one answered" row.

## 11. Screens (phone first)

### 11.1 What goes where

**Dashboard** stays the Owner's home: "What needs me today, and how are we doing?" It keeps its attention lists and four figures (enquiries and collected this month, sales this month, overdue), plus one link, "See performance". It gains no new request.

**Performance** (`/performance`), for the Owner, has five short sections, each its own address (`?section=`) and its own request:

| Section | Shows |
| --- | --- |
| Sales | Enquiries → qualified → booked → completed → purchases, per 100, value, first contact, and "Now": overdue follow-ups |
| Collections | Collected, refunded, outstanding, overdue, overdue buyers, paid after a reminder |
| Reps | One card per person on a phone, a table on a desktop |
| Sources | By platform, by campaign, and cost since each campaign began |
| AI | §10 |

The dates stay the same from section to section. **My figures** is the same page for a rep, with two sections.

### 11.2 Charts

Two only, because "is it rising or falling?" is the question a figure can't answer: enquiries by month and collected by month, the last six months. They are plain bars drawn in HTML and CSS with no library, planned at under 3 KB compressed, measured in the build. Each value is written on its bar. Each bar is a link to its month, read out with the exact figure (§18). An unfinished month has a striped bar and the words "so far".

### 11.3 Opening the list behind a figure

| Figure | Opens |
| --- | --- |
| Enquiries, qualified, not yet contacted, overdue follow-ups | Buyers |
| Booked, completed, no-shows | Inspections |
| Purchases, cancelled | Sales |
| Collected, refunded | Payments |
| Outstanding, overdue, paid after a reminder | Sales, or buyers |

All open one list screen fed by `GET /metrics/rows`, which uses the same function as the figure, so the number of rows is the figure. Where they differ, the list says why: "12 payments make up ₦6,000,000". Rates, averages and AI figures open their definition instead. For a rep, rows of buyers now with somebody else are counted but not named (§8).

### 11.4 States and rules

- **First day, nothing recorded:** each section says what will appear and offers one useful action, not a wall of zeros.
- **Loading:** shapes of the real size, so nothing jumps. **Error:** says so in that section, with "Try again"; the others still work. **Offline:** the last figures are not shown as current; it says there is no connection.
- **₦12,345,678,900** fits at 390 px without breaking inside the number. The largest figure gets a full-width row.
- **30 reps:** cards on a phone, 10 at a time with "Show more"; the totals row comes first and always covers everyone. Nothing scrolls sideways.
- Targets are at least 48 px; colour is never the only sign; nothing sits under the round button; the baseline form has "e.g. 24" placeholders.
- Every figure has an information button named after it ("What does Qualified buyers mean?") that opens its definition.

## 12. The API, storage and speed

### 12.1 Routes

| Route | Who | Queries, at most | Reads |
| --- | --- | --- | --- |
| `GET /metrics/sales` | Owner; a rep for themselves | 11, or 15 for a rep with a typed month (first plan: 8; the chart and first contact, §18; the people's roles, §7.3) | Buyers, timeline, inspections, sales |
| `GET /metrics/collections` | Same | 14, or 17 for a rep with a typed month (first guess: 10) | Payment states, ledger, sales, accounts, schedules, timeline |
| `GET /metrics/reps` | Owner | 16 | The same, grouped by rep in one pass; role changes (§7.3) |
| `GET /metrics/sources` | Owner | 13 (first guess: 10) | Buyers, attribution, campaigns, sales |
| `GET /metrics/ai` | Owner | 3 | Suggestions |
| `GET /metrics/rows` | Owner; a rep for themselves | 4 to 9, by figure (first guess: 5) | The records behind one figure, in pages |
| `GET /metrics/baselines` | Owner | 2, or 3 for one person | Baselines |
| `PUT /metrics/baselines/:month` | Owner | 7 | One baseline and its activity log entry |

The two charts (§11.2) come with Sales and Collections, in the same answer.

Each number includes sign-in and the comparison period. They become the budgets in `tests/api/queryBudgets.test.ts`; a different number is written there with its reason. `PUT` also takes an `Idempotency-Key`. No other route writes.

### 12.2 Indexes

New ones, each starting with `organizationId`. Each goes in only when `explain` shows a query needs it:

| Collection | Index | For |
| --- | --- | --- |
| `metricbaselines` | `userId, month`, unique | One per person and month |
| `sales` | `saleDate` | Purchases |
| `sales` | `cancelledAt` (only where it is set) | Cancellations |
| `inspections` | `createdAt` | Booked |
| `ledgerentries` | `effectiveAt` | Money at a past date |
| `aisuggestions` | `createdAt, kind` | AI |

A test runs `explain` on every query and fails on a collection scan.

### 12.3 Speed

- **Page:** server-first, like the six main screens. Content within 2.5 s on a first visit, phone, slow 3G. Existing limits don't change.
- **API:** p95 of 300 ms (the RUNBOOK §14 read budget) for a company with 5,000 buyers, 1,000 sales and 12 months of history. A script builds that company in the in-memory test database, never in Atlas or among the seeded records, and times each route 100 times for a month and for a year.
- **Measured, 27 December 2026, on the final code** (`npm run test:speed`: 5,016 buyers, 1,008 sales, 30 reps, 44,436 timeline events, 44,686 activity log events, each route 100 times, on the build laptop with Low Power Mode off). The slowest is Reps for a year, p95 246 ms; a rep's own Collections for a year 235 ms, Sales for a year 226 ms; every section for a month is at most 173 ms. No cache was needed. With Low Power Mode on, the same laptop goes over 300 ms, with the code before the last change as well as after it, so turn it off before measuring. The first run took 2.7 s for Collections over a year; §18 says what was wrong.
- **Caching:** start with none, as the owner prefers. Figures then always equal Collections, and nothing can leak between companies or reps. If a route misses 300 ms after its indexes are right, the measured times come to the owner with a proposal, before any cache is built.

### 12.4 Atlas

One new collection, `metricbaselines`: find, insert and update; never remove. The role goes from 41/41/28/8 to **42/42/29/8**. The owner adds this to `estapathApp`:

```
FIND@estapath-test.metricbaselines,INSERT@estapath-test.metricbaselines,UPDATE@estapath-test.metricbaselines
```

Then the indexes, from `estapath-backend`, with the migration user:

```
npm run db:sync-indexes
```

**When:** in Stage 2, after the code is pushed and before the Atlas check. Not now: the collection does not exist in the code yet. `npm run db:print-roles` will print the final list, and that print is the one to follow.

The new collection also gets the tenant plugin, its import in `src/scripts/entities.ts`, two-organisation tests, its row in `src/config/appRole.ts` and its place in the walkthrough reset.

## 13. The hand-calculated dataset

Written before any code. Stage 2 copies it into `tests/metrics/dataset.ts` with the working in comments, and commits it before the module exists.

**The company:** Africa/Lagos, naira, in Estapath since 28 May 2026. **Now is Thursday 20 August 2026, 12:00.** Owner: Ngozi. Reps: Ada, Bayo, and Chidi, whose access ended on 10 August.

**Three ranges:** June (in the past), July, and 1–20 August (unfinished, compared with 1–20 July).

### 13.1 Buyers

| Buyer | Enquired | First source | Rep | What happened |
| --- | --- | --- | --- | --- |
| Amaka | 2 Jun 09:00 | Facebook, Lekki Launch | Ada | Answered call 2 Jun 11:00. Qualified 3 Jun. Two sales |
| Bola | 10 Jun 10:00 | Instagram | Bayo; Ada from 1 Jul | Message sent 10 Jun 14:00. Qualified 12 Jun, back to Contacted 20 Jun, Qualified again 5 Jul. One sale, cancelled |
| Chike | 30 Jun **23:50** | WhatsApp | Chidi | Answered call 1 Jul 09:50 |
| Dami | 1 Jul **00:10** | Referral | No rep | Never contacted |
| Efe | 5 Jul 08:00 | Facebook, Lekki Launch | None; Ada from 5 Jul 20:00 | Message 5 Jul 20:30, **marked not sent**. Answered call 6 Jul 08:00. Visit booked 7 Jul, which jumps past Qualified |
| Funmi | 12 Jul 14:00 | Walk-in | Bayo | Visit booked 13 Jul, a no-show. Lost 20 Jul, with a next action left at 1 Aug |
| Lola | 25 Jul 12:00 | Phone call | Ada | Qualified 28 Jul |
| Gbenga | Imported 3 Aug | Imported | Bayo | Stage set by the import. One sale dated 10 Jun |
| Halima | 4 Aug 09:00 | Facebook, Lekki Launch | Chidi; Bayo from 10 Aug | Answered call 4 Aug 13:00. Qualified 14 Aug. Next action 20 Aug 09:00 (due today) |
| Musa | 5 Aug 01:00 | TikTok | Bayo | Message sent 5 Aug 09:00. Visit booked 16 Aug, which jumps past Qualified |
| Jide | 10 Aug 10:00 | X | Ada | Message sent 11:00. Qualified 11:30 and moved back 11:35, the same day |
| Ify | 18 Aug 10:00 | Other or not known | Bayo | Never contacted. Next action 19 Aug 09:00 (overdue) |
| Nkem | 20 Aug 11:00 | Facebook, Lekki Launch | Ada | Never contacted |
| Kemi | 6 Aug 10:00 | Facebook | Ada | Removed 7 Aug |

**Campaigns:** Lekki Launch (Facebook, ₦300,000 spent) and Abuja Reels (Instagram, ₦200,000 spent, nobody came).

**A second company** has 7 enquiries, 7 sales of ₦77,777,777 and 7 payments on the same days. None of it may appear.

### 13.2 Inspections

| | Buyer | Handled by | Booked | Visit | Result |
| --- | --- | --- | --- | --- | --- |
| I1 | Amaka | Ada | 4 Jun | 6 Jun | Completed |
| I2 | Bola | Ada | 8 Jul | 11 Jul | Completed |
| I3 | Efe | Ada | 7 Jul | 9 Jul, moved on 8 Jul to 14 Jul | Completed |
| I4 | Funmi | Bayo | 13 Jul | 15 Jul | No-show |
| I5 | Halima | Bayo | 15 Aug | 19 Aug | Completed |
| I6 | Musa | Bayo | 16 Aug | 18 Aug | Cancelled 17 Aug |
| I7 | Lola | Ada | 30 Jul | 1 Aug | Completed |

### 13.3 Sales and money (₦)

| Sale | Buyer | Rep | Date | Price | Instalments |
| --- | --- | --- | --- | --- | --- |
| S1 | Amaka | Ada | 15 Jun | 10,000,000 | 4,000,000 on 15 Jun; 2,000,000 on 15 Jul, 15 Aug and 15 Sep |
| S2 | Amaka | Ada | 12 Aug | 4,000,000 | All on 12 Aug |
| S3 | Bola | Ada | 20 Jul | 7,000,000 | 3,000,000 on 20 Jul; 4,000,000 on 20 Aug. **Cancelled 5 Aug** |
| S4 | Gbenga | Bayo | 10 Jun (imported) | 8,000,000 | 2,000,000 on 10 Jun, 10 Jul, 10 Aug and 10 Sep |

| Payment | Sale | Paid | Amount | What happened |
| --- | --- | --- | --- | --- |
| P1 | S1 | 15 Jun | 4,000,000 | Confirmed. **1,000,000 reversed on 10 Jul** |
| P2 | S1 | 15 Jul | 2,000,000 | Confirmed, **before** the reminder |
| P3 | S1 | 25 Jul | 1,000,000 | Confirmed, **after** the reminder |
| P4 | S1 | 19 Aug | 500,000 | **Pending** |
| P5 | S3 | 20 Jul | 3,000,000 | Confirmed. **2,500,000 refunded on 8 Aug** |
| P6 | S2 | 12 Aug | 4,000,000 | Confirmed |
| P7 | S4 | 10 Jun | 2,000,000 | Imported, then confirmed |

**Overdue reminders sent:** Amaka 17 Jul (Ada); Gbenga 5 Aug (Bayo); Amaka 18 Aug (Ada); Gbenga 19 Aug (Bayo), marked not sent.

### 13.4 Expected: the company

| | June | July | 1–20 Aug | 1–20 July (compared) |
| --- | --- | --- | --- | --- |
| Enquiries | **3** Amaka, Bola, Chike | **4** Dami, Efe, Funmi, Lola | **5** Halima, Musa, Jide, Ify, Nkem | **3** Dami, Efe, Funmi |
| Qualified | **2** Amaka, Bola | **3** Efe, Funmi, Lola | **2** Halima, Musa | **2** Efe, Funmi |
| Inspections booked | **1** I1 | **4** I2, I3, I4, I7 | **2** I5, I6 (1 cancelled) | **3** I2, I3, I4 |
| Inspections completed | **1** I1 | **2** I2, I3 | **2** I5, I7 | **2** I2, I3 |
| No-shows | 0 | 1 I4 | 0 | 1 I4 |
| Purchases | **2** S1, S4 | **1** S3 | **1** S2 | **1** S3 |
| Sales value | **18,000,000** | **7,000,000** | **4,000,000** | **7,000,000** |
| Sales cancelled | — | — | **1**, 7,000,000 | — |
| Per 100 enquiries | Too few: 1 purchase from 3 (S4 is imported) | Too few | Too few | Too few |
| First contact, average | (120 + 240 + 600) ÷ 3 = **320 min** | **1,440 min** Efe | (240 + 480 + 60) ÷ 3 = **260 min** | **1,440 min** |
| First contact, median | **240 min** | **1,440 min** | **240 min** | **1,440 min** |
| Not yet contacted | 0 | 1 Dami | 2 Ify, Nkem | 1 Dami |
| Not timed | 0 | 2 Funmi, Lola | 0 | 1 Funmi |
| Collected | 3,000,000 + 2,000,000 = **5,000,000** | 2,000,000 + 1,000,000 + 3,000,000 = **6,000,000** | **4,000,000** P6 | 2,000,000 + 3,000,000 = **5,000,000** |
| Refunded | — | — | **2,500,000** | — |
| Reminded, and paid after | 0 | 1, **1 paid** | 2, **0 paid**, 1 still inside 14 days | 1, **1 paid** |

Money at the last day of each range, as corrected:

| | 30 June | 20 July | 31 July | 20 Aug |
| --- | --- | --- | --- | --- |
| S1 owes | 10 − 3 = 7,000,000 | 10 − 5 = 5,000,000 | 10 − 6 = 4,000,000 | 4,000,000 |
| S1 overdue | 4 − 3 = 1,000,000 | 6 − 5 = 1,000,000 | 6 − 6 = 0 | 8 − 6 = 2,000,000 |
| S2 owes | — | — | — | 0 |
| S3 owes | — | 7 − 3 = 4,000,000 | 4,000,000 | Cancelled: 0 |
| S4 owes | 8 − 2 = 6,000,000 | 6,000,000 | 6,000,000 | 6,000,000 |
| S4 overdue | 0 | 4 − 2 = 2,000,000 | 2,000,000 | 6 − 2 = 4,000,000 |
| **Outstanding** | **13,000,000** | **15,000,000** | **14,000,000** | **10,000,000** |
| **Overdue** | **1,000,000** | **3,000,000** | **2,000,000** | **6,000,000** |
| **Overdue buyers** | **1** Amaka | **2** Amaka, Gbenga | **1** Gbenga | **2** Amaka, Gbenga |

(The working is in millions.) P4 covers 500,000 of S1's 2,000,000, so S1 is not "covered" and Collections shows the same 6,000,000.

**Cross-check.** Collected in all three ranges is 15,000,000; less 2,500,000 refunded is **12,500,000**. The sales hold S1 6,000,000 + S2 4,000,000 + S4 2,000,000 + 500,000 kept from S3 = **12,500,000**.

**Now:** overdue follow-ups **1** (Ify). Halima's is due today, and Funmi is lost. Waiting to be verified: **500,000** (P4).

### 13.5 Expected: each rep

| | Ada | Bayo | Chidi | No rep | Total |
| --- | --- | --- | --- | --- | --- |
| **June** enquiries | 1 | 1 | 1 | 0 | 3 |
| Qualified | 1 | 1 | 0 | 0 | 2 |
| Booked / completed | 1 / 1 | 0 / 0 | 0 / 0 | 0 / 0 | 1 / 1 |
| Purchases, value | 1, 10,000,000 | 1, 8,000,000 | 0 | 0 | 2, 18,000,000 |
| First contact | 120 min | 240 min | 600 min | — | — |
| Collected | 3,000,000 | 2,000,000 | 0 | 0 | 5,000,000 |
| Outstanding / overdue, 30 Jun | 7,000,000 / 1,000,000 | 6,000,000 / 0 | 0 / 0 | 0 / 0 | 13,000,000 / 1,000,000 |
| **July** enquiries | 2 Efe, Lola | 1 Funmi | 0 | 1 Dami | 4 |
| Qualified | 2 | 1 | 0 | 0 | 3 |
| Booked / completed | 3 / 2 | 1 / 0 | 0 / 0 | 0 / 0 | 4 / 2 |
| Purchases, value | 1, 7,000,000 | 0 | 0 | 0 | 1, 7,000,000 |
| First contact | 720 min (given Efe at 20:00) | — | — | — | — |
| Not yet contacted | 0 | 0 | 0 | 1 | 1 |
| Collected | 6,000,000 | 0 | 0 | 0 | 6,000,000 |
| Outstanding / overdue, 31 Jul | 8,000,000 / 0 | 6,000,000 / 2,000,000 | 0 / 0 | 0 / 0 | 14,000,000 / 2,000,000 |
| Reminded / paid after | 1 / 1 | 0 / 0 | 0 / 0 | 0 / 0 | 1 / 1 |
| **1–20 Aug** enquiries | 2 Jide, Nkem | 2 Musa, Ify | 1 Halima | 0 | 5 |
| Qualified | 0 | 2 | 0 | 0 | 2 |
| Booked / completed | 0 / 1 | 2 / 1 | 0 / 0 | 0 / 0 | 2 / 2 |
| Purchases, value | 1, 4,000,000 | 0 | 0 | 0 | 1, 4,000,000 |
| Cancelled | 1, 7,000,000 | 0 | 0 | 0 | 1, 7,000,000 |
| First contact | 60 min | 480 min | 240 min | — | — |
| Not yet contacted | 1 | 1 | 0 | 0 | 2 |
| Collected / refunded | 4,000,000 / 2,500,000 | 0 / 0 | 0 / 0 | 0 / 0 | 4,000,000 / 2,500,000 |
| Outstanding / overdue, 20 Aug | 4,000,000 / 2,000,000 | 6,000,000 / 4,000,000 | 0 / 0 | 0 / 0 | 10,000,000 / 6,000,000 |
| Reminded / paid after | 1 / 0 | 1 / 0 | 0 / 0 | 0 / 0 | 2 / 0 |
| Overdue follow-ups, now | 0 | 1 | 0 | 0 | 1 |

Bola's June enquiry and qualification stay with Bayo. Bola's sale is Ada's.

### 13.6 A second case: the money moves with the buyer

The first dataset has no past money that moves, because Bola moved before paying anything. This is a company of its own (correction 3.3): reps Emeka and Zainab, one buyer, Tunde.

- Enquired 2 June, with Emeka. One sale by Emeka, dated 10 June: ₦6,000,000, in three instalments of 2,000,000 due 10 June, 10 July and 10 August.
- Paid 2,000,000 on 10 June. **Moved to Zainab on 5 July.** Paid 2,000,000 on 10 July.

Read twice: on 4 July, before the move, and on 31 July, after it.

| | Emeka, before | Emeka, after | Zainab, before | Zainab, after | Company, before | Company, after |
| --- | --- | --- | --- | --- | --- | --- |
| **June** enquiries | 1 | 1 | 0 | 0 | 1 | 1 |
| Purchases, value | 1, 6,000,000 | 1, 6,000,000 | 0 | 0 | 1, 6,000,000 | 1, 6,000,000 |
| Collected in June | 2,000,000 | **0** | 0 | **2,000,000** | 2,000,000 | 2,000,000 |
| Outstanding, 30 June | 6 − 2 = 4,000,000 | **0** | 0 | **4,000,000** | 4,000,000 | 4,000,000 |
| **July** enquiries, purchases | 0 | 0 | 0 | 0 | 0 | 0 |
| Collected in July | 0 | 0 | 0 | **2,000,000** | 0 | 2,000,000 |
| Outstanding, last day read | 4,000,000 (4 July) | 0 (31 July) | 0 | 6 − 4 = **2,000,000** (31 July) | 4,000,000 | 2,000,000 |
| Overdue, last day read | 0 | 0 | 0 | 0 | 0 | 0 |

The move changes no company figure. Company July goes from 0 to 2,000,000 because Tunde paid on 10 July.

### 13.7 Expected: sources, campaigns, baseline and AI

| Enquiries by source | June | July | 1–20 Aug |
| --- | --- | --- | --- |
| Facebook | 1 | 1 | 2 |
| Instagram | 1 | 0 | 0 |
| WhatsApp | 1 | 0 | 0 |
| Referral | 0 | 1 | 0 |
| Walk-in | 0 | 1 | 0 |
| Phone call | 0 | 1 | 0 |
| TikTok | 0 | 0 | 1 |
| X | 0 | 0 | 1 |
| Other or not known | 0 | 0 | 1 |
| Imported | 0 | 0 | 0 |
| **Total** | **3** | **4** | **5** |

Sales value by source: June, Facebook 10,000,000 and Imported 8,000,000. July, Instagram 7,000,000. August, Facebook 4,000,000.

| Campaign, whole life | Spent | Enquiries | Inspections completed | Sales | Per enquiry | Per inspection | Per sale |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Lekki Launch | 300,000 | 4 Amaka, Efe, Halima, Nkem | 3 I1, I3, I5 | 2 S1, S2 | **75,000** | **100,000** | **150,000** |
| Abuja Reels | 200,000 | 0 | 0 | 0 | No enquiries yet | No inspections yet | No sales yet |

**Baseline typed for May 2026:** enquiries 5, qualified 2, first contact 600 min, collected 4,000,000; the rest empty. June then reads: "2 fewer than May"; "The same as May"; "Faster by 4 h 40 min"; "₦1,000,000 more than May"; and nothing beside inspections or purchases.

**1–20 August against 1–20 July:** enquiries 2 more; qualified the same; booked 1 fewer; completed the same; purchases the same; collected ₦1,000,000 less; first contact faster by 19 h 40 min; outstanding ₦5,000,000 less; overdue ₦3,000,000 more.

**AI, 1–20 August:**

| | Used | Changed | Turned down | Not answered | Waiting | Total |
| --- | --- | --- | --- | --- | --- | --- |
| Receipt reading | 2 Bayo | 1 Ada | 0 | 0 | 0 | 3 |
| Drafted message | 1 Ada | 1 Ada | 1 Bayo | 1 (still `pending` in the database, past its date) | 1 | 5 |

## 14. Tests

| Rule | Test |
| --- | --- |
| Every figure in §13 | `tests/metrics/` `sales`, `collections`, `reps`, `sources`, `ai` and `baseline.test.ts`: the company and each rep, three ranges, exact. `datasetItself.test.ts` checks the made-up company itself |
| Rows add up to totals (§7) | Reps, platforms and campaigns against the company, every range |
| Equal to Collections and the sale pages (§6.1) | Each money figure against `GET /collections`; each sale against `salePosition`, on four dates |
| Two halves add up | 1–20 July + 21–31 July = July, for everything in §2.2 except averages, rates and reminders (a buyer reminded in both halves counts once) |
| `04` examples 1–8 (§6.2) | Collected and refunded by period |
| Imported buyers (§2.4) | An import raises no enquiry, on the dashboard and on Performance |
| Midnight in Lagos (§3) | Chike in June, Dami in July; again with the server in another time zone |
| Comparison periods (§3) | This month, 31 March, leap February, a year |
| Each row of §4.2 | One case each |
| Rates (§4.7) | 0, 19, 20 and 25 enquiries; rounding |
| First contact (§5) | One case per event that stops the clock, and per one that does not |
| Reminders (§6.5) | The same day, day 1, 14 and 15; two reminders; a reversal; marked not sent; not overdue |
| One currency (§6.6) | A record in another currency is an error |
| Cost (§7.2) | A zero count gives no cost |
| Whose an enquiry is (§7.3) | `tests/metrics/enquiryCredit.test.ts`: added then handed over, kept, Owner to A to B, no rep then an Owner then a rep, handed over in a later month, roles changed since |
| The money moves with the buyer (§13.6, correction 3.3) | `tests/metrics/collections.test.ts` "the money moves with the buyer…": both reps and the company, before and after, exact |
| A sale before its date (§6.1, correction 3.4) | S2 and S3 count as nothing on 30 June; the rest equal `salePosition` |
| Reminders still inside 14 days (§6.5, correction 3.5) | 1–20 August is not compared; the same period read on 2 September is |
| Undone the same day (§4.2, correction 3.6) | Lost the same day counts; back that day and qualified again later counts on the later day |
| The Dashboard's card (§2.4, correction 3.7) | Card = rows in the list it opens, for an Owner and for a rep, with an imported and a moved buyer |
| Rows a rep may not read (§8, correction 3.1) | Bayo's June enquiries are one row with no name, phone, plot, amount or link; the same for inspections and sales; the Owner sees them all |
| The line about moved money (§7.3, correction 3.2) | End-to-end, on Reps and on "My figures" |
| Rep scope (§8) | Every route: a rep asking for another person gets 404 and no company figure |
| Two organisations | Every route, with the second company present |
| Baseline (§9) | Empty is not 0; a measured month refused; a rep refused; the log has old and new; two people at once; the same key twice |
| AI (§10) | `pending` past its date is "Not answered" |
| Rows behind a figure (§11.3) | Row count = figure, for every figure that opens a list |
| Nothing is changed | A copy of payments, ledger, sales, accounts and buyers before and after every route is identical |
| No collection scan; query budgets (§12) | `explain` on every query; `tests/api/queryBudgets.test.ts` |
| Every key has its words (§2.1) | Frontend unit test |
| Screens (§11) | End-to-end on a phone and a desktop: every state, the largest amount, 30 reps, no sideways scroll |

## 15. The owner's answers (27 December 2026)

1. **A June payment reversed in July:** June's figure goes down ("as corrected", §6.3).
2. **A buyer who moves to another rep:** the money moves with them, past months included. Enquiries, qualified, inspections and sales stay with the rep who did them (§7.3, §8).
3. **Paid after a reminder:** 14 days (§6.5).
4. **No rate under 20 enquiries:** only the counts (§4.7).

Also accepted: "Other or not known" as the row's name, and the ordinary choices below.

**Ordinary choices made here, with reasons above:** the day an inspection counts (§4.3); same-day corrections (§4.2); Option A for rates (§4.6); nights count (§5); the median beside the average (§5); whole-life ad spend (§7.2); no percentages (§9.2); two charts (§11.2); no cache (§12.3).

**The owner's rules:** none was found wrong. One needed a detail: attribution has no separate "Unknown" value, so that row is "Other or not known" (§7.1).

## 16. Build order (vertical slices)

Each slice is API and tests, then the screen, then end-to-end, pushed when it passes.

| | Slice |
| --- | --- |
| 7.0 | The dataset and expected answers, committed before any code |
| 7.1 | The module, dates and comparisons; Sales counts; the dashboard moved onto the module, which fixes §2.4 |
| 7.2 | First contact |
| 7.3 | Collections: shared functions, past dates, refunds, reminders |
| 7.4 | The list behind each figure |
| 7.5 | Reps, and "My figures" |
| 7.6 | Sources, campaigns and cost |
| 7.7 | The baseline: collection, form, comparison, activity log |
| 7.8 | AI |
| 7.9 | Charts, the 5,000-buyer timing, indexes by `explain`, page speed |
| 7.10 | Phase 7 walkthrough, then verification |

## 17. The owner's corrections (27 December 2026)

| | Correction | Where |
| --- | --- | --- |
| 3.1 | The list behind a rep's figure never names a buyer they no longer have | §8, §11.3 |
| 3.2 | Say that the money moved | §7.3 |
| 3.3 | A second hand-calculated case, where past money moves | §13.6 |
| 3.4 | A sale counts only from its sale date | §6.1 |
| 3.5 | "Paid after a reminder" isn't compared while a reminder is inside its 14 days | §6.5 |
| 3.6 | "Undone the same day" means back to Enquiry or Contacted | §4.2 |
| 3.7 | The Dashboard's card and its list use the module's rule | §2.4 |

Each has its test in §14. **The hand-calculated answers of §13 were worked out again by a reviewer with a separate script, and match.** The tests copy §13 as it is. If the code disagrees with it, the code is wrong until shown otherwise by hand.

## 18. Decided while building

Ordinary choices, each with its reason. None changes what the owner approved.

| Choice | Why |
| --- | --- |
| Slices 1 and 2 were built together, and the lists behind the sales figures came with them | Correction 3.7 needs the Dashboard's card to open the figure's own list |
| A figure is the number, or the sum, of the records behind it | The list then has as many rows as the figure says, always |
| Inspections of a removed buyer aren't counted | The buyer's enquiry isn't either (§4.1) |
| Imported buyers are left out of every step of the rate, not only purchases | An imported buyer was never an enquiry here, so no step may count them |
| A rep's own clock starts at the enquiry when the first contact came before the buyer was given to anyone | The rep answered before the record said the buyer was theirs; a negative time means nothing |
| An enquiry that can't be timed belongs to the first person who had the buyer, an Owner included | It is part of first contact, whose rule the owner's answer on enquiries (§7.3) leaves alone |
| No index for the role changes | Tried with 21,600 sign-ins in the log: the lookup took 23 ms without one and under 1 ms with one, and the pages' times did not change by more than the runs differ |
| "Last 3 months" is this month and the two before it, up to today | Whole months can be compared with a baseline later |
| Lists go by page number | A cursor would carry the id of a buyer the rep may not see |
| "Overdue at that moment" for a reminder means when that day began, before any payment dated that day | A payment has a date and no time |
| When the period ends today, outstanding and overdue come from the sales' own accounts, by Collections' rule; the comparison uses the ledger for the earlier day | Today's figure equals Collections by construction, and tests compare both with the ledger |
| Sales, their books and pending payments are read once for all the figures that use them | 16 round trips became 14 |
| The Reps table has no comparisons; a person's name opens their own Sales section | They are compared with their own earlier figures there, never with the row above |
| "No rep" is the last row, whatever its place in the alphabet | It isn't a person |
| A buyer from an imported file stays "Imported", with no campaign, even if a campaign is recorded for them later | The file brought them. They have no enquiry, so counting their sale would make a campaign's cost per sale look better than it was |
| Sources and campaigns show collected money beside sales value | What came in, by where the buyer came from; both add up to the company's |
| A removed campaign keeps its rows while it has any enquiry, marked "Removed" | Otherwise the columns wouldn't add up, and money spent would vanish |
| A cost is rounded to the nearest whole naira | §7.2 |
| The dates' line on Reps and Sources names the dates only | Nothing on them is compared |
| The activity log's name is `metric_baseline.saved` | Every action there is written `thing.verb` |
| Money typed in a currency the company has since left is treated as not known | The currency can still change before the first sale; comparing the two would be a wrong total |
| The walkthrough reset removes only figures typed for a QA person, and months left with no figure | The reset touches only QA records. A company's own typed figures aren't marked QA, so they stay |
| The charts leave out a month the company wasn't here for from its first day, and show from two months on | The rule for a typed month (§9.1): a part month would read as a bad one, and could be a second answer beside a typed figure |
| Large amounts are shortened on a bar (₦12.3m); the bar opens that month, with the exact figure | Six exact amounts don't fit across a phone |
| No hidden table beside a chart (§11.2 planned one) | Each bar is a link read out with its month and exact figure. A hidden table would say everything twice |
| "No one answered" is a sentence under the people, not a row | A row would have three empty cells |
| The database finds each buyer's first contact | A buyer can have hundreds of messages; loading them all to use one made a year slow |
| One time-zone formatter is kept per zone (`utils/zonedTime.ts`) | Making one costs far more than using it. It was the largest part of Collections' time, and the whole app gains |
| The whole company's figures don't look up whose each record is | Nobody asks. A rep's own figures, and Reps, still do |
