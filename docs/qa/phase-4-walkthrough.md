**File: `docs/qa/phase-4-walkthrough.md`**

# Phase 4 walkthrough

A real user's run through Phase 4 (sales and schedules, payments recorded, verified, rejected, corrected, reversed and refunded, money held on a buyer, the "as of" view, receipts, collections and the two downloads). The Owner/Admin, both sales reps and another company each take part, on a phone (390×844, slow 3G) and a desktop (1280×800). Scenarios 34–48 are in `e2e/walkthrough/phase-4.spec.ts` (44–48, added on 6 December 2026, finish the money steps: a plan change, a re-match, partial reversals, partial refunds and moving money between instalments); screenshots are in `screenshots/phase-4/`.

**The money rule.** Every money scenario makes its own QA estate ("QA Money <screen> <run>", plots M-1 to M-10 at ₦10,000,000, the plan "QA 4 months": ₦2,000,000 deposit, then 4 × ₦2,000,000 monthly), its own QA buyers, sales and payments. Scenarios 44–48 each set up their own QA estate ("QA Money <Plan|Rematch|Reverse|Refund|Move> <screen> <run>", plots Q-1 and up at ₦10,000,000, the plans "QA 4 months" and "QA 3 months": ₦2,000,000 deposit, then the rest in 3 equal monthly instalments). The seeded sales and payments (RUNBOOK §5, references `SEED-…`) are only read: no step records on, confirms, rejects, reverses, refunds, matches or re-allocates them, and none changes or cancels a seeded sale. The design shots open the record-a-sale and refund forms on seeded buyers and leave without saving.

## 13–14 December 2026

Phases 1–5 were rerun on the 5b build. In this phase's generated results, the development phone pass shows 45.5 and 48.2 failed, and the rest of scenarios 45 and 48 were not run. Both failures happened while the remote test database stalled, and were accepted under the owner's decision B. The server-log evidence and where each step passed on the same build are in [phase-5-walkthrough.md](phase-5-walkthrough.md#accepted-failures-final-passes). The production pass ran all 123 steps on both devices, and all passed.

## UI-M Part 2 verification (7 December 2026)

After UI-M Part 2, `npm run walkthrough` with its reset ran phases 1–4 four times against `estapath-test`: the Docker development stack, then the production stack (`WALKTHROUGH_MODE=production`), each on a phone (390×844, slow 3G) and a desktop (1280×800). The app code is frontend 104a51e and backend 10bd542. Phase 4 now has scenario 49 (UI-M Part 2, 15 steps), so it has 123 steps. The counts come from the `walkthrough-results/*.json` files.

| Phase | Mode | Device | Steps | Passed | Failed | Slowest step |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | Development | Phone | 127 | 127 | 0 | 2.2, sign in unverified: 44.4 s |
| 2 | Development | Phone | 76 | 76 | 0 | 14.1, sign in: 19.4 s |
| 3 | Development | Phone | 113 | 113 | 0 | 25.1, three sign-ins: 30.4 s |
| 4 | Development | Phone | 123 | 123 | 0 | 36.2, a back-dated sale and its deposit: 81.7 s |
| 1 | Development | Desktop | 127 | 127 | 0 | 1b.1, waits for a code to pass 10 minutes: 258.6 s |
| 2 | Development | Desktop | 76 | 76 | 0 | 17.2, archive an estate: 6.5 s |
| 3 | Development | Desktop | 113 | 113 | 0 | 30.1, a buyer and two notes: 10.1 s |
| 4 | Development | Desktop | 123 | 123 | 0 | 36.2: 68.9 s |
| 1 | Production | Phone | 127 | 127 | 0 | 2.2: 44.8 s |
| 2 | Production | Phone | 76 | 76 | 0 | 14.1: 19.5 s |
| 3 | Production | Phone | 113 | 113 | 0 | 25.1: 30.2 s |
| 4 | Production | Phone | 123 | 123 | 0 | 36.2: 82.9 s |
| 1 | Production | Desktop | 127 | 127 | 0 | 1b.1 (the 10-minute wait): 254.1 s |
| 2 | Production | Desktop | 76 | 76 | 0 | 17.2: 6.5 s |
| 3 | Production | Desktop | 113 | 113 | 0 | 30.1: 11.4 s |
| 4 | Production | Desktop | 123 | 123 | 0 | 36.2: 70.0 s |

In total, 1,756 steps passed and none failed.

**Failures found on the way.** All three were walkthrough steps that needed updating for UI-M; none was an app bug. After each fix, the affected phase ran again:

- **Phase 1, 4.2.** The step clicked "Forgot password?" on the email step. With step-by-step sign-in, the link is on the password step. The step now enters the email and presses Continue first (fe 13975c1).
- **Phase 1, 8.1–8.3.** Keyboard-only sign-in pressed Tab from Email to Password. It now presses Enter on Email, checks that focus moves to Password, then signs in. 8.2 and 8.3 only failed because nobody was signed in (fe 27db48a).
- **Phase 4, 49.3 (phone, once in a full run).** The step went back to the top while the wheel was still scrolling smoothly. The scroll carried the page 49 px down again, so the FAB rightly stayed collapsed. This was reproduced on purpose. The step now waits for the scroll to stop first (fe 6881453).

In production mode, phases 2–4 come from one full pass from the reset. Phase 1 comes from its rerun with the last fix. The development pass ran in full, from the reset, after every fix.

**The seeded money is unchanged.** The read-only snapshot script was run before Part 2's runs and again after all of them (the design shots, e2e and both walkthrough passes). The two outputs were byte-for-byte identical, with the overall digest `d5698646c2c58b07`. No ledger entry on a seeded sale came from a payment that isn't seeded.

## Phase 4 final verification (6 December 2026)

`npm run walkthrough`, with its reset, ran phases 1–4 four times against `estapath-test` on the final build (frontend 108c2ba, backend 5b3aa8a): the Docker development stack, then the Docker production stack (`WALKTHROUGH_MODE=production`), each on a phone (390×844, slow 3G) and a desktop (1280×800). Each pass started from the reset. The counts are taken from the `walkthrough-results/*.json` files, not the console.

| Phase | Mode | Device | Steps | Passed | Failed | Slowest step |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | Development | Phone | 127 | 127 | 0 | 2.2, sign in unverified: 45.2 s |
| 2 | Development | Phone | 76 | 76 | 0 | 15.1, sign in: 18.5 s |
| 3 | Development | Phone | 113 | 113 | 0 | 25.1, three sign-ins: 32.6 s |
| 4 | Development | Phone | 108 | 108 | 0 | 36.2, a back-dated sale and its deposit: 94.9 s |
| 1 | Development | Desktop | 127 | 127 | 0 | 1b.1, waits for a code to pass 10 minutes: 193.3 s |
| 2 | Development | Desktop | 76 | 76 | 0 | 15.4, cross-company attack: 7.1 s |
| 3 | Development | Desktop | 113 | 113 | 0 | 30.1, a buyer and two notes: 12.2 s |
| 4 | Development | Desktop | 108 | 108 | 0 | 36.2: 75.4 s |
| 1 | Production | Phone | 127 | 127 | 0 | 2.2: 44.8 s |
| 2 | Production | Phone | 76 | 76 | 0 | 14.1, sign in: 18.6 s |
| 3 | Production | Phone | 113 | 113 | 0 | 25.1: 28.4 s |
| 4 | Production | Phone | 108 | 108 | 0 | 36.2: 88.6 s |
| 1 | Production | Desktop | 127 | 127 | 0 | 1b.1 (the 10-minute wait): 250.1 s |
| 2 | Production | Desktop | 76 | 76 | 0 | 15.4: 6.1 s |
| 3 | Production | Desktop | 113 | 113 | 0 | 30.1: 11.2 s |
| 4 | Production | Desktop | 108 | 108 | 0 | 36.2: 68.4 s |

In total, 1,696 steps passed and none failed. Step 1b.1 waits on purpose until a code is older than 10 minutes. Step 36.2 sets up a sale on a past day and confirms its deposit, which takes several money writes against a database about 250 ms away.

**The seeded money is unchanged.** Before the first pass, a read-only script took a snapshot of the seeded money: the 7 seeded buyers, and for their 6 sales, the sale accounts, 66 instalments, 6 schedule versions, 11 `SEED-` payments, their states, 22 payment events and 24 ledger entries. It recorded counts and a digest of every document, with timestamps included. The script also counts any ledger entry on a seeded sale that comes from a payment that isn't seeded. After all four passes, the same script's output was byte-for-byte identical to the snapshot (`cmp`): same digests, and 0 such entries. Only QA records changed.

**Failures found on the way, each fixed and followed by a full rerun.** The first full run on this build's predecessor failed a few steps. Each was traced to its cause and fixed (see "Bugs found", 6 December, Phase 4 final verification). The four passes above then ran again in full on the final build.

## Money figures checked

Each figure on the screen was checked against a value worked out by hand. Desktop and phone showed the same figures.

| Scenario | What was done | Expected (by hand) | Shown |
| --- | --- | --- | --- |
| 34 Enquiry → Fully paid | Sale on ₦10,000,000; ₦2,000,000 deposit confirmed | On track, paid ₦2,000,000, balance ₦8,000,000 | ✅ same |
| 34 | ₦8,000,000 confirmed | Fully paid, paid ₦10,000,000, balance ₦0; buyer Fully paid | ✅ same |
| 35 A part payment | ₦1,500,000 confirmed | On track, paid ₦1,500,000, balance ₦8,500,000; deposit Part paid | ✅ same |
| 35 A overpayment | ₦9,000,000 more confirmed | Fully paid, paid ₦10,000,000, balance ₦0, credit ₦500,000 | ✅ same |
| 35 A refund | ₦500,000 credit refunded | Fully paid, no credit; payment Partly refunded | ✅ same |
| 35 B reversal | ₦2,000,000 confirmed, then reversed in full | On track, paid ₦0, balance ₦10,000,000 | ✅ same |
| 35 C reject → correct | ₦2,000,000 rejected, then corrected to confirmed | Paid ₦0 after the rejection; ₦2,000,000 and balance ₦8,000,000 after the correction | ✅ same |
| 35 C cancel + refund | Sale cancelled; ₦2,000,000 refunded from instalments | Refund offered ₦2,000,000; afterwards nothing left to refund, paid ₦0 | ✅ same |
| 35 D overdue | Sold 3 months ago, instalments from 2 months ago, nothing paid | Deposit + 2 instalments overdue = ₦6,000,000 | ✅ same; on Collections and the dashboard |
| 35 D pending | ₦1,000,000 recorded, not yet verified | Still listed on Collections (₦1,000,000 doesn't cover ₦6,000,000, Q39), with "₦1,000,000 waiting to be verified" | ✅ same |
| 35 D confirmed | The ₦1,000,000 confirmed | Overdue, paid ₦1,000,000, balance ₦9,000,000, overdue ₦5,000,000 | ✅ same |
| 35 E held money | ₦1,000,000 with no buyer, matched to a buyer only, confirmed; then a sale recorded | Held on the buyer ₦1,000,000; the sale form offers it (ticked); paid ₦1,000,000, balance ₦9,000,000 | ✅ same |
| 36 as of | Sold 50 days ago, first instalment 20 days ago; deposit paid that day; ₦2,000,000 paid 35 days after the sale, rejected, then corrected today | Day +10: corrected paid ₦2,000,000 / balance ₦8,000,000 / overdue ₦0; as recorded paid ₦0 / ₦10,000,000 / overdue ₦2,000,000 | ✅ same |
| 36 | | Day +40: corrected ₦4,000,000 / ₦6,000,000 / ₦0; as recorded ₦0 / ₦10,000,000 / ₦4,000,000 | ✅ same |
| 36 | | Yesterday: corrected ₦4,000,000 / ₦6,000,000 / ₦0; as recorded ₦0 / ₦10,000,000 / ₦4,000,000 | ✅ same |
| 37 two browsers | Confirm and reject the same payment at the same moment; then confirm on both | One wins each time, the other is told "This payment already has a verification outcome"; the sale counts ₦2,000,000 once | ✅ same |
| 41 seeded (read only) | Bola Adebayo | On track, paid ₦5,375,000, balance ₦9,625,000, overdue ₦0 | ✅ same |
| 41 | Emeka Nwachukwu | On track, paid ₦5,000,000, balance ₦10,000,000, next due ₦375,000 | ✅ same |
| 41 | Sola Martins (instalments from 5 Oct; 3 due before 6 Dec) | Overdue ₦2,625,000, paid ₦4,500,000, balance ₦10,500,000; on Collections with ₦500,000 waiting (not covering it) and rep Ngozi Eze; the same in the sales download | ✅ same |
| 41 | Kunle Adeyemi | Fully paid, paid ₦15,000,000, credit ₦500,000 | ✅ same |
| 41 | Grace Okon | Fully paid, ₦18,500,000 | ✅ same |
| 41 | Musa Danjuma | Cancelled, paid ₦0 (refunded), nothing overdue | ✅ same (after bug 1's fix) |
| 44 plan change | Sale ₦10,000,000 on QA 4 months; ₦3,000,000 confirmed | On track, paid ₦3,000,000, balance ₦7,000,000; deposit paid, instalment 1 ₦1,000,000 of ₦2,000,000 | ✅ same |
| 44 | Price changed to ₦13,000,000 on QA 3 months, first new instalment in 2 months, with a reason | Kept: deposit ₦2,000,000 and instalment 1 ₦2,000,000 (they have money on them) = ₦4,000,000. New: ₦13,000,000 − ₦4,000,000 = ₦9,000,000, no new deposit (the deposit is kept), 3 × ₦3,000,000 (instalments 2–4). Total ₦13,000,000; paid ₦3,000,000, balance ₦10,000,000 | ✅ same, in the preview and after saving; timeline "Plan changed: price ₦10,000,000 → ₦13,000,000", "Terms: QA 4 months → QA 3 months" and the reason |
| 44 | ₦10,500,000 more confirmed | ₦13,500,000 against ₦13,000,000: Fully paid, paid ₦13,000,000, balance ₦0, credit ₦500,000 | ✅ same |
| 44 | Price changed to ₦14,000,000 on QA 4 months, with a reason | Kept: all 5 instalments (₦13,000,000). New: ₦1,000,000 as 4 × ₦250,000 (instalments 5–8). The ₦500,000 credit pays instalments 5 and 6. Paid ₦13,500,000, balance ₦500,000, no credit, On track | ✅ same; timeline "₦13,000,000 → ₦14,000,000", "Terms: QA 3 months → QA 4 months" |
| 45 re-match | Two buyers, each a ₦10,000,000 sale; ₦2,000,000 confirmed on the wrong buyer's sale | Wrong: paid ₦2,000,000, balance ₦8,000,000. Right: paid ₦0, balance ₦10,000,000 | ✅ same |
| 45 | Tunde (sales rep) tries to move it | No Move action on his screen; the API answers 403; nothing moves (wrong still ₦2,000,000 paid) | ✅ same |
| 45 | The owner moves it to the right buyer's sale, with a reason | "Payment moved."; wrong: paid ₦0, balance ₦10,000,000; right: paid ₦2,000,000, balance ₦8,000,000; the history shows the new match and the reason | ✅ same |
| 46 partial reversal | ₦4,000,000 confirmed | Paid ₦4,000,000, balance ₦6,000,000 | ✅ same |
| 46 | ₦1,500,000 of it reversed, with a reason | Partly reversed; paid ₦4,000,000 − ₦1,500,000 = ₦2,500,000, balance ₦7,500,000 | ✅ same |
| 46 | The rest reversed | The form offers "Up to ₦2,500,000." (filled in); Reversed; paid ₦0, balance ₦10,000,000; no Reverse action left | ✅ same |
| 47 partial refunds | ₦4,000,000 confirmed | Paid ₦4,000,000, balance ₦6,000,000 | ✅ same |
| 47 | ₦1,000,000 refunded (no credit, so from instalments) | Partly refunded; paid ₦3,000,000, balance ₦7,000,000 | ✅ same |
| 47 | ₦1,500,000 more refunded | Paid ₦4,000,000 − ₦2,500,000 = ₦1,500,000, balance ₦8,500,000 | ✅ same |
| 47 | A third refund of ₦2,000,000 (₦1,500,000 left) | Refused: "That is more than can be refunded from this payment."; the form says "Up to ₦1,500,000 in all."; still two refunds, paid ₦1,500,000, balance ₦8,500,000 | ✅ same |
| 48 move money (Q28) | ₦3,000,000 confirmed | Deposit ₦2,000,000 paid; instalment 1 ₦1,000,000 of ₦2,000,000; paid ₦3,000,000, balance ₦7,000,000 | ✅ same |
| 48 | Move ₦1,500,000 from the deposit to instalment 1 | Refused: instalment 1 owes only ₦1,000,000 ("That is more than the second instalment still owes.") | ✅ same |
| 48 | Move ₦500,000, with a reason | Deposit ₦1,500,000 of ₦2,000,000; instalment 1 ₦1,500,000 of ₦2,000,000; paid ₦3,000,000 and balance ₦7,000,000 unchanged; timeline "₦500,000 moved from deposit to instalment 1" and the reason | ✅ same |
| 48 | Tunde (sales rep) tries it through the API | 403; nothing moves | ✅ same |

## Request times of the new screens

Scenario 43 records every API call a screen makes as it opens, as the browser saw it (final run of 6 December 2026, on the committed build). The test database is Atlas in us-east-1; from this machine each query took about 250–350 ms that night, and the API's log shows the time is the number of round trips, not the work: confirming a payment is 41 queries, saving a sale 28. In the same region as the database each query is about a millisecond. The phone figures include slow 3G (400 ms latency, 400 kbps).

| Screen | Desktop | Phone, slow 3G |
| --- | --- | --- |
| Collections | GET /collections 1.9 s (with GET /dashboard 2.3 s) | 2.0 s (dashboard 2.3 s) |
| Payments, To verify | GET /payments 1.5 s; each receipt thumbnail 0.5 s | 2.0 s; thumbnails 0.6–0.7 s |
| A sale | GET /sales/:id 1.3 s; its payments 1.9 s | 1.4 s; payments 2.0 s |
| Record a payment | POST /payments 5.9 s | 6.0 s |
| Reject a payment | POST /payments/:id/reject 5.7 s | 6.2 s |
| A sale as of a past day | GET /sales/:id/position 2.0 s | 2.1 s |
| Home with the collections figures | GET /dashboard 2.5 s | 2.2 s |

Saving a sale took 7–10 s and confirming a payment 9–12 s in the API's log. The browser gives up after 15 s ("Service temporarily unavailable" with Try again), and twice that night it did: once saving a sale and once confirming. Each time the app showed the message as designed, nothing was half-saved (the payment stayed Waiting to be verified), and the step passed when run again. See question 1. Since the final verification, money writes wait up to 30 s, so this no longer happens at these speeds; other requests still stop at 15 s.

## Results

<!-- results:start -->
_Generated by `npm run walkthrough` on 2026-12-25 03:33 UTC._

### Phone (390×844, slow 3G)

123 steps: 123 passed, 0 failed, 0 with no screen.

#### 34. A buyer from Enquiry to Fully paid: stages by hand, then the sale and payments move them

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 34.1 | Sign in as the Demo Estates owner | Dashboard greets Adaeze | As expected. | ✅ pass |
| 34.2 | Set up this run's QA estate: 10 plots at ₦10,000,000 and the plan QA 4 months (as Phase 2 does through the screens) | The estate, its units and its plan exist | QA Money phone my2e4dp1: M-1 to M-10, plan QA 4 months. | ✅ pass |
| 34.3 | Add the buyer | Enquiry | As expected. | ✅ pass |
| 34.4 | Move by hand: Contacted, Qualified, Negotiation | Each stage in the header; Purchased and later are not offered (Q32) | As expected. | ✅ pass |
| 34.5 | Record the sale: the schedule first, then save | Deposit ₦2,000,000 and 4 × ₦2,000,000, total ₦10,000,000; the buyer is Purchased | As expected. | ✅ pass |
| 34.6 | Record and confirm the deposit, ₦2,000,000 | Paid ₦2,000,000, balance ₦8,000,000; the buyer is Paying instalments | On track, Paid ₦2,000,000, Balance ₦8,000,000 | ✅ pass |
| 34.7 | Record and confirm the rest, ₦8,000,000 | Paid ₦10,000,000, balance ₦0, Fully paid; the buyer is Fully paid | Fully paid, Paid ₦10,000,000, Balance ₦0 | ✅ pass |

[Screenshot 34.5](screenshots/phase-4/phone/34-purchased.webp) · [Screenshot 34.7](screenshots/phase-4/phone/34-fully-paid.webp)

#### 35. Every money case through the screens, each figure checked against a hand calculation

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 35.1 | Sign in as the owner | Dashboard | As expected. | ✅ pass |
| 35.2 | A. Part payment: ₦1,500,000 confirmed | Paid ₦1,500,000, balance ₦8,500,000; the deposit part paid | On track, Paid ₦1,500,000, Balance ₦8,500,000 | ✅ pass |
| 35.3 | A. Overpayment: ₦9,000,000 confirmed | Paid ₦10,000,000, balance ₦0, credit ₦500,000, Fully paid | Fully paid, Paid ₦10,000,000, Balance ₦0, Credit ₦500,000 | ✅ pass |
| 35.4 | A. Refund the ₦500,000 credit (from credit only) | The refund is recorded with its payout; the sale has no credit left and is still fully paid | Fully paid, Paid ₦10,000,000, Balance ₦0 | ✅ pass |
| 35.5 | B. ₦2,000,000 confirmed, then reversed in full | Payment Reversed; the sale owes it again: paid ₦0, balance ₦10,000,000 | On track, Paid ₦0, Balance ₦10,000,000 | ✅ pass |
| 35.6 | C. ₦2,000,000 rejected with a reason | Rejected; the sale is unchanged: paid ₦0 | On track, Paid ₦0, Balance ₦10,000,000 | ✅ pass |
| 35.7 | C. Corrected to confirmed with a reason | Confirmed; both decisions in the history; paid ₦2,000,000, balance ₦8,000,000 | On track, Paid ₦2,000,000, Balance ₦8,000,000 | ✅ pass |
| 35.8 | C. Cancel the sale, then refund the ₦2,000,000 from instalments | Cancelled; the refund step offers ₦2,000,000; afterwards nothing is left to refund | As expected. | ✅ pass |
| 35.9 | D. A sale from 2026-09-25, instalments from 2026-10-25, nothing paid | Overdue ₦6,000,000 (deposit and 2 instalments); on Collections and the dashboard | As expected. | ✅ pass |
| 35.10 | D. ₦1,000,000 recorded (waiting) | Collections still lists it, with ₦1,000,000 waiting to be verified beside it (Q39: not enough to cover) | As expected. | ✅ pass |
| 35.11 | D. Confirm the ₦1,000,000 | Paid ₦1,000,000, overdue ₦5,000,000 | Overdue, Paid ₦1,000,000, Balance ₦9,000,000, Overdue ₦5,000,000 | ✅ pass |
| 35.12 | E. ₦1,000,000 with no buyer | It waits in Unmatched | As expected. | ✅ pass |
| 35.13 | E. Match it to the buyer, no sale, and confirm | Held on the buyer: ₦1,000,000 | As expected. | ✅ pass |
| 35.14 | E. Record a sale for that buyer: the held money is offered and applied | Paid ₦1,000,000 (on the deposit), balance ₦9,000,000 | On track, Paid ₦1,000,000, Balance ₦9,000,000 | ✅ pass |

[Screenshot 35.4](screenshots/phase-4/phone/35-case-a.webp) · [Screenshot 35.11](screenshots/phase-4/phone/35-case-d.webp)

#### 36. A sale on three past days, as corrected since and as recorded then

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 36.1 | Sign in as the owner | Dashboard | As expected. | ✅ pass |
| 36.2 | A sale from 2026-11-05 (instalments from 2026-12-05); the deposit paid on 2026-11-05; ₦2,000,000 paid on 2026-12-10 rejected, then corrected to confirmed | Today: paid ₦4,000,000, balance ₦6,000,000, nothing overdue | On track, Paid ₦4,000,000, Balance ₦6,000,000, Overdue ₦0 | ✅ pass |
| 36.3 | On 2026-11-15, as corrected since | Paid ₦2,000,000, balance ₦8,000,000, overdue ₦0 | 2026-11-15, as corrected since: paid ₦2,000,000, balance ₦8,000,000, overdue ₦0 | ✅ pass |
| 36.4 | On 2026-11-15, as recorded then | Paid ₦0, balance ₦10,000,000, overdue ₦2,000,000 | 2026-11-15, as recorded then: paid ₦0, balance ₦10,000,000, overdue ₦2,000,000 | ✅ pass |
| 36.5 | On 2026-12-15, as corrected since | Paid ₦4,000,000, balance ₦6,000,000, overdue ₦0 | 2026-12-15, as corrected since: paid ₦4,000,000, balance ₦6,000,000, overdue ₦0 | ✅ pass |
| 36.6 | On 2026-12-15, as recorded then | Paid ₦0, balance ₦10,000,000, overdue ₦4,000,000 | 2026-12-15, as recorded then: paid ₦0, balance ₦10,000,000, overdue ₦4,000,000 | ✅ pass |
| 36.7 | On 2026-12-24, as corrected since | Paid ₦4,000,000, balance ₦6,000,000, overdue ₦0 | 2026-12-24, as corrected since: paid ₦4,000,000, balance ₦6,000,000, overdue ₦0 | ✅ pass |
| 36.8 | On 2026-12-24, as recorded then | Paid ₦0, balance ₦10,000,000, overdue ₦4,000,000 | 2026-12-24, as recorded then: paid ₦0, balance ₦10,000,000, overdue ₦4,000,000 | ✅ pass |
| 36.9 | Back to today | The past view closes | As expected. | ✅ pass |

[Screenshot 36.8](screenshots/phase-4/phone/36-as-of.webp)

#### 37. Two browsers confirm and reject the same payment at the same moment

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 37.1 | Sign the owner in on two browsers | Two dashboards | As expected. | ✅ pass |
| 37.2 | Confirm on one, reject on the other, at once | Exactly one decision stands; the other browser is told it was decided elsewhere | First: won; second: lost: This payment already has a verification outcome. Reload to see it.; both now show Confirmed. | ✅ pass |
| 37.3 | Confirm on both at once | One confirmation; the other is told it is already confirmed | First: won; second: lost: This payment already has a verification outcome. Reload to see it.; both now show Confirmed. | ✅ pass |
| 37.4 | The sale counts only what was confirmed | Paid matches the confirmed payments: each ₦2,000,000 | Confirmed ₦4,000,000, paid ₦4,000,000. | ✅ pass |

#### 38. Receipts: upload, view, duplicate warning, another company's address, a file that isn't an image

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 38.1 | Sign in the owner and the Second Homes owner | Dashboards | As expected. | ✅ pass |
| 38.2 | Record ₦2,000,000 with a photo of the receipt | Receipt added; shown on the form, then on the payment page | As expected. | ✅ pass |
| 38.3 | Add the same receipt to another payment | A warning names the first payment; once saved, both are flagged as possible duplicates | As expected. | ✅ pass |
| 38.4 | Choose a file that isn't an image (a PDF named .png) | Refused: A receipt must be a photo or screenshot (JPEG, PNG or WebP). | As expected. | ✅ pass |
| 38.5 | Second Homes types the payment's address | Payment not found.; no receipt shown | As expected. | ✅ pass |
| 38.6 | Attack: Second Homes asks for the receipt file by its id | 404, no bytes | Status 404. | ✅ pass |

[Screenshot 38.2](screenshots/phase-4/phone/38-receipt.webp)

#### 39. Record payments (Tunde), no payment permissions (Ngozi), and the Owner/Admin-only steps

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 39.1 | Sign in Tunde and Ngozi | Dashboards | As expected. | ✅ pass |
| 39.2 | Tunde (record payments) records money with no buyer | Saved, waiting; he sees no Confirm or Reject | As expected. | ✅ pass |
| 39.3 | Tunde opens the reverse and refund pages by address | No access to either | As expected. | ✅ pass |
| 39.4 | Attack: Tunde confirms, reverses, refunds and records a sale through the API | 403 for each | Status codes: 403, 403, 403. | ✅ pass |
| 39.5 | Ngozi (no payment permissions) has no Payments menu, and the page says so | No menu item; Your role doesn't include payments. | As expected. | ✅ pass |
| 39.6 | Ngozi opens Collections | Her own buyers only: the seeded Sola Martins is overdue; no downloads | As expected. | ✅ pass |
| 39.7 | Tunde opens a QA sale by address (not his buyer) | Sale not found. | As expected. | ✅ pass |

#### 40. Another company's money, operators, unknown keys, script in fields, replayed keys

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 40.1 | Sign in the Demo owner and the Second Homes owner | Dashboards | As expected. | ✅ pass |
| 40.2 | Second Homes types a Demo sale's address | Sale not found. | As expected. | ✅ pass |
| 40.3 | Attack: Second Homes calls the money APIs with Demo ids | 404 for every read and write | Status codes: 404, 404, 404, 404, 404, 404, 404. | ✅ pass |
| 40.4 | Attack: operators and unknown keys in money requests | 400 for each; nothing recorded | Status codes: 400, 400, 400, 400, 400, 400, 400, 400. | ✅ pass |
| 40.5 | A replayed Idempotency-Key returns the first payment, not a second one | Same payment id; one payment saved | Both answers name 6b2ddaa5f2ca27e8168de8c0. | ✅ pass |
| 40.6 | Script typed as a reference and a sender's name | Shown as plain text on the payment and in the queue; no script runs | As expected. | ✅ pass |
| 40.7 | A negative or empty amount in the form | Please enter the amount as a number above zero | As expected. | ✅ pass |

#### 41. The seeded sales and payments (spec §11) show the figures worked out by hand; read only

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 41.1 | Sign in as the owner | Dashboard | First instalments due: Bola Adebayo 2026-12-24; Emeka Nwachukwu 2026-12-19; Sola Martins 2026-10-14. | ✅ pass |
| 41.2 | Bola Adebayo: Deposit, and a payment rejected then corrected | On track; Paid ₦5,375,000, Balance ₦9,625,000, Overdue ₦0 | On track, Paid ₦5,375,000, Balance ₦9,625,000, Overdue ₦0 | ✅ pass |
| 41.3 | Emeka Nwachukwu: Partly paid: ₦5,000,000 on the deposit and instalment 1 | Overdue; Paid ₦5,000,000, Balance ₦10,000,000, Overdue ₦375,000, Next due ₦875,000 | Overdue, Paid ₦5,000,000, Balance ₦10,000,000, Overdue ₦375,000, Next due ₦875,000 | ✅ pass |
| 41.4 | Sola Martins: Overdue: 3 instalments of ₦875,000; one payment reversed | Overdue; Paid ₦4,500,000, Balance ₦10,500,000, Overdue ₦2,625,000 | Overdue, Paid ₦4,500,000, Balance ₦10,500,000, Overdue ₦2,625,000 | ✅ pass |
| 41.5 | Kunle Adeyemi: Overpaid: ₦15,500,000 on ₦15,000,000 | Fully paid; Paid ₦15,000,000, Balance ₦0, Credit ₦500,000 | Fully paid, Paid ₦15,000,000, Balance ₦0, Credit ₦500,000 | ✅ pass |
| 41.6 | Grace Okon: Fully paid outright | Fully paid; Paid ₦18,500,000, Balance ₦0 | Fully paid, Paid ₦18,500,000, Balance ₦0 | ✅ pass |
| 41.7 | Musa Danjuma: Cancelled; the deposit refunded | Cancelled; Paid ₦0 | Cancelled, Paid ₦0 | ✅ pass |
| 41.8 | Sola Martins' payments | Confirmed deposit, a reversed payment, and ₦500,000 with a receipt waiting to be verified | As expected. | ✅ pass |
| 41.9 | Rita Ugo: money held with no sale | No sale; recording one offers her ₦1,000,000 (Q23); the form is left without saving | As expected. | ✅ pass |
| 41.10 | Payments: the seeded unmatched money and the waiting receipt | Unmatched lists ₦250,000 from J. Okoro; To verify lists Sola's ₦500,000 | As expected. | ✅ pass |
| 41.11 | Collections lists Sola Martins, not covered by the smaller pending payment (Q39) | ₦2,625,000 overdue, ₦500,000 waiting beside it, rep Ngozi Eze | As expected. | ✅ pass |
| 41.12 | Download payments and sales with balances | Both files; the seeded payments by reference; Sola's sale with its overdue figure | As expected. | ✅ pass |

[Screenshot 41.8](screenshots/phase-4/phone/41-seeded-overdue.webp) · [Screenshot 41.11](screenshots/phase-4/phone/41-collections.webp)

#### 42. Accessibility of the Phase 4 screens

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 42.1 | Sign in as the owner | Dashboard | As expected. | ✅ pass |
| 42.2 | Payments (To verify): labels, button names, visible focus | Every field labelled, every button named, focus visible on everything reachable with Tab | As expected. | ✅ pass |
| 42.3 | Record a payment: labels, button names, visible focus | Every field labelled, every button named, focus visible on everything reachable with Tab | As expected. | ✅ pass |
| 42.4 | A payment with the reject form open: labels, button names, visible focus | Every field labelled, every button named, focus visible on everything reachable with Tab | As expected. | ✅ pass |
| 42.5 | A sale's page: labels, button names, visible focus | Every field labelled, every button named, focus visible on everything reachable with Tab | As expected. | ✅ pass |
| 42.6 | Refund money: labels, button names, visible focus | Every field labelled, every button named, focus visible on everything reachable with Tab | As expected. | ✅ pass |
| 42.7 | Collections: labels, button names, visible focus | Every field labelled, every button named, focus visible on everything reachable with Tab | As expected. | ✅ pass |
| 42.8 | Confirm a payment with the keyboard only | Tab to Confirm, Enter confirms | As expected. | ✅ pass |

#### 43. Request times of the Phase 4 screens

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 43.1 | Sign in as the owner | Dashboard | As expected. | ✅ pass |
| 43.2 | Open Collections | One request: figures and the overdue list | GET /collections (web server); on screen after 1.9 s | ✅ pass |
| 43.3 | Open Payments (To verify) | The queue in one request | GET /files/receipts/:id 431 ms; GET /files/receipts/:id 466 ms; GET /payments (web server); GET /organizations/current/market (web server); on screen after 0.1 s | ✅ pass |
| 43.4 | Open a sale | The sale, its payments | GET /auth/me (web server); GET /sales/:id (web server); GET /organizations/current/market (web server); GET /sales/:id/payments (web server); on screen after 0.9 s | ✅ pass |
| 43.5 | Record a payment on a QA sale | One upload-free write | GET /sales/:id 454 ms; POST /payments 506 ms; GET /payments/:id 467 ms; GET /auth/me (web server); GET /organizations/current/market (web server); GET /sales/:id/payments (web server); GET /sales/:id (web server); on screen after 3.9 s | ✅ pass |
| 43.6 | Reject it (the QA sale is fully paid; nothing else changes) | One write | GET /payments/:id 527 ms; GET /organizations/current/market 588 ms; POST /payments/:id/reject 495 ms; GET /auth/me (web server); on screen after 2.6 s | ✅ pass |
| 43.7 | A sale as of a past day | One request | GET /sales/:id/position 431 ms; GET /auth/me (web server); GET /sales/:id (web server); GET /sales/:id/payments (web server); GET /organizations/current/market (web server); on screen after 1.9 s | ✅ pass |
| 43.8 | Home with the collections figures | The dashboard in one request | GET /dashboard (web server); on screen after 0.9 s | ✅ pass |

#### 44. A plan change through the screens: price and terms changed with a reason, kept instalments, credit applied

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 44.1 | Sign in as the owner and set up a QA estate with the plans QA 4 months and QA 3 months | Dashboard; the estate exists | QA Money Plan phone my2e4dp1 | ✅ pass |
| 44.2 | A sale at ₦10,000,000 on QA 4 months; ₦3,000,000 confirmed | Paid ₦3,000,000, balance ₦7,000,000; the deposit paid, instalment 1 ₦1,000,000 of ₦2,000,000 | On track, Paid ₦3,000,000, Balance ₦7,000,000 | ✅ pass |
| 44.3 | Change it to ₦13,000,000 on QA 3 months, with a reason | The schedule shown first: the deposit and instalment 1 kept; 3 new instalments of ₦3,000,000 (₦13,000,000 − ₦4,000,000 kept = ₦9,000,000); paid ₦3,000,000, balance ₦10,000,000 | On track, Price ₦13,000,000, Paid ₦3,000,000, Balance ₦10,000,000 | ✅ pass |
| 44.4 | The buyer's timeline | Plan changed: price ₦10,000,000 → ₦13,000,000; Terms: QA 4 months → QA 3 months; the reason | As expected. | ✅ pass |
| 44.5 | ₦10,500,000 more confirmed | ₦13,500,000 against ₦13,000,000: Fully paid, paid ₦13,000,000, balance ₦0, credit ₦500,000 | Fully paid, Paid ₦13,000,000, Balance ₦0, Credit ₦500,000 | ✅ pass |
| 44.6 | Change it to ₦14,000,000 on QA 4 months, with a reason: the credit is applied | All 5 instalments kept (₦13,000,000); 4 new of ₦250,000 (₦1,000,000); the ₦500,000 credit pays instalments 5 and 6: paid ₦13,500,000, balance ₦500,000, no credit | On track, Price ₦14,000,000, Paid ₦13,500,000, Balance ₦500,000 | ✅ pass |

[Screenshot 44.6](screenshots/phase-4/phone/44-plan-change.webp)

#### 45. A payment confirmed on the wrong buyer's sale, moved to the right one with a reason (Owner/Admin only)

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 45.1 | Sign in the owner and Tunde; set up a QA estate | Dashboards; the estate exists | QA Money Rematch phone my2e4dp1 | ✅ pass |
| 45.2 | Two buyers, each with a ₦10,000,000 sale | Both: paid ₦0, balance ₦10,000,000 | On track, Paid ₦0, Balance ₦10,000,000 | ✅ pass |
| 45.3 | ₦2,000,000 recorded and confirmed on the wrong buyer's sale | Wrong: paid ₦2,000,000, balance ₦8,000,000; right: paid ₦0 | On track, Paid ₦2,000,000, Balance ₦8,000,000 | ✅ pass |
| 45.4 | Tunde (a sales rep) opens the payment, then tries to move it through the API | No Move action; the API answers 403 (Owner/Admin only); nothing moves | Status 403. | ✅ pass |
| 45.5 | The owner moves it to the right buyer's sale, with a reason | Payment moved; wrong: paid ₦0, balance ₦10,000,000; right: paid ₦2,000,000, balance ₦8,000,000 | On track, Paid ₦0, Balance ₦10,000,000; On track, Paid ₦2,000,000, Balance ₦8,000,000 | ✅ pass |

[Screenshot 45.5](screenshots/phase-4/phone/45-rematch.webp)

#### 46. Part of a confirmed payment reversed, then the rest

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 46.1 | Sign in as the owner and set up a QA estate | Dashboard; the estate exists | QA Money Reverse phone my2e4dp1 | ✅ pass |
| 46.2 | A ₦10,000,000 sale; ₦4,000,000 confirmed | Paid ₦4,000,000, balance ₦6,000,000 | On track, Paid ₦4,000,000, Balance ₦6,000,000 | ✅ pass |
| 46.3 | Reverse ₦1,500,000 of it, with a reason | Partly reversed; paid ₦2,500,000 (₦4,000,000 − ₦1,500,000), balance ₦7,500,000 | On track, Paid ₦2,500,000, Balance ₦7,500,000 | ✅ pass |
| 46.4 | Reverse the rest, ₦2,500,000, with a reason | The form offers up to ₦2,500,000; Reversed; paid ₦0, balance ₦10,000,000; nothing left to reverse | On track, Paid ₦0, Balance ₦10,000,000 | ✅ pass |

#### 47. Two partial refunds on one payment, then a third over the limit refused

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 47.1 | Sign in as the owner and set up a QA estate | Dashboard; the estate exists | QA Money Refund phone my2e4dp1 | ✅ pass |
| 47.2 | A ₦10,000,000 sale; ₦4,000,000 confirmed | Paid ₦4,000,000, balance ₦6,000,000 | On track, Paid ₦4,000,000, Balance ₦6,000,000 | ✅ pass |
| 47.3 | Refund ₦1,000,000 (no credit, so from instalments) | Partly refunded; paid ₦3,000,000, balance ₦7,000,000 | On track, Paid ₦3,000,000, Balance ₦7,000,000 | ✅ pass |
| 47.4 | Refund ₦1,500,000 more | Paid ₦1,500,000 (₦4,000,000 − ₦2,500,000), balance ₦8,500,000 | On track, Paid ₦1,500,000, Balance ₦8,500,000 | ✅ pass |
| 47.5 | A third refund of ₦2,000,000: more than the ₦1,500,000 left | Refused: That is more than can be refunded from this payment.; nothing changes (two refunds; paid ₦1,500,000, balance ₦8,500,000) | On track, Paid ₦1,500,000, Balance ₦8,500,000 | ✅ pass |

#### 48. Money moved by hand from one instalment to another, with a reason (Q28, Owner/Admin only)

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 48.1 | Sign in the owner and Tunde; set up a QA estate | Dashboards; the estate exists | QA Money Move phone my2e4dp1 | ✅ pass |
| 48.2 | A ₦10,000,000 sale; ₦3,000,000 confirmed | Deposit ₦2,000,000 paid; instalment 1 ₦1,000,000 of ₦2,000,000; paid ₦3,000,000, balance ₦7,000,000 | On track, Paid ₦3,000,000, Balance ₦7,000,000 | ✅ pass |
| 48.3 | Try to move ₦1,500,000 from the deposit to instalment 1 | Refused: That is more than the second instalment still owes. (it owes ₦1,000,000) | As expected. | ✅ pass |
| 48.4 | Move ₦500,000 instead | Deposit ₦1,500,000 of ₦2,000,000; instalment 1 ₦1,500,000 of ₦2,000,000; paid ₦3,000,000 and balance ₦7,000,000 unchanged | On track, Paid ₦3,000,000, Balance ₦7,000,000 | ✅ pass |
| 48.5 | The buyer's timeline | ₦500,000 moved from deposit to instalment 1, with the reason | As expected. | ✅ pass |
| 48.6 | Attack: Tunde moves money on the sale through the API | 403 (Owner/Admin only); nothing moves | Status 403. | ✅ pass |

[Screenshot 48.6](screenshots/phase-4/phone/48-move-money.webp)

#### 49. UI-M Part 2: FAB, cards, placeholders, auth pages, logo, search, sign-in, keyboard

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 49.1 | Sign in as the owner | Dashboard | As expected. | ✅ pass |
| 49.2 | A card says what it counts | Buyers by stage: 'Every buyer in the company, by the stage they're at now.'; Collected this month says confirmed payments, less reversals | As expected. | ✅ pass |
| 49.3 | The FAB collapses on scroll and nothing is hidden under it | Extended at the top; icon only (still named Add buyer) after scrolling down; extended again at the top; no text under it at the end of the list | Collapsed on scroll, expanded at the top, nothing under it at the end of the list. | ✅ pass |
| 49.4 | One Record a sale on a buyer page | Rita Ugo (no sale): exactly one Record a sale, and none in the Stage card | As expected. | ✅ pass |
| 49.5 | Placeholders, with labels still visible | Add a buyer: Full name 'e.g. Amaka Okafor', phone 'e.g. 0803 555 0100' (the market's example); every field's label visible; examples at 4.5:1 | As expected. | ✅ pass |
| 49.6 | The new logo and favicon | Header logo is the new Estapath logo; favicon.ico and icon.svg are served | favicon.ico 200, icon.svg 200. | ✅ pass |
| 49.7 | Global search finds a buyer, a sale and a payment | 'Bola Adebayo': her buyer page, sale A-9 and the SEED-ONTIME payments | As expected. | ✅ pass |
| 49.8 | A rep doesn't find another rep's buyer | Tunde searching 'Folake Adeyemi' (Ngozi's buyer), by name and by phone: nothing | Nothing for Folake; his own buyer Bola found. | ✅ pass |
| 49.9 | Another company finds nothing | Second Homes' owner searching Bola, A-9, SEED-ONTIME and her phone: nothing | As expected. | ✅ pass |
| 49.10 | Sign-in on a phone: the logo above the form, no brand panel | Logo above the form; the green panel hidden | As expected. | ✅ pass |
| 49.11 | Step-by-step sign-in: an unknown email reaches the password step | No request is sent on Continue; the password step shows the email; signing in says only 'Email or password is incorrect.' | Same message as for a wrong password on a real account. | ✅ pass |
| 49.12 | A locked email behaves as before | After 10 failed sign-ins: the password step as usual, then 'Too many sign-in attempts for this email. Please try again in 15 minutes.' | Shown: "Too many sign-in attempts for this email. Please try again in 15 minutes." | ✅ pass |
| 49.13 | Keyboard only: the bottom bar | Tab reaches Buyers in the menu; Enter opens the buyer list | 5 Tab presses. | ✅ pass |
| 49.14 | Keyboard only: search | Tab to search, type, Down arrow to the first result, Enter opens it | As expected. | ✅ pass |
| 49.15 | Keyboard only: the snackbar | A QA buyer moved to Contacted; Tab reaches Undo in the snackbar; Enter moves them back to Enquiry | As expected. | ✅ pass |

[Screenshot 49.10](screenshots/phase-4/phone/49-auth-split.webp) · [Screenshot 49.15](screenshots/phase-4/phone/49-keyboard.webp)

### Desktop (1280×800)

123 steps: 123 passed, 0 failed, 0 with no screen.

#### 34. A buyer from Enquiry to Fully paid: stages by hand, then the sale and payments move them

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 34.1 | Sign in as the Demo Estates owner | Dashboard greets Adaeze | As expected. | ✅ pass |
| 34.2 | Set up this run's QA estate: 10 plots at ₦10,000,000 and the plan QA 4 months (as Phase 2 does through the screens) | The estate, its units and its plan exist | QA Money desktop my2fnh8z: M-1 to M-10, plan QA 4 months. | ✅ pass |
| 34.3 | Add the buyer | Enquiry | As expected. | ✅ pass |
| 34.4 | Move by hand: Contacted, Qualified, Negotiation | Each stage in the header; Purchased and later are not offered (Q32) | As expected. | ✅ pass |
| 34.5 | Record the sale: the schedule first, then save | Deposit ₦2,000,000 and 4 × ₦2,000,000, total ₦10,000,000; the buyer is Purchased | As expected. | ✅ pass |
| 34.6 | Record and confirm the deposit, ₦2,000,000 | Paid ₦2,000,000, balance ₦8,000,000; the buyer is Paying instalments | On track, Paid ₦2,000,000, Balance ₦8,000,000 | ✅ pass |
| 34.7 | Record and confirm the rest, ₦8,000,000 | Paid ₦10,000,000, balance ₦0, Fully paid; the buyer is Fully paid | Fully paid, Paid ₦10,000,000, Balance ₦0 | ✅ pass |

[Screenshot 34.5](screenshots/phase-4/desktop/34-purchased.webp) · [Screenshot 34.7](screenshots/phase-4/desktop/34-fully-paid.webp)

#### 35. Every money case through the screens, each figure checked against a hand calculation

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 35.1 | Sign in as the owner | Dashboard | As expected. | ✅ pass |
| 35.2 | A. Part payment: ₦1,500,000 confirmed | Paid ₦1,500,000, balance ₦8,500,000; the deposit part paid | On track, Paid ₦1,500,000, Balance ₦8,500,000 | ✅ pass |
| 35.3 | A. Overpayment: ₦9,000,000 confirmed | Paid ₦10,000,000, balance ₦0, credit ₦500,000, Fully paid | Fully paid, Paid ₦10,000,000, Balance ₦0, Credit ₦500,000 | ✅ pass |
| 35.4 | A. Refund the ₦500,000 credit (from credit only) | The refund is recorded with its payout; the sale has no credit left and is still fully paid | Fully paid, Paid ₦10,000,000, Balance ₦0 | ✅ pass |
| 35.5 | B. ₦2,000,000 confirmed, then reversed in full | Payment Reversed; the sale owes it again: paid ₦0, balance ₦10,000,000 | On track, Paid ₦0, Balance ₦10,000,000 | ✅ pass |
| 35.6 | C. ₦2,000,000 rejected with a reason | Rejected; the sale is unchanged: paid ₦0 | On track, Paid ₦0, Balance ₦10,000,000 | ✅ pass |
| 35.7 | C. Corrected to confirmed with a reason | Confirmed; both decisions in the history; paid ₦2,000,000, balance ₦8,000,000 | On track, Paid ₦2,000,000, Balance ₦8,000,000 | ✅ pass |
| 35.8 | C. Cancel the sale, then refund the ₦2,000,000 from instalments | Cancelled; the refund step offers ₦2,000,000; afterwards nothing is left to refund | As expected. | ✅ pass |
| 35.9 | D. A sale from 2026-09-25, instalments from 2026-10-25, nothing paid | Overdue ₦6,000,000 (deposit and 2 instalments); on Collections and the dashboard | As expected. | ✅ pass |
| 35.10 | D. ₦1,000,000 recorded (waiting) | Collections still lists it, with ₦1,000,000 waiting to be verified beside it (Q39: not enough to cover) | As expected. | ✅ pass |
| 35.11 | D. Confirm the ₦1,000,000 | Paid ₦1,000,000, overdue ₦5,000,000 | Overdue, Paid ₦1,000,000, Balance ₦9,000,000, Overdue ₦5,000,000 | ✅ pass |
| 35.12 | E. ₦1,000,000 with no buyer | It waits in Unmatched | As expected. | ✅ pass |
| 35.13 | E. Match it to the buyer, no sale, and confirm | Held on the buyer: ₦1,000,000 | As expected. | ✅ pass |
| 35.14 | E. Record a sale for that buyer: the held money is offered and applied | Paid ₦1,000,000 (on the deposit), balance ₦9,000,000 | On track, Paid ₦1,000,000, Balance ₦9,000,000 | ✅ pass |

[Screenshot 35.4](screenshots/phase-4/desktop/35-case-a.webp) · [Screenshot 35.11](screenshots/phase-4/desktop/35-case-d.webp)

#### 36. A sale on three past days, as corrected since and as recorded then

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 36.1 | Sign in as the owner | Dashboard | As expected. | ✅ pass |
| 36.2 | A sale from 2026-11-05 (instalments from 2026-12-05); the deposit paid on 2026-11-05; ₦2,000,000 paid on 2026-12-10 rejected, then corrected to confirmed | Today: paid ₦4,000,000, balance ₦6,000,000, nothing overdue | On track, Paid ₦4,000,000, Balance ₦6,000,000, Overdue ₦0 | ✅ pass |
| 36.3 | On 2026-11-15, as corrected since | Paid ₦2,000,000, balance ₦8,000,000, overdue ₦0 | 2026-11-15, as corrected since: paid ₦2,000,000, balance ₦8,000,000, overdue ₦0 | ✅ pass |
| 36.4 | On 2026-11-15, as recorded then | Paid ₦0, balance ₦10,000,000, overdue ₦2,000,000 | 2026-11-15, as recorded then: paid ₦0, balance ₦10,000,000, overdue ₦2,000,000 | ✅ pass |
| 36.5 | On 2026-12-15, as corrected since | Paid ₦4,000,000, balance ₦6,000,000, overdue ₦0 | 2026-12-15, as corrected since: paid ₦4,000,000, balance ₦6,000,000, overdue ₦0 | ✅ pass |
| 36.6 | On 2026-12-15, as recorded then | Paid ₦0, balance ₦10,000,000, overdue ₦4,000,000 | 2026-12-15, as recorded then: paid ₦0, balance ₦10,000,000, overdue ₦4,000,000 | ✅ pass |
| 36.7 | On 2026-12-24, as corrected since | Paid ₦4,000,000, balance ₦6,000,000, overdue ₦0 | 2026-12-24, as corrected since: paid ₦4,000,000, balance ₦6,000,000, overdue ₦0 | ✅ pass |
| 36.8 | On 2026-12-24, as recorded then | Paid ₦0, balance ₦10,000,000, overdue ₦4,000,000 | 2026-12-24, as recorded then: paid ₦0, balance ₦10,000,000, overdue ₦4,000,000 | ✅ pass |
| 36.9 | Back to today | The past view closes | As expected. | ✅ pass |

[Screenshot 36.8](screenshots/phase-4/desktop/36-as-of.webp)

#### 37. Two browsers confirm and reject the same payment at the same moment

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 37.1 | Sign the owner in on two browsers | Two dashboards | As expected. | ✅ pass |
| 37.2 | Confirm on one, reject on the other, at once | Exactly one decision stands; the other browser is told it was decided elsewhere | First: won; second: lost: This payment already has a verification outcome. Reload to see it.; both now show Confirmed. | ✅ pass |
| 37.3 | Confirm on both at once | One confirmation; the other is told it is already confirmed | First: won; second: lost: This payment already has a verification outcome. Reload to see it.; both now show Confirmed. | ✅ pass |
| 37.4 | The sale counts only what was confirmed | Paid matches the confirmed payments: each ₦2,000,000 | Confirmed ₦4,000,000, paid ₦4,000,000. | ✅ pass |

#### 38. Receipts: upload, view, duplicate warning, another company's address, a file that isn't an image

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 38.1 | Sign in the owner and the Second Homes owner | Dashboards | As expected. | ✅ pass |
| 38.2 | Record ₦2,000,000 with a photo of the receipt | Receipt added; shown on the form, then on the payment page | As expected. | ✅ pass |
| 38.3 | Add the same receipt to another payment | A warning names the first payment; once saved, both are flagged as possible duplicates | As expected. | ✅ pass |
| 38.4 | Choose a file that isn't an image (a PDF named .png) | Refused: A receipt must be a photo or screenshot (JPEG, PNG or WebP). | As expected. | ✅ pass |
| 38.5 | Second Homes types the payment's address | Payment not found.; no receipt shown | As expected. | ✅ pass |
| 38.6 | Attack: Second Homes asks for the receipt file by its id | 404, no bytes | Status 404. | ✅ pass |

[Screenshot 38.2](screenshots/phase-4/desktop/38-receipt.webp)

#### 39. Record payments (Tunde), no payment permissions (Ngozi), and the Owner/Admin-only steps

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 39.1 | Sign in Tunde and Ngozi | Dashboards | As expected. | ✅ pass |
| 39.2 | Tunde (record payments) records money with no buyer | Saved, waiting; he sees no Confirm or Reject | As expected. | ✅ pass |
| 39.3 | Tunde opens the reverse and refund pages by address | No access to either | As expected. | ✅ pass |
| 39.4 | Attack: Tunde confirms, reverses, refunds and records a sale through the API | 403 for each | Status codes: 403, 403, 403. | ✅ pass |
| 39.5 | Ngozi (no payment permissions) has no Payments menu, and the page says so | No menu item; Your role doesn't include payments. | As expected. | ✅ pass |
| 39.6 | Ngozi opens Collections | Her own buyers only: the seeded Sola Martins is overdue; no downloads | As expected. | ✅ pass |
| 39.7 | Tunde opens a QA sale by address (not his buyer) | Sale not found. | As expected. | ✅ pass |

#### 40. Another company's money, operators, unknown keys, script in fields, replayed keys

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 40.1 | Sign in the Demo owner and the Second Homes owner | Dashboards | As expected. | ✅ pass |
| 40.2 | Second Homes types a Demo sale's address | Sale not found. | As expected. | ✅ pass |
| 40.3 | Attack: Second Homes calls the money APIs with Demo ids | 404 for every read and write | Status codes: 404, 404, 404, 404, 404, 404, 404. | ✅ pass |
| 40.4 | Attack: operators and unknown keys in money requests | 400 for each; nothing recorded | Status codes: 400, 400, 400, 400, 400, 400, 400, 400. | ✅ pass |
| 40.5 | A replayed Idempotency-Key returns the first payment, not a second one | Same payment id; one payment saved | Both answers name 6b2de39cf2ca27e8168df5a7. | ✅ pass |
| 40.6 | Script typed as a reference and a sender's name | Shown as plain text on the payment and in the queue; no script runs | As expected. | ✅ pass |
| 40.7 | A negative or empty amount in the form | Please enter the amount as a number above zero | As expected. | ✅ pass |

#### 41. The seeded sales and payments (spec §11) show the figures worked out by hand; read only

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 41.1 | Sign in as the owner | Dashboard | First instalments due: Bola Adebayo 2026-12-24; Emeka Nwachukwu 2026-12-19; Sola Martins 2026-10-14. | ✅ pass |
| 41.2 | Bola Adebayo: Deposit, and a payment rejected then corrected | On track; Paid ₦5,375,000, Balance ₦9,625,000, Overdue ₦0 | On track, Paid ₦5,375,000, Balance ₦9,625,000, Overdue ₦0 | ✅ pass |
| 41.3 | Emeka Nwachukwu: Partly paid: ₦5,000,000 on the deposit and instalment 1 | Overdue; Paid ₦5,000,000, Balance ₦10,000,000, Overdue ₦375,000, Next due ₦875,000 | Overdue, Paid ₦5,000,000, Balance ₦10,000,000, Overdue ₦375,000, Next due ₦875,000 | ✅ pass |
| 41.4 | Sola Martins: Overdue: 3 instalments of ₦875,000; one payment reversed | Overdue; Paid ₦4,500,000, Balance ₦10,500,000, Overdue ₦2,625,000 | Overdue, Paid ₦4,500,000, Balance ₦10,500,000, Overdue ₦2,625,000 | ✅ pass |
| 41.5 | Kunle Adeyemi: Overpaid: ₦15,500,000 on ₦15,000,000 | Fully paid; Paid ₦15,000,000, Balance ₦0, Credit ₦500,000 | Fully paid, Paid ₦15,000,000, Balance ₦0, Credit ₦500,000 | ✅ pass |
| 41.6 | Grace Okon: Fully paid outright | Fully paid; Paid ₦18,500,000, Balance ₦0 | Fully paid, Paid ₦18,500,000, Balance ₦0 | ✅ pass |
| 41.7 | Musa Danjuma: Cancelled; the deposit refunded | Cancelled; Paid ₦0 | Cancelled, Paid ₦0 | ✅ pass |
| 41.8 | Sola Martins' payments | Confirmed deposit, a reversed payment, and ₦500,000 with a receipt waiting to be verified | As expected. | ✅ pass |
| 41.9 | Rita Ugo: money held with no sale | No sale; recording one offers her ₦1,000,000 (Q23); the form is left without saving | As expected. | ✅ pass |
| 41.10 | Payments: the seeded unmatched money and the waiting receipt | Unmatched lists ₦250,000 from J. Okoro; To verify lists Sola's ₦500,000 | As expected. | ✅ pass |
| 41.11 | Collections lists Sola Martins, not covered by the smaller pending payment (Q39) | ₦2,625,000 overdue, ₦500,000 waiting beside it, rep Ngozi Eze | As expected. | ✅ pass |
| 41.12 | Download payments and sales with balances | Both files; the seeded payments by reference; Sola's sale with its overdue figure | As expected. | ✅ pass |

[Screenshot 41.8](screenshots/phase-4/desktop/41-seeded-overdue.webp) · [Screenshot 41.11](screenshots/phase-4/desktop/41-collections.webp)

#### 42. Accessibility of the Phase 4 screens

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 42.1 | Sign in as the owner | Dashboard | As expected. | ✅ pass |
| 42.2 | Payments (To verify): labels, button names, visible focus | Every field labelled, every button named, focus visible on everything reachable with Tab | As expected. | ✅ pass |
| 42.3 | Record a payment: labels, button names, visible focus | Every field labelled, every button named, focus visible on everything reachable with Tab | As expected. | ✅ pass |
| 42.4 | A payment with the reject form open: labels, button names, visible focus | Every field labelled, every button named, focus visible on everything reachable with Tab | As expected. | ✅ pass |
| 42.5 | A sale's page: labels, button names, visible focus | Every field labelled, every button named, focus visible on everything reachable with Tab | As expected. | ✅ pass |
| 42.6 | Refund money: labels, button names, visible focus | Every field labelled, every button named, focus visible on everything reachable with Tab | As expected. | ✅ pass |
| 42.7 | Collections: labels, button names, visible focus | Every field labelled, every button named, focus visible on everything reachable with Tab | As expected. | ✅ pass |
| 42.8 | Confirm a payment with the keyboard only | Tab to Confirm, Enter confirms | As expected. | ✅ pass |

#### 43. Request times of the Phase 4 screens

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 43.1 | Sign in as the owner | Dashboard | As expected. | ✅ pass |
| 43.2 | Open Collections | One request: figures and the overdue list | GET /collections (web server); on screen after 0.9 s | ✅ pass |
| 43.3 | Open Payments (To verify) | The queue in one request | GET /files/receipts/:id 27 ms; GET /files/receipts/:id 30 ms; GET /payments (web server); GET /organizations/current/market (web server); on screen after 0.1 s | ✅ pass |
| 43.4 | Open a sale | The sale, its payments | GET /auth/me (web server); GET /sales/:id (web server); GET /sales/:id/payments (web server); GET /organizations/current/market (web server); on screen after 0.4 s | ✅ pass |
| 43.5 | Record a payment on a QA sale | One upload-free write | GET /sales/:id 18 ms; POST /payments 54 ms; GET /payments/:id 10 ms; GET /auth/me (web server); GET /organizations/current/market (web server); GET /sales/:id/payments (web server); GET /sales/:id (web server); on screen after 0.7 s | ✅ pass |
| 43.6 | Reject it (the QA sale is fully paid; nothing else changes) | One write | GET /organizations/current/market 37 ms; GET /payments/:id 44 ms; POST /payments/:id/reject 55 ms; GET /auth/me (web server); on screen after 1.1 s | ✅ pass |
| 43.7 | A sale as of a past day | One request | GET /sales/:id/position 24 ms; GET /auth/me (web server); GET /sales/:id/payments (web server); GET /sales/:id (web server); GET /organizations/current/market (web server); on screen after 0.5 s | ✅ pass |
| 43.8 | Home with the collections figures | The dashboard in one request | GET /dashboard (web server); on screen after 0.8 s | ✅ pass |

#### 44. A plan change through the screens: price and terms changed with a reason, kept instalments, credit applied

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 44.1 | Sign in as the owner and set up a QA estate with the plans QA 4 months and QA 3 months | Dashboard; the estate exists | QA Money Plan desktop my2fnh8z | ✅ pass |
| 44.2 | A sale at ₦10,000,000 on QA 4 months; ₦3,000,000 confirmed | Paid ₦3,000,000, balance ₦7,000,000; the deposit paid, instalment 1 ₦1,000,000 of ₦2,000,000 | On track, Paid ₦3,000,000, Balance ₦7,000,000 | ✅ pass |
| 44.3 | Change it to ₦13,000,000 on QA 3 months, with a reason | The schedule shown first: the deposit and instalment 1 kept; 3 new instalments of ₦3,000,000 (₦13,000,000 − ₦4,000,000 kept = ₦9,000,000); paid ₦3,000,000, balance ₦10,000,000 | On track, Price ₦13,000,000, Paid ₦3,000,000, Balance ₦10,000,000 | ✅ pass |
| 44.4 | The buyer's timeline | Plan changed: price ₦10,000,000 → ₦13,000,000; Terms: QA 4 months → QA 3 months; the reason | As expected. | ✅ pass |
| 44.5 | ₦10,500,000 more confirmed | ₦13,500,000 against ₦13,000,000: Fully paid, paid ₦13,000,000, balance ₦0, credit ₦500,000 | Fully paid, Paid ₦13,000,000, Balance ₦0, Credit ₦500,000 | ✅ pass |
| 44.6 | Change it to ₦14,000,000 on QA 4 months, with a reason: the credit is applied | All 5 instalments kept (₦13,000,000); 4 new of ₦250,000 (₦1,000,000); the ₦500,000 credit pays instalments 5 and 6: paid ₦13,500,000, balance ₦500,000, no credit | On track, Price ₦14,000,000, Paid ₦13,500,000, Balance ₦500,000 | ✅ pass |

[Screenshot 44.6](screenshots/phase-4/desktop/44-plan-change.webp)

#### 45. A payment confirmed on the wrong buyer's sale, moved to the right one with a reason (Owner/Admin only)

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 45.1 | Sign in the owner and Tunde; set up a QA estate | Dashboards; the estate exists | QA Money Rematch desktop my2fnh8z | ✅ pass |
| 45.2 | Two buyers, each with a ₦10,000,000 sale | Both: paid ₦0, balance ₦10,000,000 | On track, Paid ₦0, Balance ₦10,000,000 | ✅ pass |
| 45.3 | ₦2,000,000 recorded and confirmed on the wrong buyer's sale | Wrong: paid ₦2,000,000, balance ₦8,000,000; right: paid ₦0 | On track, Paid ₦2,000,000, Balance ₦8,000,000 | ✅ pass |
| 45.4 | Tunde (a sales rep) opens the payment, then tries to move it through the API | No Move action; the API answers 403 (Owner/Admin only); nothing moves | Status 403. | ✅ pass |
| 45.5 | The owner moves it to the right buyer's sale, with a reason | Payment moved; wrong: paid ₦0, balance ₦10,000,000; right: paid ₦2,000,000, balance ₦8,000,000 | On track, Paid ₦0, Balance ₦10,000,000; On track, Paid ₦2,000,000, Balance ₦8,000,000 | ✅ pass |

[Screenshot 45.5](screenshots/phase-4/desktop/45-rematch.webp)

#### 46. Part of a confirmed payment reversed, then the rest

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 46.1 | Sign in as the owner and set up a QA estate | Dashboard; the estate exists | QA Money Reverse desktop my2fnh8z | ✅ pass |
| 46.2 | A ₦10,000,000 sale; ₦4,000,000 confirmed | Paid ₦4,000,000, balance ₦6,000,000 | On track, Paid ₦4,000,000, Balance ₦6,000,000 | ✅ pass |
| 46.3 | Reverse ₦1,500,000 of it, with a reason | Partly reversed; paid ₦2,500,000 (₦4,000,000 − ₦1,500,000), balance ₦7,500,000 | On track, Paid ₦2,500,000, Balance ₦7,500,000 | ✅ pass |
| 46.4 | Reverse the rest, ₦2,500,000, with a reason | The form offers up to ₦2,500,000; Reversed; paid ₦0, balance ₦10,000,000; nothing left to reverse | On track, Paid ₦0, Balance ₦10,000,000 | ✅ pass |

#### 47. Two partial refunds on one payment, then a third over the limit refused

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 47.1 | Sign in as the owner and set up a QA estate | Dashboard; the estate exists | QA Money Refund desktop my2fnh8z | ✅ pass |
| 47.2 | A ₦10,000,000 sale; ₦4,000,000 confirmed | Paid ₦4,000,000, balance ₦6,000,000 | On track, Paid ₦4,000,000, Balance ₦6,000,000 | ✅ pass |
| 47.3 | Refund ₦1,000,000 (no credit, so from instalments) | Partly refunded; paid ₦3,000,000, balance ₦7,000,000 | On track, Paid ₦3,000,000, Balance ₦7,000,000 | ✅ pass |
| 47.4 | Refund ₦1,500,000 more | Paid ₦1,500,000 (₦4,000,000 − ₦2,500,000), balance ₦8,500,000 | On track, Paid ₦1,500,000, Balance ₦8,500,000 | ✅ pass |
| 47.5 | A third refund of ₦2,000,000: more than the ₦1,500,000 left | Refused: That is more than can be refunded from this payment.; nothing changes (two refunds; paid ₦1,500,000, balance ₦8,500,000) | On track, Paid ₦1,500,000, Balance ₦8,500,000 | ✅ pass |

#### 48. Money moved by hand from one instalment to another, with a reason (Q28, Owner/Admin only)

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 48.1 | Sign in the owner and Tunde; set up a QA estate | Dashboards; the estate exists | QA Money Move desktop my2fnh8z | ✅ pass |
| 48.2 | A ₦10,000,000 sale; ₦3,000,000 confirmed | Deposit ₦2,000,000 paid; instalment 1 ₦1,000,000 of ₦2,000,000; paid ₦3,000,000, balance ₦7,000,000 | On track, Paid ₦3,000,000, Balance ₦7,000,000 | ✅ pass |
| 48.3 | Try to move ₦1,500,000 from the deposit to instalment 1 | Refused: That is more than the second instalment still owes. (it owes ₦1,000,000) | As expected. | ✅ pass |
| 48.4 | Move ₦500,000 instead | Deposit ₦1,500,000 of ₦2,000,000; instalment 1 ₦1,500,000 of ₦2,000,000; paid ₦3,000,000 and balance ₦7,000,000 unchanged | On track, Paid ₦3,000,000, Balance ₦7,000,000 | ✅ pass |
| 48.5 | The buyer's timeline | ₦500,000 moved from deposit to instalment 1, with the reason | As expected. | ✅ pass |
| 48.6 | Attack: Tunde moves money on the sale through the API | 403 (Owner/Admin only); nothing moves | Status 403. | ✅ pass |

[Screenshot 48.6](screenshots/phase-4/desktop/48-move-money.webp)

#### 49. UI-M Part 2: FAB, cards, placeholders, auth pages, logo, search, sign-in, keyboard

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 49.1 | Sign in as the owner | Dashboard | As expected. | ✅ pass |
| 49.2 | A card says what it counts | Buyers by stage: 'Every buyer in the company, by the stage they're at now.'; Collected this month says confirmed payments, less reversals | As expected. | ✅ pass |
| 49.3 | Add buyer is a header button (no FAB on a desktop) | One Add buyer button in the header; no FAB | As expected. | ✅ pass |
| 49.4 | One Record a sale on a buyer page | Rita Ugo (no sale): exactly one Record a sale, and none in the Stage card | As expected. | ✅ pass |
| 49.5 | Placeholders, with labels still visible | Add a buyer: Full name 'e.g. Amaka Okafor', phone 'e.g. 0803 555 0100' (the market's example); every field's label visible; examples at 4.5:1 | As expected. | ✅ pass |
| 49.6 | The new logo and favicon | Header logo is the new Estapath logo; favicon.ico and icon.svg are served | favicon.ico 200, icon.svg 200. | ✅ pass |
| 49.7 | Global search finds a buyer, a sale and a payment | 'Bola Adebayo': her buyer page, sale A-9 and the SEED-ONTIME payments | As expected. | ✅ pass |
| 49.8 | A rep doesn't find another rep's buyer | Tunde searching 'Folake Adeyemi' (Ngozi's buyer), by name and by phone: nothing | Nothing for Folake; his own buyer Bola found. | ✅ pass |
| 49.9 | Another company finds nothing | Second Homes' owner searching Bola, A-9, SEED-ONTIME and her phone: nothing | As expected. | ✅ pass |
| 49.10 | Sign-in on a desktop: the split screen | Green panel with the logo, headline and three value points beside the form | As expected. | ✅ pass |
| 49.11 | Step-by-step sign-in: an unknown email reaches the password step | No request is sent on Continue; the password step shows the email; signing in says only 'Email or password is incorrect.' | Same message as for a wrong password on a real account. | ✅ pass |
| 49.12 | A locked email behaves as before | After 10 failed sign-ins: the password step as usual, then 'Too many sign-in attempts for this email. Please try again in 15 minutes.' | Shown: "Too many sign-in attempts for this email. Please try again in 15 minutes." | ✅ pass |
| 49.13 | Keyboard only: the menu | Tab reaches Buyers in the menu; Enter opens the buyer list | 5 Tab presses. | ✅ pass |
| 49.14 | Keyboard only: search | Tab to search, type, Down arrow to the first result, Enter opens it | As expected. | ✅ pass |
| 49.15 | Keyboard only: the snackbar | A QA buyer moved to Contacted; Tab reaches Undo in the snackbar; Enter moves them back to Enquiry | As expected. | ✅ pass |

[Screenshot 49.10](screenshots/phase-4/desktop/49-auth-split.webp) · [Screenshot 49.15](screenshots/phase-4/desktop/49-keyboard.webp)

<!-- results:end -->

## Bugs found

Found while building and walking through P4-S5, all fixed, each with a test that failed before the fix:

1. **A cancelled sale showed money overdue and a next instalment due** (walkthrough step 41.7, seeded Musa Danjuma). The cancelled and refunded sale showed "Overdue ₦5,550,000 since 10 Nov 2026", a rose Overdue badge on the deposit and "Next due ₦1,079,166.66". A cancelled sale takes no more money, so nothing on it is overdue or due next, today or in the "as of" view after the cancellation (before it, the sale is shown as it was). Collections and the dashboard already left cancelled sales out. API test in `tests/api/sales.test.ts`; backend 96d2e34.
2. **The account menu's name didn't include the initials it shows** (design shots' axe check, every signed-in screen). The round button shows "AO" but was named "Account menu", so a speech-control user saying "click AO" got nothing (WCAG 2.5.3, label in name). It is now "Account menu, AO". e2e test in `e2e/dashboard.spec.ts`. Until P4-S5 the design shots ran only axe's contrast rule; they now run every WCAG 2.1 A and AA rule on each Phase 4 screen.
3. **Money broke in the middle, or ran out of its card, on desktop** (design shots, P3-UI fix (a)'s check). Beside the sidebar, the dashboard's five key-number columns left each card about 150 px: "Collected this month ₦198,375,000" broke as "₦19 / 8,37 / 5,00 / 0", and "Inspections this week" ran under its icon. The sale page's six figure columns let "₦1,079,166.66" run past its card's border, and the payment page's five were as tight. The key numbers are now three to a row with the stage card on its own row (the small cards still keep their own height, fix (a)); a money figure never wraps; the sale and payment figures are three to a row at most. The design shots now check, on the dashboard, a sale and a confirmed payment, that no money figure is wider than its card or on two lines; the check failed on the old layout.

Problems in the walkthrough itself, not the app:
- Several locators matched the wrong thing: the first link in a sale's Sales or Payments card is its "Record a sale" or "Record a payment" button, not a row; the "as of" figures shared their labels (Paid, Overdue) with the instalment badges; and checkboxes are named by their label and hint together.
- When a step failed, a later step could act on the previous case's sale. Once, case C's sale didn't save (the 15 s limit above), and the next step cancelled case A's QA sale. Steps now refuse to run, with the reason, when what they need from an earlier step is missing. Only QA records were ever touched.
- The isolation check sent too-short reasons, so the API answered 400 (invalid input) before looking the record up. It now sends valid requests, and every read and write of another company's sale or payment answers 404.
- The seed fixes its dates on the day it runs, so the seeded figures move as days pass (Sola Martins' third instalment fell due during the run). The walkthrough now reads each seeded sale's first due date and works the figures out from it.
- The report re-stamped every phase's document even when only one phase ran; it now leaves a phase whose results haven't changed alone.

Fixed on 6 December 2026 (Part B), each with a test that failed before the fix:
- **An address that doesn't exist showed Next's plain "404 This page could not be found."**, with no app frame and no way back. It now shows a branded "Page not found", with a link to the home page. Signed in, it appears inside the app with its menu; signed out, in the sign-in frame. The answer is still HTTP 404. A payment or sale address with an unknown id keeps its own "Payment not found." or "Sale not found." e2e tests in `e2e/notFound.spec.ts`.
- **The buyer page didn't show money held on a buyer with no sale** (seeded Rita Ugo's ₦1,000,000). The buyer's Sales card now says "₦X held for this buyer, not yet on a sale" and links to each payment holding it. An Owner/Admin also gets "Record a sale with this money": the sale form offers to apply it, already ticked (Q23). A sales rep sees the money and its payments but not the action ("An Owner/Admin can put it on a sale."). `GET /sales?buyerId=` now also lists the payments holding the money (API test in `tests/api/sales.test.ts`; e2e test in `e2e/payments.spec.ts`).

Found by the Phase 4 final verification (6 December 2026). Each was fixed, and the app fixes each have a test that failed first:
- **A money write that took over 15 s was reported as failed, though it was saved** (production desktop, step 35.5). The reversal was saved, but the browser's 15 s limit fired first. The page showed "Service temporarily unavailable", and the next step found the sale already reversed. Requests that carry an `Idempotency-Key` (every money write) now wait up to 30 s; other requests keep 15 s. Replaying a money write is safe, because the key makes the server return the first answer. e2e test "a money write that takes longer than 15 s is waited for and saved" in `e2e/unavailable.spec.ts`. Frontend d04471b.
- **The activity log showed the previous filter's list, and its Older button, while a new filter loaded** (production desktop, step 26.3). After a filter change, the old page stayed on screen with the old cursor until the new answer came. On a slow request, Older then fetched the wrong page. The log now keeps each answer with the filter and cursor it was asked for, and shows "Loading…" until the matching answer arrives. e2e test in `e2e/activity.spec.ts`. Frontend 108c2ba.
- **The walkthrough's rep menu expectation was out of date** (step 3.5, every pass). Collections was added to the sales rep's menu in P4-S4, but the phase 1 walkthrough still expected the old menu. This was a fix to the walkthrough, not the app.
- **The Mac went to sleep during a pass** (production phone step 48.3 took 960 s, and production desktop step 1.6 took 940 s). The power log shows idle sleep at those times. The runner now keeps the Mac awake for its whole run (`caffeinate` on macOS), and both passes were rerun.

Recommendation, not fixed: the API logs a request only once its response finishes. A request the browser gives up on therefore leaves no line in the log, which made step 35.5 harder to trace. Logging each request when it starts as well (with its id) would close that gap.

## Questions

1. **Money writes and the 15 s limit.** Against the test database, confirming a payment takes 9–12 s and saving a sale 7–10 s, close to the browser's 15 s limit (money writes now wait up to 30 s; see "Bugs found"). In production the API and the database should sit in the same region, which makes each of these well under a second. Should the walkthrough stack's API move closer to the test database, or the money requests make fewer round trips, before Phase 5?


<!-- results-production:start -->
_Generated by `WALKTHROUGH_MODE=production npm run walkthrough` on 2026-12-25 05:44 UTC._

### Phone (390×844, slow 3G), production mode

123 steps: 123 passed, 0 failed, 0 with no screen.

#### 34. A buyer from Enquiry to Fully paid: stages by hand, then the sale and payments move them

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 34.1 | Sign in as the Demo Estates owner | Dashboard greets Adaeze | As expected. | ✅ pass |
| 34.2 | Set up this run's QA estate: 10 plots at ₦10,000,000 and the plan QA 4 months (as Phase 2 does through the screens) | The estate, its units and its plan exist | QA Money phone-production my2ibbmg: M-1 to M-10, plan QA 4 months. | ✅ pass |
| 34.3 | Add the buyer | Enquiry | As expected. | ✅ pass |
| 34.4 | Move by hand: Contacted, Qualified, Negotiation | Each stage in the header; Purchased and later are not offered (Q32) | As expected. | ✅ pass |
| 34.5 | Record the sale: the schedule first, then save | Deposit ₦2,000,000 and 4 × ₦2,000,000, total ₦10,000,000; the buyer is Purchased | As expected. | ✅ pass |
| 34.6 | Record and confirm the deposit, ₦2,000,000 | Paid ₦2,000,000, balance ₦8,000,000; the buyer is Paying instalments | On track, Paid ₦2,000,000, Balance ₦8,000,000 | ✅ pass |
| 34.7 | Record and confirm the rest, ₦8,000,000 | Paid ₦10,000,000, balance ₦0, Fully paid; the buyer is Fully paid | Fully paid, Paid ₦10,000,000, Balance ₦0 | ✅ pass |

[Screenshot 34.5](screenshots/phase-4/phone-production/34-purchased.webp) · [Screenshot 34.7](screenshots/phase-4/phone-production/34-fully-paid.webp)

#### 35. Every money case through the screens, each figure checked against a hand calculation

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 35.1 | Sign in as the owner | Dashboard | As expected. | ✅ pass |
| 35.2 | A. Part payment: ₦1,500,000 confirmed | Paid ₦1,500,000, balance ₦8,500,000; the deposit part paid | On track, Paid ₦1,500,000, Balance ₦8,500,000 | ✅ pass |
| 35.3 | A. Overpayment: ₦9,000,000 confirmed | Paid ₦10,000,000, balance ₦0, credit ₦500,000, Fully paid | Fully paid, Paid ₦10,000,000, Balance ₦0, Credit ₦500,000 | ✅ pass |
| 35.4 | A. Refund the ₦500,000 credit (from credit only) | The refund is recorded with its payout; the sale has no credit left and is still fully paid | Fully paid, Paid ₦10,000,000, Balance ₦0 | ✅ pass |
| 35.5 | B. ₦2,000,000 confirmed, then reversed in full | Payment Reversed; the sale owes it again: paid ₦0, balance ₦10,000,000 | On track, Paid ₦0, Balance ₦10,000,000 | ✅ pass |
| 35.6 | C. ₦2,000,000 rejected with a reason | Rejected; the sale is unchanged: paid ₦0 | On track, Paid ₦0, Balance ₦10,000,000 | ✅ pass |
| 35.7 | C. Corrected to confirmed with a reason | Confirmed; both decisions in the history; paid ₦2,000,000, balance ₦8,000,000 | On track, Paid ₦2,000,000, Balance ₦8,000,000 | ✅ pass |
| 35.8 | C. Cancel the sale, then refund the ₦2,000,000 from instalments | Cancelled; the refund step offers ₦2,000,000; afterwards nothing is left to refund | As expected. | ✅ pass |
| 35.9 | D. A sale from 2026-09-25, instalments from 2026-10-25, nothing paid | Overdue ₦6,000,000 (deposit and 2 instalments); on Collections and the dashboard | As expected. | ✅ pass |
| 35.10 | D. ₦1,000,000 recorded (waiting) | Collections still lists it, with ₦1,000,000 waiting to be verified beside it (Q39: not enough to cover) | As expected. | ✅ pass |
| 35.11 | D. Confirm the ₦1,000,000 | Paid ₦1,000,000, overdue ₦5,000,000 | Overdue, Paid ₦1,000,000, Balance ₦9,000,000, Overdue ₦5,000,000 | ✅ pass |
| 35.12 | E. ₦1,000,000 with no buyer | It waits in Unmatched | As expected. | ✅ pass |
| 35.13 | E. Match it to the buyer, no sale, and confirm | Held on the buyer: ₦1,000,000 | As expected. | ✅ pass |
| 35.14 | E. Record a sale for that buyer: the held money is offered and applied | Paid ₦1,000,000 (on the deposit), balance ₦9,000,000 | On track, Paid ₦1,000,000, Balance ₦9,000,000 | ✅ pass |

[Screenshot 35.4](screenshots/phase-4/phone-production/35-case-a.webp) · [Screenshot 35.11](screenshots/phase-4/phone-production/35-case-d.webp)

#### 36. A sale on three past days, as corrected since and as recorded then

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 36.1 | Sign in as the owner | Dashboard | As expected. | ✅ pass |
| 36.2 | A sale from 2026-11-05 (instalments from 2026-12-05); the deposit paid on 2026-11-05; ₦2,000,000 paid on 2026-12-10 rejected, then corrected to confirmed | Today: paid ₦4,000,000, balance ₦6,000,000, nothing overdue | On track, Paid ₦4,000,000, Balance ₦6,000,000, Overdue ₦0 | ✅ pass |
| 36.3 | On 2026-11-15, as corrected since | Paid ₦2,000,000, balance ₦8,000,000, overdue ₦0 | 2026-11-15, as corrected since: paid ₦2,000,000, balance ₦8,000,000, overdue ₦0 | ✅ pass |
| 36.4 | On 2026-11-15, as recorded then | Paid ₦0, balance ₦10,000,000, overdue ₦2,000,000 | 2026-11-15, as recorded then: paid ₦0, balance ₦10,000,000, overdue ₦2,000,000 | ✅ pass |
| 36.5 | On 2026-12-15, as corrected since | Paid ₦4,000,000, balance ₦6,000,000, overdue ₦0 | 2026-12-15, as corrected since: paid ₦4,000,000, balance ₦6,000,000, overdue ₦0 | ✅ pass |
| 36.6 | On 2026-12-15, as recorded then | Paid ₦0, balance ₦10,000,000, overdue ₦4,000,000 | 2026-12-15, as recorded then: paid ₦0, balance ₦10,000,000, overdue ₦4,000,000 | ✅ pass |
| 36.7 | On 2026-12-24, as corrected since | Paid ₦4,000,000, balance ₦6,000,000, overdue ₦0 | 2026-12-24, as corrected since: paid ₦4,000,000, balance ₦6,000,000, overdue ₦0 | ✅ pass |
| 36.8 | On 2026-12-24, as recorded then | Paid ₦0, balance ₦10,000,000, overdue ₦4,000,000 | 2026-12-24, as recorded then: paid ₦0, balance ₦10,000,000, overdue ₦4,000,000 | ✅ pass |
| 36.9 | Back to today | The past view closes | As expected. | ✅ pass |

[Screenshot 36.8](screenshots/phase-4/phone-production/36-as-of.webp)

#### 37. Two browsers confirm and reject the same payment at the same moment

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 37.1 | Sign the owner in on two browsers | Two dashboards | As expected. | ✅ pass |
| 37.2 | Confirm on one, reject on the other, at once | Exactly one decision stands; the other browser is told it was decided elsewhere | First: won; second: lost: This payment already has a verification outcome. Reload to see it.; both now show Confirmed. | ✅ pass |
| 37.3 | Confirm on both at once | One confirmation; the other is told it is already confirmed | First: won; second: lost: This payment already has a verification outcome. Reload to see it.; both now show Confirmed. | ✅ pass |
| 37.4 | The sale counts only what was confirmed | Paid matches the confirmed payments: each ₦2,000,000 | Confirmed ₦4,000,000, paid ₦4,000,000. | ✅ pass |

#### 38. Receipts: upload, view, duplicate warning, another company's address, a file that isn't an image

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 38.1 | Sign in the owner and the Second Homes owner | Dashboards | As expected. | ✅ pass |
| 38.2 | Record ₦2,000,000 with a photo of the receipt | Receipt added; shown on the form, then on the payment page | As expected. | ✅ pass |
| 38.3 | Add the same receipt to another payment | A warning names the first payment; once saved, both are flagged as possible duplicates | As expected. | ✅ pass |
| 38.4 | Choose a file that isn't an image (a PDF named .png) | Refused: A receipt must be a photo or screenshot (JPEG, PNG or WebP). | As expected. | ✅ pass |
| 38.5 | Second Homes types the payment's address | Payment not found.; no receipt shown | As expected. | ✅ pass |
| 38.6 | Attack: Second Homes asks for the receipt file by its id | 404, no bytes | Status 404. | ✅ pass |

[Screenshot 38.2](screenshots/phase-4/phone-production/38-receipt.webp)

#### 39. Record payments (Tunde), no payment permissions (Ngozi), and the Owner/Admin-only steps

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 39.1 | Sign in Tunde and Ngozi | Dashboards | As expected. | ✅ pass |
| 39.2 | Tunde (record payments) records money with no buyer | Saved, waiting; he sees no Confirm or Reject | As expected. | ✅ pass |
| 39.3 | Tunde opens the reverse and refund pages by address | No access to either | As expected. | ✅ pass |
| 39.4 | Attack: Tunde confirms, reverses, refunds and records a sale through the API | 403 for each | Status codes: 403, 403, 403. | ✅ pass |
| 39.5 | Ngozi (no payment permissions) has no Payments menu, and the page says so | No menu item; Your role doesn't include payments. | As expected. | ✅ pass |
| 39.6 | Ngozi opens Collections | Her own buyers only: the seeded Sola Martins is overdue; no downloads | As expected. | ✅ pass |
| 39.7 | Tunde opens a QA sale by address (not his buyer) | Sale not found. | As expected. | ✅ pass |

#### 40. Another company's money, operators, unknown keys, script in fields, replayed keys

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 40.1 | Sign in the Demo owner and the Second Homes owner | Dashboards | As expected. | ✅ pass |
| 40.2 | Second Homes types a Demo sale's address | Sale not found. | As expected. | ✅ pass |
| 40.3 | Attack: Second Homes calls the money APIs with Demo ids | 404 for every read and write | Status codes: 404, 404, 404, 404, 404, 404, 404. | ✅ pass |
| 40.4 | Attack: operators and unknown keys in money requests | 400 for each; nothing recorded | Status codes: 400, 400, 400, 400, 400, 400, 400, 400. | ✅ pass |
| 40.5 | A replayed Idempotency-Key returns the first payment, not a second one | Same payment id; one payment saved | Both answers name 6b2df6280e41d0220de06b27. | ✅ pass |
| 40.6 | Script typed as a reference and a sender's name | Shown as plain text on the payment and in the queue; no script runs | As expected. | ✅ pass |
| 40.7 | A negative or empty amount in the form | Please enter the amount as a number above zero | As expected. | ✅ pass |

#### 41. The seeded sales and payments (spec §11) show the figures worked out by hand; read only

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 41.1 | Sign in as the owner | Dashboard | First instalments due: Bola Adebayo 2026-12-24; Emeka Nwachukwu 2026-12-19; Sola Martins 2026-10-14. | ✅ pass |
| 41.2 | Bola Adebayo: Deposit, and a payment rejected then corrected | On track; Paid ₦5,375,000, Balance ₦9,625,000, Overdue ₦0 | On track, Paid ₦5,375,000, Balance ₦9,625,000, Overdue ₦0 | ✅ pass |
| 41.3 | Emeka Nwachukwu: Partly paid: ₦5,000,000 on the deposit and instalment 1 | Overdue; Paid ₦5,000,000, Balance ₦10,000,000, Overdue ₦375,000, Next due ₦875,000 | Overdue, Paid ₦5,000,000, Balance ₦10,000,000, Overdue ₦375,000, Next due ₦875,000 | ✅ pass |
| 41.4 | Sola Martins: Overdue: 3 instalments of ₦875,000; one payment reversed | Overdue; Paid ₦4,500,000, Balance ₦10,500,000, Overdue ₦2,625,000 | Overdue, Paid ₦4,500,000, Balance ₦10,500,000, Overdue ₦2,625,000 | ✅ pass |
| 41.5 | Kunle Adeyemi: Overpaid: ₦15,500,000 on ₦15,000,000 | Fully paid; Paid ₦15,000,000, Balance ₦0, Credit ₦500,000 | Fully paid, Paid ₦15,000,000, Balance ₦0, Credit ₦500,000 | ✅ pass |
| 41.6 | Grace Okon: Fully paid outright | Fully paid; Paid ₦18,500,000, Balance ₦0 | Fully paid, Paid ₦18,500,000, Balance ₦0 | ✅ pass |
| 41.7 | Musa Danjuma: Cancelled; the deposit refunded | Cancelled; Paid ₦0 | Cancelled, Paid ₦0 | ✅ pass |
| 41.8 | Sola Martins' payments | Confirmed deposit, a reversed payment, and ₦500,000 with a receipt waiting to be verified | As expected. | ✅ pass |
| 41.9 | Rita Ugo: money held with no sale | No sale; recording one offers her ₦1,000,000 (Q23); the form is left without saving | As expected. | ✅ pass |
| 41.10 | Payments: the seeded unmatched money and the waiting receipt | Unmatched lists ₦250,000 from J. Okoro; To verify lists Sola's ₦500,000 | As expected. | ✅ pass |
| 41.11 | Collections lists Sola Martins, not covered by the smaller pending payment (Q39) | ₦2,625,000 overdue, ₦500,000 waiting beside it, rep Ngozi Eze | As expected. | ✅ pass |
| 41.12 | Download payments and sales with balances | Both files; the seeded payments by reference; Sola's sale with its overdue figure | As expected. | ✅ pass |

[Screenshot 41.8](screenshots/phase-4/phone-production/41-seeded-overdue.webp) · [Screenshot 41.11](screenshots/phase-4/phone-production/41-collections.webp)

#### 42. Accessibility of the Phase 4 screens

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 42.1 | Sign in as the owner | Dashboard | As expected. | ✅ pass |
| 42.2 | Payments (To verify): labels, button names, visible focus | Every field labelled, every button named, focus visible on everything reachable with Tab | As expected. | ✅ pass |
| 42.3 | Record a payment: labels, button names, visible focus | Every field labelled, every button named, focus visible on everything reachable with Tab | As expected. | ✅ pass |
| 42.4 | A payment with the reject form open: labels, button names, visible focus | Every field labelled, every button named, focus visible on everything reachable with Tab | As expected. | ✅ pass |
| 42.5 | A sale's page: labels, button names, visible focus | Every field labelled, every button named, focus visible on everything reachable with Tab | As expected. | ✅ pass |
| 42.6 | Refund money: labels, button names, visible focus | Every field labelled, every button named, focus visible on everything reachable with Tab | As expected. | ✅ pass |
| 42.7 | Collections: labels, button names, visible focus | Every field labelled, every button named, focus visible on everything reachable with Tab | As expected. | ✅ pass |
| 42.8 | Confirm a payment with the keyboard only | Tab to Confirm, Enter confirms | As expected. | ✅ pass |

#### 43. Request times of the Phase 4 screens

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 43.1 | Sign in as the owner | Dashboard | As expected. | ✅ pass |
| 43.2 | Open Collections | One request: figures and the overdue list | GET /collections (web server); on screen after 1.4 s | ✅ pass |
| 43.3 | Open Payments (To verify) | The queue in one request | GET /files/receipts/:id 424 ms; GET /files/receipts/:id 459 ms; GET /payments (web server); GET /organizations/current/market (web server); on screen after 0.1 s | ✅ pass |
| 43.4 | Open a sale | The sale, its payments | GET /auth/me (web server); GET /sales/:id (web server); GET /sales/:id/payments (web server); GET /organizations/current/market (web server); on screen after 0.9 s | ✅ pass |
| 43.5 | Record a payment on a QA sale | One upload-free write | GET /sales/:id 481 ms; POST /payments 474 ms; GET /payments/:id 451 ms; GET /auth/me (web server); GET /sales/:id/payments (web server); GET /organizations/current/market (web server); GET /sales/:id (web server); on screen after 3.9 s | ✅ pass |
| 43.6 | Reject it (the QA sale is fully paid; nothing else changes) | One write | GET /payments/:id 541 ms; GET /organizations/current/market 597 ms; POST /payments/:id/reject 487 ms; GET /auth/me (web server); on screen after 2.7 s | ✅ pass |
| 43.7 | A sale as of a past day | One request | GET /sales/:id/position 447 ms; GET /sales/:id (web server); GET /auth/me (web server); GET /sales/:id/payments (web server); GET /organizations/current/market (web server); on screen after 1.8 s | ✅ pass |
| 43.8 | Home with the collections figures | The dashboard in one request | GET /dashboard (web server); on screen after 0.8 s | ✅ pass |

#### 44. A plan change through the screens: price and terms changed with a reason, kept instalments, credit applied

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 44.1 | Sign in as the owner and set up a QA estate with the plans QA 4 months and QA 3 months | Dashboard; the estate exists | QA Money Plan phone-production my2ibbmg | ✅ pass |
| 44.2 | A sale at ₦10,000,000 on QA 4 months; ₦3,000,000 confirmed | Paid ₦3,000,000, balance ₦7,000,000; the deposit paid, instalment 1 ₦1,000,000 of ₦2,000,000 | On track, Paid ₦3,000,000, Balance ₦7,000,000 | ✅ pass |
| 44.3 | Change it to ₦13,000,000 on QA 3 months, with a reason | The schedule shown first: the deposit and instalment 1 kept; 3 new instalments of ₦3,000,000 (₦13,000,000 − ₦4,000,000 kept = ₦9,000,000); paid ₦3,000,000, balance ₦10,000,000 | On track, Price ₦13,000,000, Paid ₦3,000,000, Balance ₦10,000,000 | ✅ pass |
| 44.4 | The buyer's timeline | Plan changed: price ₦10,000,000 → ₦13,000,000; Terms: QA 4 months → QA 3 months; the reason | As expected. | ✅ pass |
| 44.5 | ₦10,500,000 more confirmed | ₦13,500,000 against ₦13,000,000: Fully paid, paid ₦13,000,000, balance ₦0, credit ₦500,000 | Fully paid, Paid ₦13,000,000, Balance ₦0, Credit ₦500,000 | ✅ pass |
| 44.6 | Change it to ₦14,000,000 on QA 4 months, with a reason: the credit is applied | All 5 instalments kept (₦13,000,000); 4 new of ₦250,000 (₦1,000,000); the ₦500,000 credit pays instalments 5 and 6: paid ₦13,500,000, balance ₦500,000, no credit | On track, Price ₦14,000,000, Paid ₦13,500,000, Balance ₦500,000 | ✅ pass |

[Screenshot 44.6](screenshots/phase-4/phone-production/44-plan-change.webp)

#### 45. A payment confirmed on the wrong buyer's sale, moved to the right one with a reason (Owner/Admin only)

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 45.1 | Sign in the owner and Tunde; set up a QA estate | Dashboards; the estate exists | QA Money Rematch phone-production my2ibbmg | ✅ pass |
| 45.2 | Two buyers, each with a ₦10,000,000 sale | Both: paid ₦0, balance ₦10,000,000 | On track, Paid ₦0, Balance ₦10,000,000 | ✅ pass |
| 45.3 | ₦2,000,000 recorded and confirmed on the wrong buyer's sale | Wrong: paid ₦2,000,000, balance ₦8,000,000; right: paid ₦0 | On track, Paid ₦2,000,000, Balance ₦8,000,000 | ✅ pass |
| 45.4 | Tunde (a sales rep) opens the payment, then tries to move it through the API | No Move action; the API answers 403 (Owner/Admin only); nothing moves | Status 403. | ✅ pass |
| 45.5 | The owner moves it to the right buyer's sale, with a reason | Payment moved; wrong: paid ₦0, balance ₦10,000,000; right: paid ₦2,000,000, balance ₦8,000,000 | On track, Paid ₦0, Balance ₦10,000,000; On track, Paid ₦2,000,000, Balance ₦8,000,000 | ✅ pass |

[Screenshot 45.5](screenshots/phase-4/phone-production/45-rematch.webp)

#### 46. Part of a confirmed payment reversed, then the rest

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 46.1 | Sign in as the owner and set up a QA estate | Dashboard; the estate exists | QA Money Reverse phone-production my2ibbmg | ✅ pass |
| 46.2 | A ₦10,000,000 sale; ₦4,000,000 confirmed | Paid ₦4,000,000, balance ₦6,000,000 | On track, Paid ₦4,000,000, Balance ₦6,000,000 | ✅ pass |
| 46.3 | Reverse ₦1,500,000 of it, with a reason | Partly reversed; paid ₦2,500,000 (₦4,000,000 − ₦1,500,000), balance ₦7,500,000 | On track, Paid ₦2,500,000, Balance ₦7,500,000 | ✅ pass |
| 46.4 | Reverse the rest, ₦2,500,000, with a reason | The form offers up to ₦2,500,000; Reversed; paid ₦0, balance ₦10,000,000; nothing left to reverse | On track, Paid ₦0, Balance ₦10,000,000 | ✅ pass |

#### 47. Two partial refunds on one payment, then a third over the limit refused

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 47.1 | Sign in as the owner and set up a QA estate | Dashboard; the estate exists | QA Money Refund phone-production my2ibbmg | ✅ pass |
| 47.2 | A ₦10,000,000 sale; ₦4,000,000 confirmed | Paid ₦4,000,000, balance ₦6,000,000 | On track, Paid ₦4,000,000, Balance ₦6,000,000 | ✅ pass |
| 47.3 | Refund ₦1,000,000 (no credit, so from instalments) | Partly refunded; paid ₦3,000,000, balance ₦7,000,000 | On track, Paid ₦3,000,000, Balance ₦7,000,000 | ✅ pass |
| 47.4 | Refund ₦1,500,000 more | Paid ₦1,500,000 (₦4,000,000 − ₦2,500,000), balance ₦8,500,000 | On track, Paid ₦1,500,000, Balance ₦8,500,000 | ✅ pass |
| 47.5 | A third refund of ₦2,000,000: more than the ₦1,500,000 left | Refused: That is more than can be refunded from this payment.; nothing changes (two refunds; paid ₦1,500,000, balance ₦8,500,000) | On track, Paid ₦1,500,000, Balance ₦8,500,000 | ✅ pass |

#### 48. Money moved by hand from one instalment to another, with a reason (Q28, Owner/Admin only)

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 48.1 | Sign in the owner and Tunde; set up a QA estate | Dashboards; the estate exists | QA Money Move phone-production my2ibbmg | ✅ pass |
| 48.2 | A ₦10,000,000 sale; ₦3,000,000 confirmed | Deposit ₦2,000,000 paid; instalment 1 ₦1,000,000 of ₦2,000,000; paid ₦3,000,000, balance ₦7,000,000 | On track, Paid ₦3,000,000, Balance ₦7,000,000 | ✅ pass |
| 48.3 | Try to move ₦1,500,000 from the deposit to instalment 1 | Refused: That is more than the second instalment still owes. (it owes ₦1,000,000) | As expected. | ✅ pass |
| 48.4 | Move ₦500,000 instead | Deposit ₦1,500,000 of ₦2,000,000; instalment 1 ₦1,500,000 of ₦2,000,000; paid ₦3,000,000 and balance ₦7,000,000 unchanged | On track, Paid ₦3,000,000, Balance ₦7,000,000 | ✅ pass |
| 48.5 | The buyer's timeline | ₦500,000 moved from deposit to instalment 1, with the reason | As expected. | ✅ pass |
| 48.6 | Attack: Tunde moves money on the sale through the API | 403 (Owner/Admin only); nothing moves | Status 403. | ✅ pass |

[Screenshot 48.6](screenshots/phase-4/phone-production/48-move-money.webp)

#### 49. UI-M Part 2: FAB, cards, placeholders, auth pages, logo, search, sign-in, keyboard

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 49.1 | Sign in as the owner | Dashboard | As expected. | ✅ pass |
| 49.2 | A card says what it counts | Buyers by stage: 'Every buyer in the company, by the stage they're at now.'; Collected this month says confirmed payments, less reversals | As expected. | ✅ pass |
| 49.3 | The FAB collapses on scroll and nothing is hidden under it | Extended at the top; icon only (still named Add buyer) after scrolling down; extended again at the top; no text under it at the end of the list | Collapsed on scroll, expanded at the top, nothing under it at the end of the list. | ✅ pass |
| 49.4 | One Record a sale on a buyer page | Rita Ugo (no sale): exactly one Record a sale, and none in the Stage card | As expected. | ✅ pass |
| 49.5 | Placeholders, with labels still visible | Add a buyer: Full name 'e.g. Amaka Okafor', phone 'e.g. 0803 555 0100' (the market's example); every field's label visible; examples at 4.5:1 | As expected. | ✅ pass |
| 49.6 | The new logo and favicon | Header logo is the new Estapath logo; favicon.ico and icon.svg are served | favicon.ico 200, icon.svg 200. | ✅ pass |
| 49.7 | Global search finds a buyer, a sale and a payment | 'Bola Adebayo': her buyer page, sale A-9 and the SEED-ONTIME payments | As expected. | ✅ pass |
| 49.8 | A rep doesn't find another rep's buyer | Tunde searching 'Folake Adeyemi' (Ngozi's buyer), by name and by phone: nothing | Nothing for Folake; his own buyer Bola found. | ✅ pass |
| 49.9 | Another company finds nothing | Second Homes' owner searching Bola, A-9, SEED-ONTIME and her phone: nothing | As expected. | ✅ pass |
| 49.10 | Sign-in on a phone: the logo above the form, no brand panel | Logo above the form; the green panel hidden | As expected. | ✅ pass |
| 49.11 | Step-by-step sign-in: an unknown email reaches the password step | No request is sent on Continue; the password step shows the email; signing in says only 'Email or password is incorrect.' | Same message as for a wrong password on a real account. | ✅ pass |
| 49.12 | A locked email behaves as before | After 10 failed sign-ins: the password step as usual, then 'Too many sign-in attempts for this email. Please try again in 15 minutes.' | Shown: "Too many sign-in attempts for this email. Please try again in 15 minutes." | ✅ pass |
| 49.13 | Keyboard only: the bottom bar | Tab reaches Buyers in the menu; Enter opens the buyer list | 5 Tab presses. | ✅ pass |
| 49.14 | Keyboard only: search | Tab to search, type, Down arrow to the first result, Enter opens it | As expected. | ✅ pass |
| 49.15 | Keyboard only: the snackbar | A QA buyer moved to Contacted; Tab reaches Undo in the snackbar; Enter moves them back to Enquiry | As expected. | ✅ pass |

[Screenshot 49.10](screenshots/phase-4/phone-production/49-auth-split.webp) · [Screenshot 49.15](screenshots/phase-4/phone-production/49-keyboard.webp)

### Desktop (1280×800), production mode

123 steps: 123 passed, 0 failed, 0 with no screen.

#### 34. A buyer from Enquiry to Fully paid: stages by hand, then the sale and payments move them

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 34.1 | Sign in as the Demo Estates owner | Dashboard greets Adaeze | As expected. | ✅ pass |
| 34.2 | Set up this run's QA estate: 10 plots at ₦10,000,000 and the plan QA 4 months (as Phase 2 does through the screens) | The estate, its units and its plan exist | QA Money desktop-production my2kag63: M-1 to M-10, plan QA 4 months. | ✅ pass |
| 34.3 | Add the buyer | Enquiry | As expected. | ✅ pass |
| 34.4 | Move by hand: Contacted, Qualified, Negotiation | Each stage in the header; Purchased and later are not offered (Q32) | As expected. | ✅ pass |
| 34.5 | Record the sale: the schedule first, then save | Deposit ₦2,000,000 and 4 × ₦2,000,000, total ₦10,000,000; the buyer is Purchased | As expected. | ✅ pass |
| 34.6 | Record and confirm the deposit, ₦2,000,000 | Paid ₦2,000,000, balance ₦8,000,000; the buyer is Paying instalments | On track, Paid ₦2,000,000, Balance ₦8,000,000 | ✅ pass |
| 34.7 | Record and confirm the rest, ₦8,000,000 | Paid ₦10,000,000, balance ₦0, Fully paid; the buyer is Fully paid | Fully paid, Paid ₦10,000,000, Balance ₦0 | ✅ pass |

[Screenshot 34.5](screenshots/phase-4/desktop-production/34-purchased.webp) · [Screenshot 34.7](screenshots/phase-4/desktop-production/34-fully-paid.webp)

#### 35. Every money case through the screens, each figure checked against a hand calculation

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 35.1 | Sign in as the owner | Dashboard | As expected. | ✅ pass |
| 35.2 | A. Part payment: ₦1,500,000 confirmed | Paid ₦1,500,000, balance ₦8,500,000; the deposit part paid | On track, Paid ₦1,500,000, Balance ₦8,500,000 | ✅ pass |
| 35.3 | A. Overpayment: ₦9,000,000 confirmed | Paid ₦10,000,000, balance ₦0, credit ₦500,000, Fully paid | Fully paid, Paid ₦10,000,000, Balance ₦0, Credit ₦500,000 | ✅ pass |
| 35.4 | A. Refund the ₦500,000 credit (from credit only) | The refund is recorded with its payout; the sale has no credit left and is still fully paid | Fully paid, Paid ₦10,000,000, Balance ₦0 | ✅ pass |
| 35.5 | B. ₦2,000,000 confirmed, then reversed in full | Payment Reversed; the sale owes it again: paid ₦0, balance ₦10,000,000 | On track, Paid ₦0, Balance ₦10,000,000 | ✅ pass |
| 35.6 | C. ₦2,000,000 rejected with a reason | Rejected; the sale is unchanged: paid ₦0 | On track, Paid ₦0, Balance ₦10,000,000 | ✅ pass |
| 35.7 | C. Corrected to confirmed with a reason | Confirmed; both decisions in the history; paid ₦2,000,000, balance ₦8,000,000 | On track, Paid ₦2,000,000, Balance ₦8,000,000 | ✅ pass |
| 35.8 | C. Cancel the sale, then refund the ₦2,000,000 from instalments | Cancelled; the refund step offers ₦2,000,000; afterwards nothing is left to refund | As expected. | ✅ pass |
| 35.9 | D. A sale from 2026-09-25, instalments from 2026-10-25, nothing paid | Overdue ₦6,000,000 (deposit and 2 instalments); on Collections and the dashboard | As expected. | ✅ pass |
| 35.10 | D. ₦1,000,000 recorded (waiting) | Collections still lists it, with ₦1,000,000 waiting to be verified beside it (Q39: not enough to cover) | As expected. | ✅ pass |
| 35.11 | D. Confirm the ₦1,000,000 | Paid ₦1,000,000, overdue ₦5,000,000 | Overdue, Paid ₦1,000,000, Balance ₦9,000,000, Overdue ₦5,000,000 | ✅ pass |
| 35.12 | E. ₦1,000,000 with no buyer | It waits in Unmatched | As expected. | ✅ pass |
| 35.13 | E. Match it to the buyer, no sale, and confirm | Held on the buyer: ₦1,000,000 | As expected. | ✅ pass |
| 35.14 | E. Record a sale for that buyer: the held money is offered and applied | Paid ₦1,000,000 (on the deposit), balance ₦9,000,000 | On track, Paid ₦1,000,000, Balance ₦9,000,000 | ✅ pass |

[Screenshot 35.4](screenshots/phase-4/desktop-production/35-case-a.webp) · [Screenshot 35.11](screenshots/phase-4/desktop-production/35-case-d.webp)

#### 36. A sale on three past days, as corrected since and as recorded then

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 36.1 | Sign in as the owner | Dashboard | As expected. | ✅ pass |
| 36.2 | A sale from 2026-11-05 (instalments from 2026-12-05); the deposit paid on 2026-11-05; ₦2,000,000 paid on 2026-12-10 rejected, then corrected to confirmed | Today: paid ₦4,000,000, balance ₦6,000,000, nothing overdue | On track, Paid ₦4,000,000, Balance ₦6,000,000, Overdue ₦0 | ✅ pass |
| 36.3 | On 2026-11-15, as corrected since | Paid ₦2,000,000, balance ₦8,000,000, overdue ₦0 | 2026-11-15, as corrected since: paid ₦2,000,000, balance ₦8,000,000, overdue ₦0 | ✅ pass |
| 36.4 | On 2026-11-15, as recorded then | Paid ₦0, balance ₦10,000,000, overdue ₦2,000,000 | 2026-11-15, as recorded then: paid ₦0, balance ₦10,000,000, overdue ₦2,000,000 | ✅ pass |
| 36.5 | On 2026-12-15, as corrected since | Paid ₦4,000,000, balance ₦6,000,000, overdue ₦0 | 2026-12-15, as corrected since: paid ₦4,000,000, balance ₦6,000,000, overdue ₦0 | ✅ pass |
| 36.6 | On 2026-12-15, as recorded then | Paid ₦0, balance ₦10,000,000, overdue ₦4,000,000 | 2026-12-15, as recorded then: paid ₦0, balance ₦10,000,000, overdue ₦4,000,000 | ✅ pass |
| 36.7 | On 2026-12-24, as corrected since | Paid ₦4,000,000, balance ₦6,000,000, overdue ₦0 | 2026-12-24, as corrected since: paid ₦4,000,000, balance ₦6,000,000, overdue ₦0 | ✅ pass |
| 36.8 | On 2026-12-24, as recorded then | Paid ₦0, balance ₦10,000,000, overdue ₦4,000,000 | 2026-12-24, as recorded then: paid ₦0, balance ₦10,000,000, overdue ₦4,000,000 | ✅ pass |
| 36.9 | Back to today | The past view closes | As expected. | ✅ pass |

[Screenshot 36.8](screenshots/phase-4/desktop-production/36-as-of.webp)

#### 37. Two browsers confirm and reject the same payment at the same moment

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 37.1 | Sign the owner in on two browsers | Two dashboards | As expected. | ✅ pass |
| 37.2 | Confirm on one, reject on the other, at once | Exactly one decision stands; the other browser is told it was decided elsewhere | First: won; second: lost: This payment already has a verification outcome. Reload to see it.; both now show Confirmed. | ✅ pass |
| 37.3 | Confirm on both at once | One confirmation; the other is told it is already confirmed | First: lost: This payment already has a verification outcome. Reload to see it.; second: won; both now show Confirmed. | ✅ pass |
| 37.4 | The sale counts only what was confirmed | Paid matches the confirmed payments: each ₦2,000,000 | Confirmed ₦4,000,000, paid ₦4,000,000. | ✅ pass |

#### 38. Receipts: upload, view, duplicate warning, another company's address, a file that isn't an image

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 38.1 | Sign in the owner and the Second Homes owner | Dashboards | As expected. | ✅ pass |
| 38.2 | Record ₦2,000,000 with a photo of the receipt | Receipt added; shown on the form, then on the payment page | As expected. | ✅ pass |
| 38.3 | Add the same receipt to another payment | A warning names the first payment; once saved, both are flagged as possible duplicates | As expected. | ✅ pass |
| 38.4 | Choose a file that isn't an image (a PDF named .png) | Refused: A receipt must be a photo or screenshot (JPEG, PNG or WebP). | As expected. | ✅ pass |
| 38.5 | Second Homes types the payment's address | Payment not found.; no receipt shown | As expected. | ✅ pass |
| 38.6 | Attack: Second Homes asks for the receipt file by its id | 404, no bytes | Status 404. | ✅ pass |

[Screenshot 38.2](screenshots/phase-4/desktop-production/38-receipt.webp)

#### 39. Record payments (Tunde), no payment permissions (Ngozi), and the Owner/Admin-only steps

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 39.1 | Sign in Tunde and Ngozi | Dashboards | As expected. | ✅ pass |
| 39.2 | Tunde (record payments) records money with no buyer | Saved, waiting; he sees no Confirm or Reject | As expected. | ✅ pass |
| 39.3 | Tunde opens the reverse and refund pages by address | No access to either | As expected. | ✅ pass |
| 39.4 | Attack: Tunde confirms, reverses, refunds and records a sale through the API | 403 for each | Status codes: 403, 403, 403. | ✅ pass |
| 39.5 | Ngozi (no payment permissions) has no Payments menu, and the page says so | No menu item; Your role doesn't include payments. | As expected. | ✅ pass |
| 39.6 | Ngozi opens Collections | Her own buyers only: the seeded Sola Martins is overdue; no downloads | As expected. | ✅ pass |
| 39.7 | Tunde opens a QA sale by address (not his buyer) | Sale not found. | As expected. | ✅ pass |

#### 40. Another company's money, operators, unknown keys, script in fields, replayed keys

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 40.1 | Sign in the Demo owner and the Second Homes owner | Dashboards | As expected. | ✅ pass |
| 40.2 | Second Homes types a Demo sale's address | Sale not found. | As expected. | ✅ pass |
| 40.3 | Attack: Second Homes calls the money APIs with Demo ids | 404 for every read and write | Status codes: 404, 404, 404, 404, 404, 404, 404. | ✅ pass |
| 40.4 | Attack: operators and unknown keys in money requests | 400 for each; nothing recorded | Status codes: 400, 400, 400, 400, 400, 400, 400, 400. | ✅ pass |
| 40.5 | A replayed Idempotency-Key returns the first payment, not a second one | Same payment id; one payment saved | Both answers name 6b2e021d0e41d0220de07812. | ✅ pass |
| 40.6 | Script typed as a reference and a sender's name | Shown as plain text on the payment and in the queue; no script runs | As expected. | ✅ pass |
| 40.7 | A negative or empty amount in the form | Please enter the amount as a number above zero | As expected. | ✅ pass |

#### 41. The seeded sales and payments (spec §11) show the figures worked out by hand; read only

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 41.1 | Sign in as the owner | Dashboard | First instalments due: Bola Adebayo 2026-12-24; Emeka Nwachukwu 2026-12-19; Sola Martins 2026-10-14. | ✅ pass |
| 41.2 | Bola Adebayo: Deposit, and a payment rejected then corrected | On track; Paid ₦5,375,000, Balance ₦9,625,000, Overdue ₦0 | On track, Paid ₦5,375,000, Balance ₦9,625,000, Overdue ₦0 | ✅ pass |
| 41.3 | Emeka Nwachukwu: Partly paid: ₦5,000,000 on the deposit and instalment 1 | Overdue; Paid ₦5,000,000, Balance ₦10,000,000, Overdue ₦375,000, Next due ₦875,000 | Overdue, Paid ₦5,000,000, Balance ₦10,000,000, Overdue ₦375,000, Next due ₦875,000 | ✅ pass |
| 41.4 | Sola Martins: Overdue: 3 instalments of ₦875,000; one payment reversed | Overdue; Paid ₦4,500,000, Balance ₦10,500,000, Overdue ₦2,625,000 | Overdue, Paid ₦4,500,000, Balance ₦10,500,000, Overdue ₦2,625,000 | ✅ pass |
| 41.5 | Kunle Adeyemi: Overpaid: ₦15,500,000 on ₦15,000,000 | Fully paid; Paid ₦15,000,000, Balance ₦0, Credit ₦500,000 | Fully paid, Paid ₦15,000,000, Balance ₦0, Credit ₦500,000 | ✅ pass |
| 41.6 | Grace Okon: Fully paid outright | Fully paid; Paid ₦18,500,000, Balance ₦0 | Fully paid, Paid ₦18,500,000, Balance ₦0 | ✅ pass |
| 41.7 | Musa Danjuma: Cancelled; the deposit refunded | Cancelled; Paid ₦0 | Cancelled, Paid ₦0 | ✅ pass |
| 41.8 | Sola Martins' payments | Confirmed deposit, a reversed payment, and ₦500,000 with a receipt waiting to be verified | As expected. | ✅ pass |
| 41.9 | Rita Ugo: money held with no sale | No sale; recording one offers her ₦1,000,000 (Q23); the form is left without saving | As expected. | ✅ pass |
| 41.10 | Payments: the seeded unmatched money and the waiting receipt | Unmatched lists ₦250,000 from J. Okoro; To verify lists Sola's ₦500,000 | As expected. | ✅ pass |
| 41.11 | Collections lists Sola Martins, not covered by the smaller pending payment (Q39) | ₦2,625,000 overdue, ₦500,000 waiting beside it, rep Ngozi Eze | As expected. | ✅ pass |
| 41.12 | Download payments and sales with balances | Both files; the seeded payments by reference; Sola's sale with its overdue figure | As expected. | ✅ pass |

[Screenshot 41.8](screenshots/phase-4/desktop-production/41-seeded-overdue.webp) · [Screenshot 41.11](screenshots/phase-4/desktop-production/41-collections.webp)

#### 42. Accessibility of the Phase 4 screens

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 42.1 | Sign in as the owner | Dashboard | As expected. | ✅ pass |
| 42.2 | Payments (To verify): labels, button names, visible focus | Every field labelled, every button named, focus visible on everything reachable with Tab | As expected. | ✅ pass |
| 42.3 | Record a payment: labels, button names, visible focus | Every field labelled, every button named, focus visible on everything reachable with Tab | As expected. | ✅ pass |
| 42.4 | A payment with the reject form open: labels, button names, visible focus | Every field labelled, every button named, focus visible on everything reachable with Tab | As expected. | ✅ pass |
| 42.5 | A sale's page: labels, button names, visible focus | Every field labelled, every button named, focus visible on everything reachable with Tab | As expected. | ✅ pass |
| 42.6 | Refund money: labels, button names, visible focus | Every field labelled, every button named, focus visible on everything reachable with Tab | As expected. | ✅ pass |
| 42.7 | Collections: labels, button names, visible focus | Every field labelled, every button named, focus visible on everything reachable with Tab | As expected. | ✅ pass |
| 42.8 | Confirm a payment with the keyboard only | Tab to Confirm, Enter confirms | As expected. | ✅ pass |

#### 43. Request times of the Phase 4 screens

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 43.1 | Sign in as the owner | Dashboard | As expected. | ✅ pass |
| 43.2 | Open Collections | One request: figures and the overdue list | GET /collections (web server); on screen after 0.9 s | ✅ pass |
| 43.3 | Open Payments (To verify) | The queue in one request | GET /files/receipts/:id 127 ms; GET /files/receipts/:id 127 ms; GET /organizations/current/market (web server); GET /payments (web server); on screen after 0.1 s | ✅ pass |
| 43.4 | Open a sale | The sale, its payments | GET /sales/:id (web server); GET /auth/me (web server); GET /sales/:id/payments (web server); GET /organizations/current/market (web server); on screen after 0.6 s | ✅ pass |
| 43.5 | Record a payment on a QA sale | One upload-free write | GET /sales/:id 25 ms; POST /payments 60 ms; GET /payments/:id 11 ms; GET /auth/me (web server); GET /sales/:id/payments (web server); GET /organizations/current/market (web server); GET /sales/:id (web server); on screen after 0.8 s | ✅ pass |
| 43.6 | Reject it (the QA sale is fully paid; nothing else changes) | One write | GET /organizations/current/market 89 ms; GET /payments/:id 95 ms; POST /payments/:id/reject 90 ms; GET /auth/me (web server); on screen after 1.2 s | ✅ pass |
| 43.7 | A sale as of a past day | One request | GET /sales/:id/position 32 ms; GET /auth/me (web server); GET /sales/:id (web server); GET /sales/:id/payments (web server); GET /organizations/current/market (web server); on screen after 0.4 s | ✅ pass |
| 43.8 | Home with the collections figures | The dashboard in one request | GET /dashboard (web server); on screen after 0.9 s | ✅ pass |

#### 44. A plan change through the screens: price and terms changed with a reason, kept instalments, credit applied

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 44.1 | Sign in as the owner and set up a QA estate with the plans QA 4 months and QA 3 months | Dashboard; the estate exists | QA Money Plan desktop-production my2kag63 | ✅ pass |
| 44.2 | A sale at ₦10,000,000 on QA 4 months; ₦3,000,000 confirmed | Paid ₦3,000,000, balance ₦7,000,000; the deposit paid, instalment 1 ₦1,000,000 of ₦2,000,000 | On track, Paid ₦3,000,000, Balance ₦7,000,000 | ✅ pass |
| 44.3 | Change it to ₦13,000,000 on QA 3 months, with a reason | The schedule shown first: the deposit and instalment 1 kept; 3 new instalments of ₦3,000,000 (₦13,000,000 − ₦4,000,000 kept = ₦9,000,000); paid ₦3,000,000, balance ₦10,000,000 | On track, Price ₦13,000,000, Paid ₦3,000,000, Balance ₦10,000,000 | ✅ pass |
| 44.4 | The buyer's timeline | Plan changed: price ₦10,000,000 → ₦13,000,000; Terms: QA 4 months → QA 3 months; the reason | As expected. | ✅ pass |
| 44.5 | ₦10,500,000 more confirmed | ₦13,500,000 against ₦13,000,000: Fully paid, paid ₦13,000,000, balance ₦0, credit ₦500,000 | Fully paid, Paid ₦13,000,000, Balance ₦0, Credit ₦500,000 | ✅ pass |
| 44.6 | Change it to ₦14,000,000 on QA 4 months, with a reason: the credit is applied | All 5 instalments kept (₦13,000,000); 4 new of ₦250,000 (₦1,000,000); the ₦500,000 credit pays instalments 5 and 6: paid ₦13,500,000, balance ₦500,000, no credit | On track, Price ₦14,000,000, Paid ₦13,500,000, Balance ₦500,000 | ✅ pass |

[Screenshot 44.6](screenshots/phase-4/desktop-production/44-plan-change.webp)

#### 45. A payment confirmed on the wrong buyer's sale, moved to the right one with a reason (Owner/Admin only)

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 45.1 | Sign in the owner and Tunde; set up a QA estate | Dashboards; the estate exists | QA Money Rematch desktop-production my2kag63 | ✅ pass |
| 45.2 | Two buyers, each with a ₦10,000,000 sale | Both: paid ₦0, balance ₦10,000,000 | On track, Paid ₦0, Balance ₦10,000,000 | ✅ pass |
| 45.3 | ₦2,000,000 recorded and confirmed on the wrong buyer's sale | Wrong: paid ₦2,000,000, balance ₦8,000,000; right: paid ₦0 | On track, Paid ₦2,000,000, Balance ₦8,000,000 | ✅ pass |
| 45.4 | Tunde (a sales rep) opens the payment, then tries to move it through the API | No Move action; the API answers 403 (Owner/Admin only); nothing moves | Status 403. | ✅ pass |
| 45.5 | The owner moves it to the right buyer's sale, with a reason | Payment moved; wrong: paid ₦0, balance ₦10,000,000; right: paid ₦2,000,000, balance ₦8,000,000 | On track, Paid ₦0, Balance ₦10,000,000; On track, Paid ₦2,000,000, Balance ₦8,000,000 | ✅ pass |

[Screenshot 45.5](screenshots/phase-4/desktop-production/45-rematch.webp)

#### 46. Part of a confirmed payment reversed, then the rest

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 46.1 | Sign in as the owner and set up a QA estate | Dashboard; the estate exists | QA Money Reverse desktop-production my2kag63 | ✅ pass |
| 46.2 | A ₦10,000,000 sale; ₦4,000,000 confirmed | Paid ₦4,000,000, balance ₦6,000,000 | On track, Paid ₦4,000,000, Balance ₦6,000,000 | ✅ pass |
| 46.3 | Reverse ₦1,500,000 of it, with a reason | Partly reversed; paid ₦2,500,000 (₦4,000,000 − ₦1,500,000), balance ₦7,500,000 | On track, Paid ₦2,500,000, Balance ₦7,500,000 | ✅ pass |
| 46.4 | Reverse the rest, ₦2,500,000, with a reason | The form offers up to ₦2,500,000; Reversed; paid ₦0, balance ₦10,000,000; nothing left to reverse | On track, Paid ₦0, Balance ₦10,000,000 | ✅ pass |

#### 47. Two partial refunds on one payment, then a third over the limit refused

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 47.1 | Sign in as the owner and set up a QA estate | Dashboard; the estate exists | QA Money Refund desktop-production my2kag63 | ✅ pass |
| 47.2 | A ₦10,000,000 sale; ₦4,000,000 confirmed | Paid ₦4,000,000, balance ₦6,000,000 | On track, Paid ₦4,000,000, Balance ₦6,000,000 | ✅ pass |
| 47.3 | Refund ₦1,000,000 (no credit, so from instalments) | Partly refunded; paid ₦3,000,000, balance ₦7,000,000 | On track, Paid ₦3,000,000, Balance ₦7,000,000 | ✅ pass |
| 47.4 | Refund ₦1,500,000 more | Paid ₦1,500,000 (₦4,000,000 − ₦2,500,000), balance ₦8,500,000 | On track, Paid ₦1,500,000, Balance ₦8,500,000 | ✅ pass |
| 47.5 | A third refund of ₦2,000,000: more than the ₦1,500,000 left | Refused: That is more than can be refunded from this payment.; nothing changes (two refunds; paid ₦1,500,000, balance ₦8,500,000) | On track, Paid ₦1,500,000, Balance ₦8,500,000 | ✅ pass |

#### 48. Money moved by hand from one instalment to another, with a reason (Q28, Owner/Admin only)

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 48.1 | Sign in the owner and Tunde; set up a QA estate | Dashboards; the estate exists | QA Money Move desktop-production my2kag63 | ✅ pass |
| 48.2 | A ₦10,000,000 sale; ₦3,000,000 confirmed | Deposit ₦2,000,000 paid; instalment 1 ₦1,000,000 of ₦2,000,000; paid ₦3,000,000, balance ₦7,000,000 | On track, Paid ₦3,000,000, Balance ₦7,000,000 | ✅ pass |
| 48.3 | Try to move ₦1,500,000 from the deposit to instalment 1 | Refused: That is more than the second instalment still owes. (it owes ₦1,000,000) | As expected. | ✅ pass |
| 48.4 | Move ₦500,000 instead | Deposit ₦1,500,000 of ₦2,000,000; instalment 1 ₦1,500,000 of ₦2,000,000; paid ₦3,000,000 and balance ₦7,000,000 unchanged | On track, Paid ₦3,000,000, Balance ₦7,000,000 | ✅ pass |
| 48.5 | The buyer's timeline | ₦500,000 moved from deposit to instalment 1, with the reason | As expected. | ✅ pass |
| 48.6 | Attack: Tunde moves money on the sale through the API | 403 (Owner/Admin only); nothing moves | Status 403. | ✅ pass |

[Screenshot 48.6](screenshots/phase-4/desktop-production/48-move-money.webp)

#### 49. UI-M Part 2: FAB, cards, placeholders, auth pages, logo, search, sign-in, keyboard

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 49.1 | Sign in as the owner | Dashboard | As expected. | ✅ pass |
| 49.2 | A card says what it counts | Buyers by stage: 'Every buyer in the company, by the stage they're at now.'; Collected this month says confirmed payments, less reversals | As expected. | ✅ pass |
| 49.3 | Add buyer is a header button (no FAB on a desktop) | One Add buyer button in the header; no FAB | As expected. | ✅ pass |
| 49.4 | One Record a sale on a buyer page | Rita Ugo (no sale): exactly one Record a sale, and none in the Stage card | As expected. | ✅ pass |
| 49.5 | Placeholders, with labels still visible | Add a buyer: Full name 'e.g. Amaka Okafor', phone 'e.g. 0803 555 0100' (the market's example); every field's label visible; examples at 4.5:1 | As expected. | ✅ pass |
| 49.6 | The new logo and favicon | Header logo is the new Estapath logo; favicon.ico and icon.svg are served | favicon.ico 200, icon.svg 200. | ✅ pass |
| 49.7 | Global search finds a buyer, a sale and a payment | 'Bola Adebayo': her buyer page, sale A-9 and the SEED-ONTIME payments | As expected. | ✅ pass |
| 49.8 | A rep doesn't find another rep's buyer | Tunde searching 'Folake Adeyemi' (Ngozi's buyer), by name and by phone: nothing | Nothing for Folake; his own buyer Bola found. | ✅ pass |
| 49.9 | Another company finds nothing | Second Homes' owner searching Bola, A-9, SEED-ONTIME and her phone: nothing | As expected. | ✅ pass |
| 49.10 | Sign-in on a desktop: the split screen | Green panel with the logo, headline and three value points beside the form | As expected. | ✅ pass |
| 49.11 | Step-by-step sign-in: an unknown email reaches the password step | No request is sent on Continue; the password step shows the email; signing in says only 'Email or password is incorrect.' | Same message as for a wrong password on a real account. | ✅ pass |
| 49.12 | A locked email behaves as before | After 10 failed sign-ins: the password step as usual, then 'Too many sign-in attempts for this email. Please try again in 15 minutes.' | Shown: "Too many sign-in attempts for this email. Please try again in 15 minutes." | ✅ pass |
| 49.13 | Keyboard only: the menu | Tab reaches Buyers in the menu; Enter opens the buyer list | 5 Tab presses. | ✅ pass |
| 49.14 | Keyboard only: search | Tab to search, type, Down arrow to the first result, Enter opens it | As expected. | ✅ pass |
| 49.15 | Keyboard only: the snackbar | A QA buyer moved to Contacted; Tab reaches Undo in the snackbar; Enter moves them back to Enquiry | As expected. | ✅ pass |

[Screenshot 49.10](screenshots/phase-4/desktop-production/49-auth-split.webp) · [Screenshot 49.15](screenshots/phase-4/desktop-production/49-keyboard.webp)

<!-- results-production:end -->
