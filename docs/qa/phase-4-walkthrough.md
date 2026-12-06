**File: `docs/qa/phase-4-walkthrough.md`**

# Phase 4 walkthrough

A real user's run through Phase 4 (sales and schedules, payments recorded, verified, rejected, corrected, reversed and refunded, money held on a buyer, the "as of" view, receipts, collections and the two downloads). The Owner/Admin, both sales reps and another company each take part, on a phone (390×844, slow 3G) and a desktop (1280×800). Scenarios 34–43 are in `e2e/walkthrough/phase-4.spec.ts`; screenshots are in `screenshots/phase-4/`.

**The money rule.** Every money scenario makes its own QA estate ("QA Money <screen> <run>", plots M-1 to M-10 at ₦10,000,000, the plan "QA 4 months": ₦2,000,000 deposit, then 4 × ₦2,000,000 monthly), its own QA buyers, sales and payments. The seeded sales and payments (RUNBOOK §5, references `SEED-…`) are only read: no step records on, confirms, rejects, reverses, refunds, matches or re-allocates them, and none changes or cancels a seeded sale. The design shots open the record-a-sale and refund forms on seeded buyers and leave without saving.

**How far this run goes.** The phase-4 walkthrough below ran on the Docker development stack against `estapath-test`, phone and desktop, with 0 failed steps. It ran without `npm run walkthrough`'s reset, because the reset's database user (`WALKTHROUGH_RESET_MONGODB_URI`) fails with "bad auth". The full verification (phases 1–4 from the reset, development and production mode) waits for that login; its results go in the same tables.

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

Saving a sale took 7–10 s and confirming a payment 9–12 s in the API's log. The browser gives up after 15 s ("Service temporarily unavailable" with Try again), and twice that night it did: once saving a sale and once confirming. Each time the app showed the message as designed, nothing was half-saved (the payment stayed Waiting to be verified), and the step passed when run again. See question 1.

## Results

<!-- results:start -->
_Generated by `npm run walkthrough` on 2026-12-06 01:39 UTC._

### Phone (390×844, slow 3G)

82 steps: 82 passed, 0 failed, 0 with no screen.

#### 34. A buyer from Enquiry to Fully paid: stages by hand, then the sale and payments move them

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 34.1 | Sign in as the Demo Estates owner | Dashboard greets Adaeze | As expected. | ✅ pass |
| 34.2 | Set up this run's QA estate: 10 plots at ₦10,000,000 and the plan QA 4 months (as Phase 2 does through the screens) | The estate, its units and its plan exist | QA Money phone mxb554ig: M-1 to M-10, plan QA 4 months. | ✅ pass |
| 34.3 | Add the buyer | Enquiry | As expected. | ✅ pass |
| 34.4 | Move by hand: Contacted, Qualified, Negotiation | Each stage in the header; Purchased and later are not offered (Q32) | As expected. | ✅ pass |
| 34.5 | Record the sale: the schedule first, then save | Deposit ₦2,000,000 and 4 × ₦2,000,000, total ₦10,000,000; the buyer is Purchased | As expected. | ✅ pass |
| 34.6 | Record and confirm the deposit, ₦2,000,000 | Paid ₦2,000,000, balance ₦8,000,000; the buyer is Paying instalments | On track, Paid ₦2,000,000, Balance ₦8,000,000 | ✅ pass |
| 34.7 | Record and confirm the rest, ₦8,000,000 | Paid ₦10,000,000, balance ₦0, Fully paid; the buyer is Fully paid | Fully paid, Paid ₦10,000,000, Balance ₦0 | ✅ pass |

[Screenshot 34.5](screenshots/phase-4/phone/34-purchased.png) · [Screenshot 34.7](screenshots/phase-4/phone/34-fully-paid.png)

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
| 35.9 | D. A sale from 2026-09-06, instalments from 2026-10-06, nothing paid | Overdue ₦6,000,000 (deposit and 2 instalments); on Collections and the dashboard | As expected. | ✅ pass |
| 35.10 | D. ₦1,000,000 recorded (waiting) | Collections still lists it, with ₦1,000,000 waiting to be verified beside it (Q39: not enough to cover) | As expected. | ✅ pass |
| 35.11 | D. Confirm the ₦1,000,000 | Paid ₦1,000,000, overdue ₦5,000,000 | Overdue, Paid ₦1,000,000, Balance ₦9,000,000, Overdue ₦5,000,000 | ✅ pass |
| 35.12 | E. ₦1,000,000 with no buyer | It waits in Unmatched | As expected. | ✅ pass |
| 35.13 | E. Match it to the buyer, no sale, and confirm | Held on the buyer: ₦1,000,000 | As expected. | ✅ pass |
| 35.14 | E. Record a sale for that buyer: the held money is offered and applied | Paid ₦1,000,000 (on the deposit), balance ₦9,000,000 | On track, Paid ₦1,000,000, Balance ₦9,000,000 | ✅ pass |

[Screenshot 35.4](screenshots/phase-4/phone/35-case-a.png) · [Screenshot 35.11](screenshots/phase-4/phone/35-case-d.png)

#### 36. A sale on three past days, as corrected since and as recorded then

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 36.1 | Sign in as the owner | Dashboard | As expected. | ✅ pass |
| 36.2 | A sale from 2026-10-17 (instalments from 2026-11-16); the deposit paid on 2026-10-17; ₦2,000,000 paid on 2026-11-21 rejected, then corrected to confirmed | Today: paid ₦4,000,000, balance ₦6,000,000, nothing overdue | On track, Paid ₦4,000,000, Balance ₦6,000,000, Overdue ₦0 | ✅ pass |
| 36.3 | On 2026-10-27, as corrected since | Paid ₦2,000,000, balance ₦8,000,000, overdue ₦0 | 2026-10-27, as corrected since: paid ₦2,000,000, balance ₦8,000,000, overdue ₦0 | ✅ pass |
| 36.4 | On 2026-10-27, as recorded then | Paid ₦0, balance ₦10,000,000, overdue ₦2,000,000 | 2026-10-27, as recorded then: paid ₦0, balance ₦10,000,000, overdue ₦2,000,000 | ✅ pass |
| 36.5 | On 2026-11-26, as corrected since | Paid ₦4,000,000, balance ₦6,000,000, overdue ₦0 | 2026-11-26, as corrected since: paid ₦4,000,000, balance ₦6,000,000, overdue ₦0 | ✅ pass |
| 36.6 | On 2026-11-26, as recorded then | Paid ₦0, balance ₦10,000,000, overdue ₦4,000,000 | 2026-11-26, as recorded then: paid ₦0, balance ₦10,000,000, overdue ₦4,000,000 | ✅ pass |
| 36.7 | On 2026-12-05, as corrected since | Paid ₦4,000,000, balance ₦6,000,000, overdue ₦0 | 2026-12-05, as corrected since: paid ₦4,000,000, balance ₦6,000,000, overdue ₦0 | ✅ pass |
| 36.8 | On 2026-12-05, as recorded then | Paid ₦0, balance ₦10,000,000, overdue ₦4,000,000 | 2026-12-05, as recorded then: paid ₦0, balance ₦10,000,000, overdue ₦4,000,000 | ✅ pass |
| 36.9 | Back to today | The past view closes | As expected. | ✅ pass |

[Screenshot 36.8](screenshots/phase-4/phone/36-as-of.png)

#### 37. Two browsers confirm and reject the same payment at the same moment

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 37.1 | Sign the owner in on two browsers | Two dashboards | As expected. | ✅ pass |
| 37.2 | Confirm on one, reject on the other, at once | Exactly one decision stands; the other browser is told it was decided elsewhere | First: lost: This payment already has a verification outcome. Reload to see it.; second: won; both now show Rejected. | ✅ pass |
| 37.3 | Confirm on both at once | One confirmation; the other is told it is already confirmed | First: won; second: lost: This payment already has a verification outcome. Reload to see it.; both now show Confirmed. | ✅ pass |
| 37.4 | The sale counts only what was confirmed | Paid matches the confirmed payments: each ₦2,000,000 | Confirmed ₦2,000,000, paid ₦2,000,000. | ✅ pass |

#### 38. Receipts: upload, view, duplicate warning, another company's address, a file that isn't an image

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 38.1 | Sign in the owner and the Second Homes owner | Dashboards | As expected. | ✅ pass |
| 38.2 | Record ₦2,000,000 with a photo of the receipt | Receipt added; shown on the form, then on the payment page | As expected. | ✅ pass |
| 38.3 | Add the same receipt to another payment | A warning names the first payment; once saved, both are flagged as possible duplicates | As expected. | ✅ pass |
| 38.4 | Choose a file that isn't an image (a PDF named .png) | Refused: A receipt must be a photo or screenshot (JPEG, PNG or WebP). | As expected. | ✅ pass |
| 38.5 | Second Homes types the payment's address | Payment not found.; no receipt shown | As expected. | ✅ pass |
| 38.6 | Attack: Second Homes asks for the receipt file by its id | 404, no bytes | Status 404. | ✅ pass |

[Screenshot 38.2](screenshots/phase-4/phone/38-receipt.png)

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
| 40.5 | A replayed Idempotency-Key returns the first payment, not a second one | Same payment id; one payment saved | Both answers name 6b14b8723d8e8dce2999a23b. | ✅ pass |
| 40.6 | Script typed as a reference and a sender's name | Shown as plain text on the payment and in the queue; no script runs | As expected. | ✅ pass |
| 40.7 | A negative or empty amount in the form | Please enter the amount as a number above zero | As expected. | ✅ pass |

#### 41. The seeded sales and payments (spec §11) show the figures worked out by hand; read only

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 41.1 | Sign in as the owner | Dashboard | First instalments due: Bola Adebayo 2026-12-15; Emeka Nwachukwu 2026-12-10; Sola Martins 2026-10-05. | ✅ pass |
| 41.2 | Bola Adebayo: Deposit, and a payment rejected then corrected | On track; Paid ₦5,375,000, Balance ₦9,625,000, Overdue ₦0 | On track, Paid ₦5,375,000, Balance ₦9,625,000, Overdue ₦0 | ✅ pass |
| 41.3 | Emeka Nwachukwu: Partly paid: ₦5,000,000 on the deposit and instalment 1 | On track; Paid ₦5,000,000, Balance ₦10,000,000, Overdue ₦0, Next due ₦375,000 | On track, Paid ₦5,000,000, Balance ₦10,000,000, Overdue ₦0, Next due ₦375,000 | ✅ pass |
| 41.4 | Sola Martins: Overdue: 3 instalments of ₦875,000; one payment reversed | Overdue; Paid ₦4,500,000, Balance ₦10,500,000, Overdue ₦2,625,000 | Overdue, Paid ₦4,500,000, Balance ₦10,500,000, Overdue ₦2,625,000 | ✅ pass |
| 41.5 | Kunle Adeyemi: Overpaid: ₦15,500,000 on ₦15,000,000 | Fully paid; Paid ₦15,000,000, Balance ₦0, Credit ₦500,000 | Fully paid, Paid ₦15,000,000, Balance ₦0, Credit ₦500,000 | ✅ pass |
| 41.6 | Grace Okon: Fully paid outright | Fully paid; Paid ₦18,500,000, Balance ₦0 | Fully paid, Paid ₦18,500,000, Balance ₦0 | ✅ pass |
| 41.7 | Musa Danjuma: Cancelled; the deposit refunded | Cancelled; Paid ₦0 | Cancelled, Paid ₦0 | ✅ pass |
| 41.8 | Sola Martins' payments | Confirmed deposit, a reversed payment, and ₦500,000 with a receipt waiting to be verified | As expected. | ✅ pass |
| 41.9 | Rita Ugo: money held with no sale | No sale; recording one offers her ₦1,000,000 (Q23); the form is left without saving | As expected. | ✅ pass |
| 41.10 | Payments: the seeded unmatched money and the waiting receipt | Unmatched lists ₦250,000 from J. Okoro; To verify lists Sola's ₦500,000 | As expected. | ✅ pass |
| 41.11 | Collections lists Sola Martins, not covered by the smaller pending payment (Q39) | ₦2,625,000 overdue, ₦500,000 waiting beside it, rep Ngozi Eze | As expected. | ✅ pass |
| 41.12 | Download payments and sales with balances | Both files; the seeded payments by reference; Sola's sale with its overdue figure | As expected. | ✅ pass |

[Screenshot 41.8](screenshots/phase-4/phone/41-seeded-overdue.png) · [Screenshot 41.11](screenshots/phase-4/phone/41-collections.png)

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
| 43.2 | Open Collections | One request: figures and the overdue list | GET /dashboard 2278 ms; GET /collections 1979 ms | ✅ pass |
| 43.3 | Open Payments (To verify) | The queue in one request | GET /organizations/current/market 487 ms; GET /payments 1980 ms; GET /files/receipts/:id 557 ms; GET /files/receipts/:id 594 ms; GET /files/receipts/:id 617 ms; GET /files/receipts/:id 650 ms; GET /files/receipts/:id 682 ms; GET /files/receipts/:id 705 ms; GET /files/receipts/:id 1053 ms; GET /files/receipts/:id 1082 ms; GET /files/receipts/:id 1142 ms | ✅ pass |
| 43.4 | Open a sale | The sale, its payments | GET /auth/me 445 ms; GET /organizations/current/market 429 ms; GET /sales/:id 1432 ms; GET /sales/:id/payments 1974 ms | ✅ pass |
| 43.5 | Record a payment on a QA sale | One upload-free write | GET /auth/me 429 ms; GET /organizations/current/market 496 ms; GET /sales/:id 1464 ms; GET /organizations/current/market 502 ms; GET /sales/:id/payments 2012 ms; GET /sales/:id 1234 ms; POST /payments 5998 ms; GET /organizations/current/market 418 ms; GET /payments/:id 2214 ms | ✅ pass |
| 43.6 | Reject it (the QA sale is fully paid; nothing else changes) | One write | GET /auth/me 441 ms; GET /organizations/current/market 424 ms; GET /payments/:id 2338 ms; POST /payments/:id/reject 6242 ms | ✅ pass |
| 43.7 | A sale as of a past day | One request | GET /auth/me 427 ms; GET /organizations/current/market 438 ms; GET /sales/:id 1439 ms; GET /sales/:id/payments 2058 ms; GET /sales/:id/position 2131 ms | ✅ pass |
| 43.8 | Home with the collections figures | The dashboard in one request | GET /dashboard 2213 ms | ✅ pass |

### Desktop (1280×800)

82 steps: 82 passed, 0 failed, 0 with no screen.

#### 34. A buyer from Enquiry to Fully paid: stages by hand, then the sale and payments move them

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 34.1 | Sign in as the Demo Estates owner | Dashboard greets Adaeze | As expected. | ✅ pass |
| 34.2 | Set up this run's QA estate: 10 plots at ₦10,000,000 and the plan QA 4 months (as Phase 2 does through the screens) | The estate, its units and its plan exist | QA Money desktop mxb5shcy: M-1 to M-10, plan QA 4 months. | ✅ pass |
| 34.3 | Add the buyer | Enquiry | As expected. | ✅ pass |
| 34.4 | Move by hand: Contacted, Qualified, Negotiation | Each stage in the header; Purchased and later are not offered (Q32) | As expected. | ✅ pass |
| 34.5 | Record the sale: the schedule first, then save | Deposit ₦2,000,000 and 4 × ₦2,000,000, total ₦10,000,000; the buyer is Purchased | As expected. | ✅ pass |
| 34.6 | Record and confirm the deposit, ₦2,000,000 | Paid ₦2,000,000, balance ₦8,000,000; the buyer is Paying instalments | On track, Paid ₦2,000,000, Balance ₦8,000,000 | ✅ pass |
| 34.7 | Record and confirm the rest, ₦8,000,000 | Paid ₦10,000,000, balance ₦0, Fully paid; the buyer is Fully paid | Fully paid, Paid ₦10,000,000, Balance ₦0 | ✅ pass |

[Screenshot 34.5](screenshots/phase-4/desktop/34-purchased.png) · [Screenshot 34.7](screenshots/phase-4/desktop/34-fully-paid.png)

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
| 35.9 | D. A sale from 2026-09-06, instalments from 2026-10-06, nothing paid | Overdue ₦6,000,000 (deposit and 2 instalments); on Collections and the dashboard | As expected. | ✅ pass |
| 35.10 | D. ₦1,000,000 recorded (waiting) | Collections still lists it, with ₦1,000,000 waiting to be verified beside it (Q39: not enough to cover) | As expected. | ✅ pass |
| 35.11 | D. Confirm the ₦1,000,000 | Paid ₦1,000,000, overdue ₦5,000,000 | Overdue, Paid ₦1,000,000, Balance ₦9,000,000, Overdue ₦5,000,000 | ✅ pass |
| 35.12 | E. ₦1,000,000 with no buyer | It waits in Unmatched | As expected. | ✅ pass |
| 35.13 | E. Match it to the buyer, no sale, and confirm | Held on the buyer: ₦1,000,000 | As expected. | ✅ pass |
| 35.14 | E. Record a sale for that buyer: the held money is offered and applied | Paid ₦1,000,000 (on the deposit), balance ₦9,000,000 | On track, Paid ₦1,000,000, Balance ₦9,000,000 | ✅ pass |

[Screenshot 35.4](screenshots/phase-4/desktop/35-case-a.png) · [Screenshot 35.11](screenshots/phase-4/desktop/35-case-d.png)

#### 36. A sale on three past days, as corrected since and as recorded then

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 36.1 | Sign in as the owner | Dashboard | As expected. | ✅ pass |
| 36.2 | A sale from 2026-10-17 (instalments from 2026-11-16); the deposit paid on 2026-10-17; ₦2,000,000 paid on 2026-11-21 rejected, then corrected to confirmed | Today: paid ₦4,000,000, balance ₦6,000,000, nothing overdue | On track, Paid ₦4,000,000, Balance ₦6,000,000, Overdue ₦0 | ✅ pass |
| 36.3 | On 2026-10-27, as corrected since | Paid ₦2,000,000, balance ₦8,000,000, overdue ₦0 | 2026-10-27, as corrected since: paid ₦2,000,000, balance ₦8,000,000, overdue ₦0 | ✅ pass |
| 36.4 | On 2026-10-27, as recorded then | Paid ₦0, balance ₦10,000,000, overdue ₦2,000,000 | 2026-10-27, as recorded then: paid ₦0, balance ₦10,000,000, overdue ₦2,000,000 | ✅ pass |
| 36.5 | On 2026-11-26, as corrected since | Paid ₦4,000,000, balance ₦6,000,000, overdue ₦0 | 2026-11-26, as corrected since: paid ₦4,000,000, balance ₦6,000,000, overdue ₦0 | ✅ pass |
| 36.6 | On 2026-11-26, as recorded then | Paid ₦0, balance ₦10,000,000, overdue ₦4,000,000 | 2026-11-26, as recorded then: paid ₦0, balance ₦10,000,000, overdue ₦4,000,000 | ✅ pass |
| 36.7 | On 2026-12-05, as corrected since | Paid ₦4,000,000, balance ₦6,000,000, overdue ₦0 | 2026-12-05, as corrected since: paid ₦4,000,000, balance ₦6,000,000, overdue ₦0 | ✅ pass |
| 36.8 | On 2026-12-05, as recorded then | Paid ₦0, balance ₦10,000,000, overdue ₦4,000,000 | 2026-12-05, as recorded then: paid ₦0, balance ₦10,000,000, overdue ₦4,000,000 | ✅ pass |
| 36.9 | Back to today | The past view closes | As expected. | ✅ pass |

[Screenshot 36.8](screenshots/phase-4/desktop/36-as-of.png)

#### 37. Two browsers confirm and reject the same payment at the same moment

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 37.1 | Sign the owner in on two browsers | Two dashboards | As expected. | ✅ pass |
| 37.2 | Confirm on one, reject on the other, at once | Exactly one decision stands; the other browser is told it was decided elsewhere | First: lost: This payment already has a verification outcome. Reload to see it.; second: won; both now show Rejected. | ✅ pass |
| 37.3 | Confirm on both at once | One confirmation; the other is told it is already confirmed | First: lost: This payment already has a verification outcome. Reload to see it.; second: won; both now show Confirmed. | ✅ pass |
| 37.4 | The sale counts only what was confirmed | Paid matches the confirmed payments: each ₦2,000,000 | Confirmed ₦2,000,000, paid ₦2,000,000. | ✅ pass |

#### 38. Receipts: upload, view, duplicate warning, another company's address, a file that isn't an image

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 38.1 | Sign in the owner and the Second Homes owner | Dashboards | As expected. | ✅ pass |
| 38.2 | Record ₦2,000,000 with a photo of the receipt | Receipt added; shown on the form, then on the payment page | As expected. | ✅ pass |
| 38.3 | Add the same receipt to another payment | A warning names the first payment; once saved, both are flagged as possible duplicates | As expected. | ✅ pass |
| 38.4 | Choose a file that isn't an image (a PDF named .png) | Refused: A receipt must be a photo or screenshot (JPEG, PNG or WebP). | As expected. | ✅ pass |
| 38.5 | Second Homes types the payment's address | Payment not found.; no receipt shown | As expected. | ✅ pass |
| 38.6 | Attack: Second Homes asks for the receipt file by its id | 404, no bytes | Status 404. | ✅ pass |

[Screenshot 38.2](screenshots/phase-4/desktop/38-receipt.png)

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
| 40.5 | A replayed Idempotency-Key returns the first payment, not a second one | Same payment id; one payment saved | Both answers name 6b14bc023d8e8dce2999a4b3. | ✅ pass |
| 40.6 | Script typed as a reference and a sender's name | Shown as plain text on the payment and in the queue; no script runs | As expected. | ✅ pass |
| 40.7 | A negative or empty amount in the form | Please enter the amount as a number above zero | As expected. | ✅ pass |

#### 41. The seeded sales and payments (spec §11) show the figures worked out by hand; read only

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 41.1 | Sign in as the owner | Dashboard | First instalments due: Bola Adebayo 2026-12-15; Emeka Nwachukwu 2026-12-10; Sola Martins 2026-10-05. | ✅ pass |
| 41.2 | Bola Adebayo: Deposit, and a payment rejected then corrected | On track; Paid ₦5,375,000, Balance ₦9,625,000, Overdue ₦0 | On track, Paid ₦5,375,000, Balance ₦9,625,000, Overdue ₦0 | ✅ pass |
| 41.3 | Emeka Nwachukwu: Partly paid: ₦5,000,000 on the deposit and instalment 1 | On track; Paid ₦5,000,000, Balance ₦10,000,000, Overdue ₦0, Next due ₦375,000 | On track, Paid ₦5,000,000, Balance ₦10,000,000, Overdue ₦0, Next due ₦375,000 | ✅ pass |
| 41.4 | Sola Martins: Overdue: 3 instalments of ₦875,000; one payment reversed | Overdue; Paid ₦4,500,000, Balance ₦10,500,000, Overdue ₦2,625,000 | Overdue, Paid ₦4,500,000, Balance ₦10,500,000, Overdue ₦2,625,000 | ✅ pass |
| 41.5 | Kunle Adeyemi: Overpaid: ₦15,500,000 on ₦15,000,000 | Fully paid; Paid ₦15,000,000, Balance ₦0, Credit ₦500,000 | Fully paid, Paid ₦15,000,000, Balance ₦0, Credit ₦500,000 | ✅ pass |
| 41.6 | Grace Okon: Fully paid outright | Fully paid; Paid ₦18,500,000, Balance ₦0 | Fully paid, Paid ₦18,500,000, Balance ₦0 | ✅ pass |
| 41.7 | Musa Danjuma: Cancelled; the deposit refunded | Cancelled; Paid ₦0 | Cancelled, Paid ₦0 | ✅ pass |
| 41.8 | Sola Martins' payments | Confirmed deposit, a reversed payment, and ₦500,000 with a receipt waiting to be verified | As expected. | ✅ pass |
| 41.9 | Rita Ugo: money held with no sale | No sale; recording one offers her ₦1,000,000 (Q23); the form is left without saving | As expected. | ✅ pass |
| 41.10 | Payments: the seeded unmatched money and the waiting receipt | Unmatched lists ₦250,000 from J. Okoro; To verify lists Sola's ₦500,000 | As expected. | ✅ pass |
| 41.11 | Collections lists Sola Martins, not covered by the smaller pending payment (Q39) | ₦2,625,000 overdue, ₦500,000 waiting beside it, rep Ngozi Eze | As expected. | ✅ pass |
| 41.12 | Download payments and sales with balances | Both files; the seeded payments by reference; Sola's sale with its overdue figure | As expected. | ✅ pass |

[Screenshot 41.8](screenshots/phase-4/desktop/41-seeded-overdue.png) · [Screenshot 41.11](screenshots/phase-4/desktop/41-collections.png)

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
| 43.2 | Open Collections | One request: figures and the overdue list | GET /dashboard 2295 ms; GET /collections 1910 ms | ✅ pass |
| 43.3 | Open Payments (To verify) | The queue in one request | GET /organizations/current/market 242 ms; GET /payments 1530 ms; GET /files/receipts/:id 534 ms; GET /files/receipts/:id 537 ms; GET /files/receipts/:id 538 ms; GET /files/receipts/:id 537 ms; GET /files/receipts/:id 538 ms; GET /files/receipts/:id 536 ms; GET /files/receipts/:id 1033 ms; GET /files/receipts/:id 1034 ms; GET /files/receipts/:id 1034 ms; GET /files/receipts/:id 1036 ms | ✅ pass |
| 43.4 | Open a sale | The sale, its payments | GET /auth/me 249 ms; GET /organizations/current/market 251 ms; GET /sales/:id 1259 ms; GET /sales/:id/payments 1914 ms | ✅ pass |
| 43.5 | Record a payment on a QA sale | One upload-free write | GET /auth/me 246 ms; GET /organizations/current/market 315 ms; GET /sales/:id 1298 ms; GET /organizations/current/market 287 ms; GET /sales/:id 1279 ms; GET /sales/:id/payments 2036 ms; POST /payments 5888 ms; GET /organizations/current/market 247 ms; GET /payments/:id 2529 ms | ✅ pass |
| 43.6 | Reject it (the QA sale is fully paid; nothing else changes) | One write | GET /auth/me 328 ms; GET /organizations/current/market 281 ms; GET /payments/:id 2431 ms; POST /payments/:id/reject 5710 ms | ✅ pass |
| 43.7 | A sale as of a past day | One request | GET /auth/me 275 ms; GET /organizations/current/market 249 ms; GET /sales/:id 1259 ms; GET /sales/:id/payments 2013 ms; GET /sales/:id/position 1955 ms | ✅ pass |
| 43.8 | Home with the collections figures | The dashboard in one request | GET /dashboard 2521 ms | ✅ pass |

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

Not fixed (small, for your decision):
- A typed address that doesn't exist (for example `/payments/abc/reverse`) shows Next's plain "404 This page could not be found.", without the app's frame or a way back.
- The buyer page doesn't show money held on a buyer with no sale (Rita Ugo's ₦1,000,000). Q23 asks only that it is offered when a sale is recorded, which it is; the payment is also on Payments. A line in the buyer's Sales card would make it visible sooner.

## Questions

1. **Money writes and the 15 s limit.** Against the test database, confirming a payment takes 9–12 s and saving a sale 7–10 s, close to the browser's 15 s limit. In production the API and the database should sit in the same region, which makes each of these well under a second. Should the walkthrough stack's API move closer to the test database, or the money requests make fewer round trips, before Phase 5?
