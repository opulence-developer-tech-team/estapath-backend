**File: `docs/qa/phase-7-walkthrough.md`**

# Phase 7 walkthrough (Performance)

A real user's run through Phase 7 on a phone (390×844, slow 3G) and a desktop (1280×800). The scenarios are in `estapath-frontend/e2e/walkthrough/phase-7.spec.ts`, numbered 90 to 97 after Phase 6. The local stacks run the **fake AI provider**: nothing leaves the machine and nothing is billed. Every scenario makes its own QA reps, buyers, sales, payments and campaigns; the seeded money is read as part of the totals and never touched.

## Scenarios

| # | Scenario | Who |
| --- | --- | --- |
| 90 | Each thing recorded moves its own figure by the right amount, and no other figure: an enquiry, qualified, a visit booked and completed, a sale, a payment recorded, confirmed and partly reversed. The money is compared with Collections and the sale's page; a ₦12,345,678,900 sale | Owner/Admin |
| 91 | Dates (last month, this year, chosen by hand, the wrong way round, a day that doesn't exist); the list behind six figures, its rows counted and added up | Owner/Admin |
| 92 | A buyer moves to another rep: the money moves, the enquiry and the sale stay. An enquiry the Owner had first counts for the first sales rep given the buyer. A rep sees only their own figures, also by typing a colleague's address | Owner/Admin, sales reps |
| 93 | A campaign's ad spend and what each enquiry cost; the sources and the campaigns each add up to the company | Owner/Admin |
| 94 | Figures typed for a month before Estapath, corrected, compared, and in the activity log; a month Estapath has is refused | Owner/Admin |
| 95 | What became of the AI's suggestions | Owner/Admin |
| 96 | An empty company, another company, and a page that couldn't be read | Owner/Admin, another company |
| 97 | Reading every page changes nothing; labels, names and focus on each | Owner/Admin |

## Verification (28 December 2026)

Final code: backend `2dd4461`, frontend `e6dd883` (`77611c0` after it changes only a test). Every count comes from the results JSON or the runner's own output.

**Three local passes, each from the reset, phases 1 to 7:**

| Pass | Time (WAT) | Phase 1 | 2 | 3 | 4 | 5 | 6 | 7 | Total | Failed |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Production, phone | 04:01–05:05 | 127 | 76 | 113 | 123 | 205 | 50 | 53 | 747 | 0 |
| Production, desktop | 05:05–05:29 | 127 | 76 | 113 | 123 | 208 | 50 | 53 | 750 | 0 |
| Development, desktop | 05:30–05:55 | 127 | 76 | 113 | 123 | 208 | 50 | 53 | 750 | 0 |

**Automatic tests:** backend 2,529 of 2,529 (run on `2dd4461`; only documents and pictures changed after it); frontend 222 unit tests; browser tests 274 passed, 0 failed.

**Seeded money (local):** `a6c4e9a6156a368c` before and after.

**The Atlas check** (production, phone, slow 3G, `DB_PRIVILEGE_CHECK=true`, 04:57:40–05:29:24 UTC, from the reset):
- **163 of 163 steps passed:** scenarios 34, 35 and 38 (27 steps), 50, 51, 52, 56, 57, 64 and 67 (61), 82 and 83 (22), and 90 to 97 (53). Rule B was not needed.
- No `Database privileges:` line, no "not authorized" and no server error (5xx) in the API's or the worker's log.
- The web server's log had 12 fallbacks. Six were a slow read (`reason: [timeout]`): a sale's payments 3, Payments 2, the dashboard 1. The other six were answers of 400, 403 and 404 on the Performance pages, which the scenarios ask for on purpose. No step failed because of them.
- **Seeded money:** `4f4ee5b03eb35ee1` before and after.
- **Indexes:** the owner ran `npm run db:sync-indexes` first; "MetricBaseline: indexes in sync" and nothing was dropped. The API was started with `node dist/server.js`, so the check ran no index command on Atlas.

**Design shots** (`docs/design/7/after/`, production): 30 screens at each of three sizes. axe 0, targets under 48 px 0, missing "e.g." 0, clipped words 0, nothing under the floating button, nothing scrolls sideways. All were looked at. They were taken before `e6dd883`, which changes only what a daily list row shows while its message is on the way.

**Speed** (production). Phone, slow 3G: doc 10 §8.17 has every check, including the failed ones.

| Screen | Slow 3G: content / usable (`p7-f`) | 4G: content / usable (`p7-c`) | Desktop: content / usable (`p7-try-e`) |
| --- | --- | --- | --- |
| Dashboard | 2,333 / 6,979 ms | 551 / 1,042 ms | 347 / 526 ms |
| Collections | 2,342 / 6,808 ms | 563 / 960 ms | 350 / 481 ms |
| Buyers list | 2,335 / 7,030 ms | 566 / 1,007 ms | 571 / 908 ms |
| Payments | 2,339 / 6,794 ms | 551 / 998 ms | 615 / 751 ms |
| A sale | 2,337 / 6,957 ms | 548 / 989 ms | 479 / 833 ms |
| A buyer | 2,338 / 7,447 ms | 566 / 1,421 ms | 392 / 493 ms |
| Daily list | 2,321 / 7,146 ms | 544 / 966 ms | 513 / 776 ms |
| Performance | 2,344 / 7,132 ms | 546 / 1,324 ms | 492 / 741 ms |
| Performance: Collections | 2,349 / 6,990 ms | 553 / 968 ms | 496 / 430 ms |
| Performance: Reps | 2,334 / 7,105 ms | 548 / 1,003 ms | 651 / 694 ms |
| Performance: Sources | 2,351 / 7,142 ms | 564 / 1,099 ms | 379 / 429 ms |
| Performance: AI | 2,344 / 7,054 ms | 559 / 1,311 ms | 373 / 456 ms |
| Behind a figure | 2,350 / 6,822 ms | 538 / 955 ms | 402 / 537 ms |
| My figures | 2,361 / 7,010 ms | 548 / 1,079 ms | 337 / 414 ms |
| Chat review | 7,914 / 6,979 ms | 1,543 / 953 ms | 399 / 441 ms |
| Imported messages | 7,429 / 6,820 ms | 1,560 / 965 ms | 446 / 500 ms |

Slow 3G and 4G are the medians of three runs; desktop is one run. The 4G figures are for information and were taken just before `e6dd883`. Chat review and Imported messages have no content limit: their content comes with the scripts.

**The API,** 100 requests each, with 5,016 buyers, 1,008 sales and 44,686 activity events, 95th percentile in ms (limit 300):

| Figures | A month | A year |
| --- | --- | --- |
| Sales | 67 | 226 |
| Collections | 155 | 206 |
| Reps | 124 | 246 |
| Sources | 27 | 199 |
| AI | 4 | 8 |
| Sales, one rep | 88 | 220 |
| Collections, one rep | 173 | 235 |
| Behind Enquiries | 12 | 57 |
| Behind Outstanding | 106 | 29 |

## Every failed step in Phase 7's verification

A later run passed each of these. They are listed because they failed.

| When | What failed | Cause | What was done |
| --- | --- | --- | --- |
| Browser tests, run 1 (269 passed, 4 failed) | Four tests | Tests: two expected amounts written wrongly, one wrong assumption about the AI's answer, and one test's names that matched another test's buyer | Tests corrected |
| Speed `p7-a` | Performance 3,484 ms and Collections 2,518 ms of content in run 2 (limit 2,500) | Performance: the whole Mac stalled for a moment. Collections: not proved | Doc 10 §8.17 |
| Speed `p7-b` | Performance 2,663 ms of content in run 1 | The same kind of stall; Low Power Mode was on at the start | One full recheck, `p7-c`: passed |
| Passes, first try, production phone | 46.4: "On track" not shown | The pass ran past midnight, so a deposit due "today" was a day late. The app was right | RUNBOOK §3: no pass across midnight |
| Passes, first try, both desktops | Phase 7 stopped after 25 of 53 steps | Tests: a picture of a long list was too tall for WebP | A tall picture keeps its top (`791d7ae`) |
| Passes, second try, production phone | 83.13: "Did you send it?" did not open | **App:** after a visit was recorded, the row still showed the message from before it, with a working send button, until the new one arrived. The words then changed twice, and the timings fit a tap in the 0.6 s after a change, when taps are ignored on purpose. That exact moment was not replayed | Nothing can be sent until the right message is there (`e6dd883`) |
| Browser tests on `e6dd883` (273 passed, 1 failed) | "signing out takes the phone's copy away" | Test: it read the open question while the app was still saving it | The test waits for the save (`77611c0`) |
| Speed `p7-d` | Nothing was measured | The check was started without `WALKTHROUGH_MODE=production`, so it looked for the wrong API's log | Started again as `p7-e` |
| Speed `p7-e` (final code) | A buyer: median usable 7,616 ms (limit 7,600) and content 2,748 ms in run 2; A sale: content 2,573 ms in run 3 (limit 2,500) | The Mac was busy at both content misses (load 9.4 and 10.0). Another project's tests had started just before the second; the cause of the first isn't proved. The pages' scripts weighed the same as in `p7-c` | One full recheck on a quiet Mac, `p7-f`: passed |

The three final passes and the Atlas check had no failed step.

## Results

<!-- results:start -->
_Generated by `npm run walkthrough`._

### Desktop (1280×800)

_Results written on 2026-12-30 13:15 UTC._

53 steps: 53 passed, 0 failed, 0 with no screen.

#### 90. The Owner notes the figures, records an enquiry, a visit, a sale and payments through the screens, and after each one the right figure moves by the right amount and no other moves (Owner/Admin)

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 90.1 | Sign in as the Owner; a QA estate with four plots and a plan | The dashboard | As expected. | ✅ pass |
| 90.2 | Open Performance from the menu and note every figure | Sales and Collections, this month | enquiries 96, qualified 49, inspections booked 18, inspections completed 3, purchases 25, sales value 331,000,000, overdue follow ups 17, collected 55,225,000, refunded 10,550,000, outstanding 1,491,875,000, overdue 1,182,000,003, overdue buyers 333, waiting to be verified 13,245,915.5 | ✅ pass |
| 90.3 | Add an enquiry | Only this moves: enquiries +1 | enquiries +1 | ✅ pass |
| 90.4 | Move the buyer to Qualified | Only this moves: qualified +1 | qualified +1 | ✅ pass |
| 90.5 | Book a site visit for today | Only this moves: inspections booked +1 | inspections booked +1 | ✅ pass |
| 90.6 | Mark the visit Completed | Only this moves: inspections completed +1 | inspections completed +1 | ✅ pass |
| 90.7 | Record a ₦10,000,000 sale | Only this moves: purchases +1, sales value +10,000,000, outstanding +10,000,000 | purchases +1, sales value +10,000,000, outstanding +10,000,000 | ✅ pass |
| 90.8 | Record a ₦2,000,000 payment | Only this moves: waiting to be verified +2,000,000 | waiting to be verified +2,000,000 | ✅ pass |
| 90.9 | Confirm it | Only this moves: collected +2,000,000, outstanding −2,000,000, waiting to be verified −2,000,000 | collected +2,000,000, outstanding −2,000,000, waiting to be verified −2,000,000 | ✅ pass |
| 90.10 | Record and confirm another, ₦1,500,000 | Only this moves: collected +1,500,000, outstanding −1,500,000 | collected +1,500,000, outstanding −1,500,000 | ✅ pass |
| 90.11 | Reverse ₦500,000 of the second one | Only this moves: collected −500,000, outstanding +500,000 | collected −500,000, outstanding +500,000 | ✅ pass |
| 90.12 | Read the sale's own page | Paid ₦3,000,000, balance ₦7,000,000: what Performance moved by | Paid ₦3,000,000, balance ₦7,000,000. | ✅ pass |
| 90.13 | Read the Collections page beside Performance | The same money collected, waiting and overdue, to the kobo | Collected ₦58,225,000, overdue ₦1,182,000,003, waiting ₦13,245,915.5 on both. | ✅ pass |
| 90.14 | Read the dashboard's enquiries card | The same number as Performance, and it opens the same list | As expected. | ✅ pass |
| 90.15 | A ₦12,345,678,900 sale: read it on the page | The exact amount added, on one line, and nothing scrolls sideways | Sales value ₦12,686,678,900. | ✅ pass |

[Screenshot 90.2](screenshots/phase-7/desktop/90-collections.webp) · [Screenshot 90.15](screenshots/phase-7/desktop/90-sales.webp)

#### 91. The Owner changes the dates and opens the list behind each figure: as many rows as the figure says, adding up to it (Owner/Admin)

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 91.1 | Sign in and open Performance | This month | As expected. | ✅ pass |
| 91.2 | Choose Last month, then Last 3 months, then This year | The address and the dates line follow each choice | Last month: November 2026. No figures for October 2026. Add them to compare Last 3 months: 1 October – 30 December 2026. No figures for 2 July – 30 September 2026, so nothing is compared. This year: 1 January – 30 December 2026. No figures for 1 January – 30 December 2025, so nothing is compared. | ✅ pass |
| 91.3 | Choose dates by hand: first the wrong way round, then today only | “The first day can't be after the last.”, then today's figures, with this run's enquiries | As expected. | ✅ pass |
| 91.4 | Type dates in the address that don't exist | It says to use real dates | As expected. | ✅ pass |
| 91.5 | Tap Enquiries and count the rows | As many rows as the figure says | 98: 98 rows. | ✅ pass |
| 91.6 | Tap Inspections booked and count the rows | As many rows as the figure says | 19: 19 rows. | ✅ pass |
| 91.7 | Tap Purchases and count the rows | As many rows as the figure says | 27: 27 rows. | ✅ pass |
| 91.8 | Tap Collected and count the rows | The rows add up to the figure | ₦58,225,000: 23 rows. | ✅ pass |
| 91.9 | Tap Outstanding and count the rows | The rows add up to the figure | ₦13,844,553,900: 353 rows. | ✅ pass |
| 91.10 | Tap Overdue and count the rows | The rows add up to the figure | ₦1,182,000,003: 333 rows. | ✅ pass |
| 91.11 | Go back from the list | Collections, with its figures | As expected. | ✅ pass |

[Screenshot 91.10](screenshots/phase-7/desktop/91-list.webp)

#### 92. A buyer with a sale and a payment moves to another rep: the money moves, the enquiry and the sale stay. Each rep sees only their own figures, also by typing a colleague's address (Owner/Admin, sales rep)

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 92.1 | The Owner invites two reps, Ada and Bayo; both join | Both have figures of their own, all 0 | As expected. | ✅ pass |
| 92.2 | The Owner adds a buyer as their own (the form's "Me"), then gives them to Ada, with a ₦10,000,000 sale and a ₦2,000,000 payment | The enquiry is Ada's, the first sales rep to have the buyer. Ada: 1 enquiry, 1 purchase, ₦2,000,000 collected, ₦8,000,000 outstanding; Bayo nothing | As expected. | ✅ pass |
| 92.3 | Ada opens My figures | Her own, the same as the Owner sees; two sections, no Reps | As expected. | ✅ pass |
| 92.4 | The Owner moves the buyer to Bayo | Money: all with Bayo now. Enquiry, purchase and sales value: still Ada's | Ada: 1 enquiry, 1 purchase, ₦0 collected. Bayo: ₦2,000,000 collected, ₦8,000,000 outstanding. | ✅ pass |
| 92.5 | Read the Reps section | One row each, by name, with those figures; it says money follows the buyer's rep today | 7 people; every column adds up to Everyone. | ✅ pass |
| 92.6 | Ada opens the list behind her enquiries | One row, not named: “A buyer now with another rep” | As expected. | ✅ pass |
| 92.7 | Ada types Bayo's address, and asks the API for his figures and for Reps, Sources and AI | Not found, or not allowed, every time; none of his figures | 404 for a colleague's figures, 403 for the Owner's. | ✅ pass |

[Screenshot 92.3](screenshots/phase-7/desktop/92-my-figures.webp) · [Screenshot 92.5](screenshots/phase-7/desktop/92-reps.webp)

#### 93. A campaign's ad spend is typed, and Sources says what each enquiry cost (Owner/Admin)

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 93.1 | A QA campaign with no ad spend; open Sources | “No enquiries yet”, “Add ad spend”, and never ₦0 | As expected. | ✅ pass |
| 93.2 | Tap Add ad spend, type ₦100,000, save | ₦33,333 per enquiry: 100,000 ÷ 3 to the nearest naira; “No sales yet” | As expected. | ✅ pass |
| 93.3 | Add up the sources and the campaigns | Each table adds up to the company's figures | 102 enquiries in both. | ✅ pass |

[Screenshot 93.3](screenshots/phase-7/desktop/93-sources.webp)

#### 94. The Owner types a QA rep's figures for months before Estapath, corrects them, and reads the comparison; the activity log keeps both (Owner/Admin)

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 94.1 | Open Bayo's figures for a whole month before Estapath | “No figures for …”, with Add them to compare | 2026-11 against 2026-10. | ✅ pass |
| 94.2 | Type letters, then 24 enquiries and ₦4,000,000 collected | Refused in words; then saved, and the month reads “24 fewer than” | As expected. | ✅ pass |
| 94.3 | Tap Change them and correct it: ₦5,000,000, and take the enquiries away | ₦5,000,000 less; what was typed is still in the boxes | As expected. | ✅ pass |
| 94.4 | Read the activity log | Both changes, old and new, and whose | As expected. | ✅ pass |
| 94.5 | Ask to type a month Estapath has | “Estapath already has …”, and the API refuses it too | As expected. | ✅ pass |

[Screenshot 94.2](screenshots/phase-7/desktop/94-compared.webp) · [Screenshot 94.5](screenshots/phase-7/desktop/94-form.webp)

#### 95. The AI drafts a message; the AI section counts it as waiting (Owner/Admin). The stack's AI is the fake provider

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 95.1 | A drafted message, not answered yet | Waiting goes up by one, and no score is shown | Waiting 176 → 177. | ✅ pass |

[Screenshot 95.1](screenshots/phase-7/desktop/95-ai.webp)

#### 96. A company with nothing recorded, another company asking for ours, and a page that couldn't be read (Owner/Admin)

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 96.1 | Sign up a new company and open Performance | Each section says what will appear; no wall of zeros | As expected. | ✅ pass |
| 96.2 | The Owner of Second Homes Ltd opens Performance, then asks for our rep and our sale | Their own figures; “Not found.” for ours | Second Homes: 0 purchases of its own; ours not found. | ✅ pass |
| 96.3 | The service stops answering while the earlier-figures page opens | It says so, and Try again reads it | Service temporarily unavailable, please try again. Try again | ✅ pass |

#### 97. Opening every section, list and form changes no sale, payment, balance or stage; labels, names and focus on each (Owner/Admin)

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 97.1 | Read this run's sale and buyer, open every Performance page, read them again | The same to the last character | As expected. | ✅ pass |
| 97.2 | Tab through /performance | Every field has a label, every button a name, and focus shows | As expected. | ✅ pass |
| 97.3 | Tab through /performance?section=collections | Every field has a label, every button a name, and focus shows | As expected. | ✅ pass |
| 97.4 | Tab through /performance?section=reps | Every field has a label, every button a name, and focus shows | As expected. | ✅ pass |
| 97.5 | Tab through /performance?section=sources | Every field has a label, every button a name, and focus shows | As expected. | ✅ pass |
| 97.6 | Tab through /performance?section=ai | Every field has a label, every button a name, and focus shows | As expected. | ✅ pass |
| 97.7 | Tab through /performance/list?metric=outstanding | Every field has a label, every button a name, and focus shows | As expected. | ✅ pass |
| 97.8 | Tab through /performance/earlier | Every field has a label, every button a name, and focus shows | As expected. | ✅ pass |

<!-- results:end -->

<!-- results-production:start -->
_Generated by `WALKTHROUGH_MODE=production npm run walkthrough`._

### Phone (390×844, slow 3G), production mode

_Results written on 2026-12-30 09:59 UTC._

53 steps: 53 passed, 0 failed, 0 with no screen.

#### 90. The Owner notes the figures, records an enquiry, a visit, a sale and payments through the screens, and after each one the right figure moves by the right amount and no other moves (Owner/Admin)

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 90.1 | Sign in as the Owner; a QA estate with four plots and a plan | The dashboard | As expected. | ✅ pass |
| 90.2 | Open Performance from the menu and note every figure | Sales and Collections, this month | enquiries 96, qualified 49, inspections booked 18, inspections completed 3, purchases 25, sales value 331,000,000, overdue follow ups 17, collected 55,225,000, refunded 10,550,000, outstanding 339,875,000, overdue 30,000,003, overdue buyers 13, waiting to be verified 13,061,457.5 | ✅ pass |
| 90.3 | Add an enquiry | Only this moves: enquiries +1 | enquiries +1 | ✅ pass |
| 90.4 | Move the buyer to Qualified | Only this moves: qualified +1 | qualified +1 | ✅ pass |
| 90.5 | Book a site visit for today | Only this moves: inspections booked +1 | inspections booked +1 | ✅ pass |
| 90.6 | Mark the visit Completed | Only this moves: inspections completed +1 | inspections completed +1 | ✅ pass |
| 90.7 | Record a ₦10,000,000 sale | Only this moves: purchases +1, sales value +10,000,000, outstanding +10,000,000 | purchases +1, sales value +10,000,000, outstanding +10,000,000 | ✅ pass |
| 90.8 | Record a ₦2,000,000 payment | Only this moves: waiting to be verified +2,000,000 | waiting to be verified +2,000,000 | ✅ pass |
| 90.9 | Confirm it | Only this moves: collected +2,000,000, outstanding −2,000,000, waiting to be verified −2,000,000 | collected +2,000,000, outstanding −2,000,000, waiting to be verified −2,000,000 | ✅ pass |
| 90.10 | Record and confirm another, ₦1,500,000 | Only this moves: collected +1,500,000, outstanding −1,500,000 | collected +1,500,000, outstanding −1,500,000 | ✅ pass |
| 90.11 | Reverse ₦500,000 of the second one | Only this moves: collected −500,000, outstanding +500,000 | collected −500,000, outstanding +500,000 | ✅ pass |
| 90.12 | Read the sale's own page | Paid ₦3,000,000, balance ₦7,000,000: what Performance moved by | Paid ₦3,000,000, balance ₦7,000,000. | ✅ pass |
| 90.13 | Read the Collections page beside Performance | The same money collected, waiting and overdue, to the kobo | Collected ₦58,225,000, overdue ₦30,000,003, waiting ₦13,061,457.5 on both. | ✅ pass |
| 90.14 | Read the dashboard's enquiries card | The same number as Performance, and it opens the same list | As expected. | ✅ pass |
| 90.15 | A ₦12,345,678,900 sale: read it on the page | The exact amount added, on one line, and nothing scrolls sideways | Sales value ₦12,686,678,900. | ✅ pass |

[Screenshot 90.2](screenshots/phase-7/phone-production/90-collections.webp) · [Screenshot 90.15](screenshots/phase-7/phone-production/90-sales.webp)

#### 91. The Owner changes the dates and opens the list behind each figure: as many rows as the figure says, adding up to it (Owner/Admin)

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 91.1 | Sign in and open Performance | This month | As expected. | ✅ pass |
| 91.2 | Choose Last month, then Last 3 months, then This year | The address and the dates line follow each choice | Last month: November 2026. No figures for October 2026. Add them to compare Last 3 months: 1 October – 30 December 2026. No figures for 2 July – 30 September 2026, so nothing is compared. This year: 1 January – 30 December 2026. No figures for 1 January – 30 December 2025, so nothing is compared. | ✅ pass |
| 91.3 | Choose dates by hand: first the wrong way round, then today only | “The first day can't be after the last.”, then today's figures, with this run's enquiries | As expected. | ✅ pass |
| 91.4 | Type dates in the address that don't exist | It says to use real dates | As expected. | ✅ pass |
| 91.5 | Tap Enquiries and count the rows | As many rows as the figure says | 98: 98 rows. | ✅ pass |
| 91.6 | Tap Inspections booked and count the rows | As many rows as the figure says | 19: 19 rows. | ✅ pass |
| 91.7 | Tap Purchases and count the rows | As many rows as the figure says | 27: 27 rows. | ✅ pass |
| 91.8 | Tap Collected and count the rows | The rows add up to the figure | ₦58,225,000: 23 rows. | ✅ pass |
| 91.9 | Tap Outstanding and count the rows | The rows add up to the figure | ₦12,692,553,900: 33 rows. | ✅ pass |
| 91.10 | Tap Overdue and count the rows | The rows add up to the figure | ₦30,000,003: 13 rows. | ✅ pass |
| 91.11 | Go back from the list | Collections, with its figures | As expected. | ✅ pass |

[Screenshot 91.10](screenshots/phase-7/phone-production/91-list.webp)

#### 92. A buyer with a sale and a payment moves to another rep: the money moves, the enquiry and the sale stay. Each rep sees only their own figures, also by typing a colleague's address (Owner/Admin, sales rep)

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 92.1 | The Owner invites two reps, Ada and Bayo; both join | Both have figures of their own, all 0 | As expected. | ✅ pass |
| 92.2 | The Owner adds a buyer as their own (the form's "Me"), then gives them to Ada, with a ₦10,000,000 sale and a ₦2,000,000 payment | The enquiry is Ada's, the first sales rep to have the buyer. Ada: 1 enquiry, 1 purchase, ₦2,000,000 collected, ₦8,000,000 outstanding; Bayo nothing | As expected. | ✅ pass |
| 92.3 | Ada opens My figures | Her own, the same as the Owner sees; two sections, no Reps | As expected. | ✅ pass |
| 92.4 | The Owner moves the buyer to Bayo | Money: all with Bayo now. Enquiry, purchase and sales value: still Ada's | Ada: 1 enquiry, 1 purchase, ₦0 collected. Bayo: ₦2,000,000 collected, ₦8,000,000 outstanding. | ✅ pass |
| 92.5 | Read the Reps section | One row each, by name, with those figures; it says money follows the buyer's rep today | 7 people; every column adds up to Everyone. | ✅ pass |
| 92.6 | Ada opens the list behind her enquiries | One row, not named: “A buyer now with another rep” | As expected. | ✅ pass |
| 92.7 | Ada types Bayo's address, and asks the API for his figures and for Reps, Sources and AI | Not found, or not allowed, every time; none of his figures | 404 for a colleague's figures, 403 for the Owner's. | ✅ pass |

[Screenshot 92.3](screenshots/phase-7/phone-production/92-my-figures.webp) · [Screenshot 92.5](screenshots/phase-7/phone-production/92-reps.webp)

#### 93. A campaign's ad spend is typed, and Sources says what each enquiry cost (Owner/Admin)

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 93.1 | A QA campaign with no ad spend; open Sources | “No enquiries yet”, “Add ad spend”, and never ₦0 | As expected. | ✅ pass |
| 93.2 | Tap Add ad spend, type ₦100,000, save | ₦33,333 per enquiry: 100,000 ÷ 3 to the nearest naira; “No sales yet” | As expected. | ✅ pass |
| 93.3 | Add up the sources and the campaigns | Each table adds up to the company's figures | 102 enquiries in both. | ✅ pass |

[Screenshot 93.3](screenshots/phase-7/phone-production/93-sources.webp)

#### 94. The Owner types a QA rep's figures for months before Estapath, corrects them, and reads the comparison; the activity log keeps both (Owner/Admin)

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 94.1 | Open Bayo's figures for a whole month before Estapath | “No figures for …”, with Add them to compare | 2026-11 against 2026-10. | ✅ pass |
| 94.2 | Type letters, then 24 enquiries and ₦4,000,000 collected | Refused in words; then saved, and the month reads “24 fewer than” | As expected. | ✅ pass |
| 94.3 | Tap Change them and correct it: ₦5,000,000, and take the enquiries away | ₦5,000,000 less; what was typed is still in the boxes | As expected. | ✅ pass |
| 94.4 | Read the activity log | Both changes, old and new, and whose | As expected. | ✅ pass |
| 94.5 | Ask to type a month Estapath has | “Estapath already has …”, and the API refuses it too | As expected. | ✅ pass |

[Screenshot 94.2](screenshots/phase-7/phone-production/94-compared.webp) · [Screenshot 94.5](screenshots/phase-7/phone-production/94-form.webp)

#### 95. The AI drafts a message; the AI section counts it as waiting (Owner/Admin). The stack's AI is the fake provider

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 95.1 | A drafted message, not answered yet | Waiting goes up by one, and no score is shown | Waiting 169 → 170. | ✅ pass |

[Screenshot 95.1](screenshots/phase-7/phone-production/95-ai.webp)

#### 96. A company with nothing recorded, another company asking for ours, and a page that couldn't be read (Owner/Admin)

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 96.1 | Sign up a new company and open Performance | Each section says what will appear; no wall of zeros | As expected. | ✅ pass |
| 96.2 | The Owner of Second Homes Ltd opens Performance, then asks for our rep and our sale | Their own figures; “Not found.” for ours | Second Homes: 0 purchases of its own; ours not found. | ✅ pass |
| 96.3 | The service stops answering while the earlier-figures page opens | It says so, and Try again reads it | Service temporarily unavailable, please try again. Try again | ✅ pass |

#### 97. Opening every section, list and form changes no sale, payment, balance or stage; labels, names and focus on each (Owner/Admin)

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 97.1 | Read this run's sale and buyer, open every Performance page, read them again | The same to the last character | As expected. | ✅ pass |
| 97.2 | Tab through /performance | Every field has a label, every button a name, and focus shows | As expected. | ✅ pass |
| 97.3 | Tab through /performance?section=collections | Every field has a label, every button a name, and focus shows | As expected. | ✅ pass |
| 97.4 | Tab through /performance?section=reps | Every field has a label, every button a name, and focus shows | As expected. | ✅ pass |
| 97.5 | Tab through /performance?section=sources | Every field has a label, every button a name, and focus shows | As expected. | ✅ pass |
| 97.6 | Tab through /performance?section=ai | Every field has a label, every button a name, and focus shows | As expected. | ✅ pass |
| 97.7 | Tab through /performance/list?metric=outstanding | Every field has a label, every button a name, and focus shows | As expected. | ✅ pass |
| 97.8 | Tab through /performance/earlier | Every field has a label, every button a name, and focus shows | As expected. | ✅ pass |

### Desktop (1280×800), production mode

_Results written on 2026-12-30 10:50 UTC._

53 steps: 53 passed, 0 failed, 0 with no screen.

#### 90. The Owner notes the figures, records an enquiry, a visit, a sale and payments through the screens, and after each one the right figure moves by the right amount and no other moves (Owner/Admin)

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 90.1 | Sign in as the Owner; a QA estate with four plots and a plan | The dashboard | As expected. | ✅ pass |
| 90.2 | Open Performance from the menu and note every figure | Sales and Collections, this month | enquiries 96, qualified 49, inspections booked 18, inspections completed 3, purchases 25, sales value 331,000,000, overdue follow ups 17, collected 57,225,000, refunded 10,550,000, outstanding 1,489,875,000, overdue 1,182,000,003, overdue buyers 333, waiting to be verified 13,123,601.5 | ✅ pass |
| 90.3 | Add an enquiry | Only this moves: enquiries +1 | enquiries +1 | ✅ pass |
| 90.4 | Move the buyer to Qualified | Only this moves: qualified +1 | qualified +1 | ✅ pass |
| 90.5 | Book a site visit for today | Only this moves: inspections booked +1 | inspections booked +1 | ✅ pass |
| 90.6 | Mark the visit Completed | Only this moves: inspections completed +1 | inspections completed +1 | ✅ pass |
| 90.7 | Record a ₦10,000,000 sale | Only this moves: purchases +1, sales value +10,000,000, outstanding +10,000,000 | purchases +1, sales value +10,000,000, outstanding +10,000,000 | ✅ pass |
| 90.8 | Record a ₦2,000,000 payment | Only this moves: waiting to be verified +2,000,000 | waiting to be verified +2,000,000 | ✅ pass |
| 90.9 | Confirm it | Only this moves: collected +2,000,000, outstanding −2,000,000, waiting to be verified −2,000,000 | collected +2,000,000, outstanding −2,000,000, waiting to be verified −2,000,000 | ✅ pass |
| 90.10 | Record and confirm another, ₦1,500,000 | Only this moves: collected +1,500,000, outstanding −1,500,000 | collected +1,500,000, outstanding −1,500,000 | ✅ pass |
| 90.11 | Reverse ₦500,000 of the second one | Only this moves: collected −500,000, outstanding +500,000 | collected −500,000, outstanding +500,000 | ✅ pass |
| 90.12 | Read the sale's own page | Paid ₦3,000,000, balance ₦7,000,000: what Performance moved by | Paid ₦3,000,000, balance ₦7,000,000. | ✅ pass |
| 90.13 | Read the Collections page beside Performance | The same money collected, waiting and overdue, to the kobo | Collected ₦60,225,000, overdue ₦1,182,000,003, waiting ₦13,123,601.5 on both. | ✅ pass |
| 90.14 | Read the dashboard's enquiries card | The same number as Performance, and it opens the same list | As expected. | ✅ pass |
| 90.15 | A ₦12,345,678,900 sale: read it on the page | The exact amount added, on one line, and nothing scrolls sideways | Sales value ₦12,686,678,900. | ✅ pass |

[Screenshot 90.2](screenshots/phase-7/desktop-production/90-collections.webp) · [Screenshot 90.15](screenshots/phase-7/desktop-production/90-sales.webp)

#### 91. The Owner changes the dates and opens the list behind each figure: as many rows as the figure says, adding up to it (Owner/Admin)

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 91.1 | Sign in and open Performance | This month | As expected. | ✅ pass |
| 91.2 | Choose Last month, then Last 3 months, then This year | The address and the dates line follow each choice | Last month: November 2026. No figures for October 2026. Add them to compare Last 3 months: 1 October – 30 December 2026. No figures for 2 July – 30 September 2026, so nothing is compared. This year: 1 January – 30 December 2026. No figures for 1 January – 30 December 2025, so nothing is compared. | ✅ pass |
| 91.3 | Choose dates by hand: first the wrong way round, then today only | “The first day can't be after the last.”, then today's figures, with this run's enquiries | As expected. | ✅ pass |
| 91.4 | Type dates in the address that don't exist | It says to use real dates | As expected. | ✅ pass |
| 91.5 | Tap Enquiries and count the rows | As many rows as the figure says | 98: 98 rows. | ✅ pass |
| 91.6 | Tap Inspections booked and count the rows | As many rows as the figure says | 19: 19 rows. | ✅ pass |
| 91.7 | Tap Purchases and count the rows | As many rows as the figure says | 27: 27 rows. | ✅ pass |
| 91.8 | Tap Collected and count the rows | The rows add up to the figure | ₦60,225,000: 24 rows. | ✅ pass |
| 91.9 | Tap Outstanding and count the rows | The rows add up to the figure | ₦13,842,553,900: 353 rows. | ✅ pass |
| 91.10 | Tap Overdue and count the rows | The rows add up to the figure | ₦1,182,000,003: 333 rows. | ✅ pass |
| 91.11 | Go back from the list | Collections, with its figures | As expected. | ✅ pass |

[Screenshot 91.10](screenshots/phase-7/desktop-production/91-list.webp)

#### 92. A buyer with a sale and a payment moves to another rep: the money moves, the enquiry and the sale stay. Each rep sees only their own figures, also by typing a colleague's address (Owner/Admin, sales rep)

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 92.1 | The Owner invites two reps, Ada and Bayo; both join | Both have figures of their own, all 0 | As expected. | ✅ pass |
| 92.2 | The Owner adds a buyer as their own (the form's "Me"), then gives them to Ada, with a ₦10,000,000 sale and a ₦2,000,000 payment | The enquiry is Ada's, the first sales rep to have the buyer. Ada: 1 enquiry, 1 purchase, ₦2,000,000 collected, ₦8,000,000 outstanding; Bayo nothing | As expected. | ✅ pass |
| 92.3 | Ada opens My figures | Her own, the same as the Owner sees; two sections, no Reps | As expected. | ✅ pass |
| 92.4 | The Owner moves the buyer to Bayo | Money: all with Bayo now. Enquiry, purchase and sales value: still Ada's | Ada: 1 enquiry, 1 purchase, ₦0 collected. Bayo: ₦2,000,000 collected, ₦8,000,000 outstanding. | ✅ pass |
| 92.5 | Read the Reps section | One row each, by name, with those figures; it says money follows the buyer's rep today | 7 people; every column adds up to Everyone. | ✅ pass |
| 92.6 | Ada opens the list behind her enquiries | One row, not named: “A buyer now with another rep” | As expected. | ✅ pass |
| 92.7 | Ada types Bayo's address, and asks the API for his figures and for Reps, Sources and AI | Not found, or not allowed, every time; none of his figures | 404 for a colleague's figures, 403 for the Owner's. | ✅ pass |

[Screenshot 92.3](screenshots/phase-7/desktop-production/92-my-figures.webp) · [Screenshot 92.5](screenshots/phase-7/desktop-production/92-reps.webp)

#### 93. A campaign's ad spend is typed, and Sources says what each enquiry cost (Owner/Admin)

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 93.1 | A QA campaign with no ad spend; open Sources | “No enquiries yet”, “Add ad spend”, and never ₦0 | As expected. | ✅ pass |
| 93.2 | Tap Add ad spend, type ₦100,000, save | ₦33,333 per enquiry: 100,000 ÷ 3 to the nearest naira; “No sales yet” | As expected. | ✅ pass |
| 93.3 | Add up the sources and the campaigns | Each table adds up to the company's figures | 102 enquiries in both. | ✅ pass |

[Screenshot 93.3](screenshots/phase-7/desktop-production/93-sources.webp)

#### 94. The Owner types a QA rep's figures for months before Estapath, corrects them, and reads the comparison; the activity log keeps both (Owner/Admin)

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 94.1 | Open Bayo's figures for a whole month before Estapath | “No figures for …”, with Add them to compare | 2026-11 against 2026-10. | ✅ pass |
| 94.2 | Type letters, then 24 enquiries and ₦4,000,000 collected | Refused in words; then saved, and the month reads “24 fewer than” | As expected. | ✅ pass |
| 94.3 | Tap Change them and correct it: ₦5,000,000, and take the enquiries away | ₦5,000,000 less; what was typed is still in the boxes | As expected. | ✅ pass |
| 94.4 | Read the activity log | Both changes, old and new, and whose | As expected. | ✅ pass |
| 94.5 | Ask to type a month Estapath has | “Estapath already has …”, and the API refuses it too | As expected. | ✅ pass |

[Screenshot 94.2](screenshots/phase-7/desktop-production/94-compared.webp) · [Screenshot 94.5](screenshots/phase-7/desktop-production/94-form.webp)

#### 95. The AI drafts a message; the AI section counts it as waiting (Owner/Admin). The stack's AI is the fake provider

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 95.1 | A drafted message, not answered yet | Waiting goes up by one, and no score is shown | Waiting 172 → 173. | ✅ pass |

[Screenshot 95.1](screenshots/phase-7/desktop-production/95-ai.webp)

#### 96. A company with nothing recorded, another company asking for ours, and a page that couldn't be read (Owner/Admin)

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 96.1 | Sign up a new company and open Performance | Each section says what will appear; no wall of zeros | As expected. | ✅ pass |
| 96.2 | The Owner of Second Homes Ltd opens Performance, then asks for our rep and our sale | Their own figures; “Not found.” for ours | Second Homes: 0 purchases of its own; ours not found. | ✅ pass |
| 96.3 | The service stops answering while the earlier-figures page opens | It says so, and Try again reads it | Service temporarily unavailable, please try again. Try again | ✅ pass |

#### 97. Opening every section, list and form changes no sale, payment, balance or stage; labels, names and focus on each (Owner/Admin)

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 97.1 | Read this run's sale and buyer, open every Performance page, read them again | The same to the last character | As expected. | ✅ pass |
| 97.2 | Tab through /performance | Every field has a label, every button a name, and focus shows | As expected. | ✅ pass |
| 97.3 | Tab through /performance?section=collections | Every field has a label, every button a name, and focus shows | As expected. | ✅ pass |
| 97.4 | Tab through /performance?section=reps | Every field has a label, every button a name, and focus shows | As expected. | ✅ pass |
| 97.5 | Tab through /performance?section=sources | Every field has a label, every button a name, and focus shows | As expected. | ✅ pass |
| 97.6 | Tab through /performance?section=ai | Every field has a label, every button a name, and focus shows | As expected. | ✅ pass |
| 97.7 | Tab through /performance/list?metric=outstanding | Every field has a label, every button a name, and focus shows | As expected. | ✅ pass |
| 97.8 | Tab through /performance/earlier | Every field has a label, every button a name, and focus shows | As expected. | ✅ pass |

<!-- results-production:end -->
