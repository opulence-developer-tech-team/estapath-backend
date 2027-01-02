**File: `docs/qa/phase-7b-walkthrough.md`**

# Phase 7b walkthrough (receipts, statements and group inspection days)

A real user's run through Phase 7b on a phone (390×844, slow 3G) and a desktop (1280×800). The scenarios are in `estapath-frontend/e2e/walkthrough/phase-7b.spec.ts`, numbered 98 to 105 after Phase 7. The local stacks run the fake AI provider, and nothing leaves the machine. Every scenario makes its own QA reps, buyers, sales, payments and days; seeded money is read and never touched.

**Chromium has no phone's share sheet.** A stand-in takes the file, so these runs prove that the right file is handed over and what happens after, **not that it arrives in WhatsApp.** The owner's five-minute phone check covers that.

## Scenarios

| # | Scenario | Who |
| --- | --- | --- |
| 98 | A payment being checked has no receipt; confirmed, it has one. The file is made, opened and read, and its figures equal the sale's page. Asked for twice, it is the same receipt. Shared and answered "Not sent", then "Yes". Partly reversed, the buyer's receipt is no longer true; a new one replaces it and the buyer is told | Owner/Admin |
| 99 | A statement today, 30 days ago, tomorrow and before the sale, against the sale's page; its file; shared; sent as text | Owner/Admin |
| 100 | A day is planned, two reps add their buyers, the last seat; a buyer who is asked and says yes when it is full; the day is moved, with a buyer who agreed by phone; the day is cancelled | Owner/Admin, two reps |
| 101 | At the gate: one tap, an undo, a tap with no network, somebody never booked, an arrival undone, the gate list for one rep, closing, the day in numbers | Owner/Admin, two reps |
| 102 | The person in charge closes a day without the gate list; a mark tapped before the close arrives after it; "How did it go?" on Today and on the day's page | Two reps |
| 103 | Each step of a group day moves its own Performance figure by the right amount, and no other | Owner/Admin |
| 104 | Who sees what: another rep's receipt, statement and day; the old rep of a moved buyer; another company; a new company; a service that stops answering | Reps, another company |
| 105 | Reading every page changes nothing; labels, names and focus on each | Owner/Admin |

## Verification (28 and 29 December 2026)

Final app code: backend `89a911e`, frontend `022c8f4` (later frontend commits change only tests and scripts; the last is `fad094b`). Every count comes from the results JSON or the runner's own output.

**Three local passes, each from the reset, phases 1 to 7b, 29 December:**

| Pass | Time (WAT) | Phase 1 | 2 | 3 | 4 | 5 | 6 | 7 | 7b | Total | Failed |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Development, desktop | 03:04–03:29 | 127 | 76 | 113 | 123 | 208 | 50 | 53 | 58 | 808 | 0 |
| Production, phone (slow 3G) | 03:30–04:42 | 127 | 76 | 113 | 123 | 205 | 50 | 53 | 58 | 805 | 0 |
| Production, desktop | 04:42–05:07 | 127 | 76 | 113 | 123 | 208 | 50 | 53 | 58 | 808 | 0 |

A large import (66.3 to 66.5) is done on a desktop only, so the phone has three steps fewer. The only server error (5xx) in each pass is a 503 on `outcome-draft`, which scenario 81 asks for.

**Automatic tests:** backend 2,725 of 2,725 (115 files) and typecheck clean; frontend 374 of 374 unit tests, lint and typecheck clean; browser tests 307 of 307.

**Seeded money (local):** `a6c4e9a6156a368c` before and after.

**The Atlas check** (production, phone, slow 3G, `DB_PRIVILEGE_CHECK=true`, 04:08:17–04:41:01 UTC, from the reset):
- **168 of 168 steps passed:** scenarios 34, 35 and 38 (27 steps), 50, 51, 52, 56, 57, 64 and 67 (61), 82 and 83 (22), and 98 to 105 (58). Rule B was not needed.
- No `Database privileges:` line, no "not authorized" and no server error (5xx) in the API's or the worker's log.
- The web server's log had 7 fallbacks, all answers of 404 that scenario 104 asks for (another rep's receipt, statement and day). None was a slow read.
- **Seeded money:** `4f4ee5b03eb35ee1` before and after.
- **Role and indexes:** the owner changed the role (45 / 45 / 31 / 8) and ran `npm run db:sync-indexes` first; nothing was dropped. The API was started with `node dist/server.js`, so the check ran no index command on Atlas.

**Design shots** (`docs/design/7b/after/`, production): 48 screens at each of three sizes, and the receipt and statement files on a phone and on A4. axe 0, targets under 48 px 0, missing "e.g." 0, clipped words 0, nothing under the floating button, nothing scrolls sideways. All were looked at.

**Speed:** every check passed at the first try; the figures are in doc 10 §8.18. It ran on frontend `022c8f4` and backend `0e0a163`; the one app change after it (`89a911e`) touches only the saving of marks, no screen's load.

### Every run that failed

| When (WAT) | What failed | Cause | What was done |
| --- | --- | --- | --- |
| 28 Dec, while building | First Phase 7b runs: desktop 5 of 58 steps, phone 3 of 58 | Script faults and app faults; the app faults are in PROGRESS.md | Fixed; then 58 of 58 on both |
| 28 Dec | Browser tests, 1 of 307: `groupDayOutcome.spec.ts:68` | The test read the menu's items as Today's list | `6e97b08`, which was not enough (see 29 Dec) |
| 28 Dec | Browser tests, 1 of 307: `receiptDetails.spec.ts:9` | **Not proved.** The save worked, but the test's own next request got no answer in 5 s | 40 of 40 repeats and 1,500 requests were clean |
| 28 Dec, 19:52–21:03 | Production phone, 1 of 805: step 71.4 | The script picked the same amount twice at random; the app was right to refuse a possible duplicate | Amounts never repeat (`869679f`) |
| 28 Dec, 22:43–23:20 | Atlas check, 4 of 169: 102.4, 102.5 | **App fault:** a tap's time was worked out about a second late, so a mark made just before closing was refused | Test first, then fixed (`89a911e`); all three passes and the Atlas check run again |
| The same run | 104.4 | The script opened the page about two seconds before the buyer's move was saved | The script waits for the save (`b6c2f1f`) |
| The same run | 94.1 | It needs scenario 92, which was not in the list | Scenario 94 left out of the Atlas list; all three local passes cover it |
| 28 Dec, 23:31 – 29 Dec, 01:38 | Backend tests (57 failed) and browser tests (did not start) | The Mac went to sleep, shown by its power log | Not counted; run again with the Mac kept awake |
| 29 Dec, 01:44–02:05 | Browser tests, 1 of 307: `groupDayOutcome.spec.ts:68` | The same test fault, proved by the recording: it looked for "Show 20 more" before the list was drawn | `fad094b`; 48 of 48 repeats, then 307 of 307 |

That 102.4's refusal had exactly this reason on Atlas fits its timings and the new test, but the reason's own words were not captured in that run.

## Results

<!-- results:start -->
_Generated by `npm run walkthrough`._

### Desktop (1280×800)

_Results written on 2027-01-02 07:11 UTC._

58 steps: 58 passed, 0 failed, 0 with no screen.

#### 98. The Owner records a payment, confirms it, makes the buyer's receipt, reads the file, shares it (a stand-in for the share sheet), and part of the money is recalled (Owner/Admin)

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 98.1 | Sign in; a QA estate, a buyer, and a ₦10,000,000 sale dated 40 days ago | The sale's page | As expected. | ✅ pass |
| 98.2 | Record a ₦2,000,000 payment made 35 days ago | While it is being checked there is no way to a receipt, and its address says why | As expected. | ✅ pass |
| 98.3 | Confirm it, open Receipt for the buyer, make the receipt | ₦2,000,000 in figures and words, and what is left to pay as the sale page says | Receipt 697-871-416; the sale page: paid ₦2,000,000, balance ₦8,000,000. | ✅ pass |
| 98.4 | Download the file, open it and read it | One page; the same number, buyer, amount and balance as on the screen | Read in the file: 697-871-416, ₦2,000,000, left ₦8,000,000. | ✅ pass |
| 98.5 | Ask for the same payment's receipt again: come back to the page, and twice at once through the API | The same receipt every time | As expected. | ✅ pass |
| 98.6 | Share it, then answer Not sent | The stand-in got the PDF; nothing is on the timeline | As expected. | ✅ pass |
| 98.7 | Share it again, answer Yes, and read the buyer's timeline | “Shared as a file”, with the receipt's number | As expected. | ✅ pass |
| 98.8 | Read the sale and the buyer again | Making, reading and sharing moved no money and no stage | Paid ₦2,000,000, balance ₦8,000,000, stage paying_instalments. | ✅ pass |
| 98.9 | Reverse ₦500,000 of the payment | Straight away: the buyer holds a receipt that is no longer true | As expected. | ✅ pass |
| 98.10 | Open it, make the new receipt, and tell the buyer | ₦1,500,000, replacing the old number; the balance is the sale page's; the warning goes only once they are told | As expected. | ✅ pass |

[Screenshot 98.3](screenshots/phase-7b/desktop/98-receipt.webp) · [Screenshot 98.9](screenshots/phase-7b/desktop/98-no-longer-true.webp)

#### 99. The Owner makes the buyer's statement for today and for 30 days ago, beside the sale page, and gives it to them (Owner/Admin)

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 99.1 | Record and confirm ₦1,250,000 paid today, and record ₦300,000 that nobody has checked | The sale: paid ₦2,750,000, balance ₦7,250,000 | As expected. | ✅ pass |
| 99.2 | From the sale, open Statement for the buyer | Today: paid in all and left to pay are the sale page's; the ₦300,000 is named and not counted | Paid in all ₦2,750,000, left to pay ₦7,250,000. | ✅ pass |
| 99.3 | Choose 30 days ago | Paid in all ₦1,500,000 (the ₦2,000,000 of 35 days ago less what was recalled since), left ₦8,500,000; today's payments aren't there | As expected. | ✅ pass |
| 99.4 | Choose tomorrow, then a day before the sale | Tomorrow is refused; before the sale there is no statement | As expected. | ✅ pass |
| 99.5 | Make it, download it and read the file | The same totals as on the screen, and every payment; the recalled part as a correction | As expected. | ✅ pass |
| 99.6 | Share it and answer Not sent, then Yes | Only the Yes is on the timeline | As expected. | ✅ pass |
| 99.7 | Send as text | The words are read first; the link goes to the buyer's own number | As expected. | ✅ pass |

[Screenshot 99.2](screenshots/phase-7b/desktop/99-statement.webp)

#### 100. The Owner plans a group day with 4 seats; Ada and Bayo add their own buyers; the last seat; asking a buyer, and Said yes; the day moves and is cancelled (Owner/Admin, two sales reps)

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 100.1 | The Owner invites two reps; both join and have buyers of their own | Ada has three, Bayo two | As expected. | ✅ pass |
| 100.2 | From Inspections, the Owner plans a day in three days at 11:00, 4 seats | “0 of 4 seats taken” | As expected. | ✅ pass |
| 100.3 | Ada adds Amina with one more person, and Bola | 3 seats taken; she sees her own two | As expected. | ✅ pass |
| 100.4 | Bayo adds both of his: one seat is left | One added, the other “No seat left”, and he sees none of Ada's buyers | As expected. | ✅ pass |
| 100.5 | Ada asks Chidi with a message, and Chidi says yes when it is full | Asking takes no seat; Said yes is refused with the reason until the Owner raises the seats | As expected. | ✅ pass |
| 100.6 | The Owner moves the day by one day | Everyone coming must be told again: those who agreed by phone too, with no message to them ever logged | As expected. | ✅ pass |
| 100.7 | Ada tells Amina by message, and says she rang Bola | Each leaves her list; both are on their timelines | As expected. | ✅ pass |
| 100.8 | The Owner cancels the day: heavy rain | Every visit is cancelled, and all four are to be told | As expected. | ✅ pass |

[Screenshot 100.5](screenshots/phase-7b/desktop/100-rep-day.webp) · [Screenshot 100.6](screenshots/phase-7b/desktop/100-to-be-told.webp) · [Screenshot 100.8](screenshots/phase-7b/desktop/100-cancelled.webp)

#### 101. A group day today: marks with one tap, one undone, one with no network, an arrival and an arrival undone, one person for the gate list, and closing (Owner/Admin, two sales reps)

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 101.1 | A day that is on now, with three of Ada's buyers and one of Bayo's | Each rep sees their own | As expected. | ✅ pass |
| 101.2 | Ada taps Came for Gbenga, Came for Halima, then Undo on Halima | One tap each; Halima is not marked again | As expected. | ✅ pass |
| 101.3 | With no network, Ada taps Didn't come for Halima; the network comes back | “Waiting to be saved”, then saved only after the server's answer | As expected. | ✅ pass |
| 101.4 | Somebody arrives who was never booked, with 2 people | Looked up by number, added as Ada's buyer, on the list as Came | As expected. | ✅ pass |
| 101.5 | Another arrival is added by mistake, and undone | Off the day; they stay in Ada's list of buyers | As expected. | ✅ pass |
| 101.6 | The Owner lets Bayo mark everyone on this day | Bayo now sees Idris, with the last 3 digits only, and marks them | As expected. | ✅ pass |
| 101.7 | The Owner closes the day with one buyer left | Asked about Jumoke, marked as Didn't come; the gate list ends by itself | As expected. | ✅ pass |
| 101.8 | Read the day in numbers | Booked 4, came without a booking 1, came 3, didn't come 2, not marked 0, 5 people who came in all | Booked 4, Came without a booking 1, Came 3, Didn't come 2, Not marked 0, Cancelled 0, People who came, in all 5 | ✅ pass |

[Screenshot 101.2](screenshots/phase-7b/desktop/101-no-network.webp) · [Screenshot 101.6](screenshots/phase-7b/desktop/101-gate-list.webp) · [Screenshot 101.8](screenshots/phase-7b/desktop/101-closed.webp)

#### 102. Ada is in charge without the gate list and closes the day; Bayo's tap from before the close arrives after it; “How did it go?” on Today and on the day (Owner/Admin, two sales reps)

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 102.1 | The Owner plans a day that is on now, with Ada in charge; each rep adds a buyer | Ada can close it; she can't mark Bayo's buyer, or see them | As expected. | ✅ pass |
| 102.2 | Bayo's phone has no network; he taps Came for Lami | Waiting on his phone | As expected. | ✅ pass |
| 102.3 | Ada closes the day | “1 buyer of another rep isn't marked. Their reps will be asked.”, with no name; closed | As expected. | ✅ pass |
| 102.4 | Bayo's network comes back | The mark is saved, as tapped before the close; the timeline says it was saved later | As expected. | ✅ pass |
| 102.5 | Bayo opens Today | Lami's row: “Came on …. How did it go?”; saved in place, and the row goes | As expected. | ✅ pass |
| 102.6 | Ada writes how it went with Kemi, from the closed day's page | The count of those with nothing written goes from 1 to none | As expected. | ✅ pass |

[Screenshot 102.5](screenshots/phase-7b/desktop/102-how-did-it-go.webp)

#### 103. The Owner notes every figure, then books, marks, undoes and writes the outcome of a group day: only the inspections move (Owner/Admin)

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 103.1 | Two qualified buyers and a day that is on now; note every figure | Sales and Collections, this month | As expected. | ✅ pass |
| 103.2 | Put both on the day | Only this moves: inspections booked +2 | inspections booked +2 | ✅ pass |
| 103.3 | Mark Musa as Came | Only this moves: inspections completed +1 | inspections completed +1 | ✅ pass |
| 103.4 | Undo it | Only this moves: inspections completed −1 | inspections completed −1 | ✅ pass |
| 103.5 | Mark Musa as Came again, and Ngozi as Didn't come | Only this moves: inspections completed +1 | inspections completed +1 | ✅ pass |
| 103.6 | Write how it went, and close the day | Nothing moves | Nothing moved. | ✅ pass |

#### 104. Bayo types the address of Ada's receipt, statement and day; Ada after her buyer moved to Bayo; another company; a new company with nothing; an API that doesn't answer (all roles)

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 104.1 | Ada's buyer pays ₦1,234,000, and Ada makes the receipt | Ada reads the receipt and the statement | As expected. | ✅ pass |
| 104.2 | Bayo types the addresses of the receipt and the statement, and asks the API | “Not found” every time | As expected. | ✅ pass |
| 104.3 | Bayo opens the day of scenario 101, and tries to change, cancel and close it | His own buyer only; no Owner's buttons; 403 from the API | As expected. | ✅ pass |
| 104.4 | The Owner moves Ada's buyer to Bayo | Now Bayo reads the receipt and the statement, and Ada finds neither | As expected. | ✅ pass |
| 104.5 | The Owner of Second Homes Ltd types our receipt, statement and day | “Not found” for each, on screen and from the API | As expected. | ✅ pass |
| 104.6 | A new company opens Group days | It says what to do first; no other company's day | As expected. | ✅ pass |
| 104.7 | The service stops answering while a receipt's file is fetched | The page says the file didn't come, and Try again fetches it | As expected. | ✅ pass |

[Screenshot 104.6](screenshots/phase-7b/desktop/104-empty.webp)

#### 105. Opening receipts, statements and group days changes no sale, payment, balance or stage; labels, names and focus on each (Owner/Admin)

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 105.1 | Read this run's sale, payments and buyer, open every new page and make a statement, read them again | The same to the last character | As expected. | ✅ pass |
| 105.2 | Tab through the receipt | Every field has a label, every button a name, and focus shows | As expected. | ✅ pass |
| 105.3 | Tab through the statement | Every field has a label, every button a name, and focus shows | As expected. | ✅ pass |
| 105.4 | Tab through group days | Every field has a label, every button a name, and focus shows | As expected. | ✅ pass |
| 105.5 | Tab through planning a day | Every field has a label, every button a name, and focus shows | As expected. | ✅ pass |
| 105.6 | Tab through a day | Every field has a label, every button a name, and focus shows | As expected. | ✅ pass |

<!-- results:end -->

<!-- results-production:start -->
_Generated by `WALKTHROUGH_MODE=production npm run walkthrough`._

### Phone (390×844, slow 3G), production mode

_Results written on 2027-01-02 05:47 UTC._

58 steps: 58 passed, 0 failed, 0 with no screen.

#### 98. The Owner records a payment, confirms it, makes the buyer's receipt, reads the file, shares it (a stand-in for the share sheet), and part of the money is recalled (Owner/Admin)

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 98.1 | Sign in; a QA estate, a buyer, and a ₦10,000,000 sale dated 40 days ago | The sale's page | As expected. | ✅ pass |
| 98.2 | Record a ₦2,000,000 payment made 35 days ago | While it is being checked there is no way to a receipt, and its address says why | As expected. | ✅ pass |
| 98.3 | Confirm it, open Receipt for the buyer, make the receipt | ₦2,000,000 in figures and words, and what is left to pay as the sale page says | Receipt 981-401-615; the sale page: paid ₦2,000,000, balance ₦8,000,000. | ✅ pass |
| 98.4 | Download the file, open it and read it | One page; the same number, buyer, amount and balance as on the screen | Read in the file: 981-401-615, ₦2,000,000, left ₦8,000,000. | ✅ pass |
| 98.5 | Ask for the same payment's receipt again: come back to the page, and twice at once through the API | The same receipt every time | As expected. | ✅ pass |
| 98.6 | Share it, then answer Not sent | The stand-in got the PDF; nothing is on the timeline | As expected. | ✅ pass |
| 98.7 | Share it again, answer Yes, and read the buyer's timeline | “Shared as a file”, with the receipt's number | As expected. | ✅ pass |
| 98.8 | Read the sale and the buyer again | Making, reading and sharing moved no money and no stage | Paid ₦2,000,000, balance ₦8,000,000, stage paying_instalments. | ✅ pass |
| 98.9 | Reverse ₦500,000 of the payment | Straight away: the buyer holds a receipt that is no longer true | As expected. | ✅ pass |
| 98.10 | Open it, make the new receipt, and tell the buyer | ₦1,500,000, replacing the old number; the balance is the sale page's; the warning goes only once they are told | As expected. | ✅ pass |

[Screenshot 98.3](screenshots/phase-7b/phone-production/98-receipt.webp) · [Screenshot 98.9](screenshots/phase-7b/phone-production/98-no-longer-true.webp)

#### 99. The Owner makes the buyer's statement for today and for 30 days ago, beside the sale page, and gives it to them (Owner/Admin)

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 99.1 | Record and confirm ₦1,250,000 paid today, and record ₦300,000 that nobody has checked | The sale: paid ₦2,750,000, balance ₦7,250,000 | As expected. | ✅ pass |
| 99.2 | From the sale, open Statement for the buyer | Today: paid in all and left to pay are the sale page's; the ₦300,000 is named and not counted | Paid in all ₦2,750,000, left to pay ₦7,250,000. | ✅ pass |
| 99.3 | Choose 30 days ago | Paid in all ₦1,500,000 (the ₦2,000,000 of 35 days ago less what was recalled since), left ₦8,500,000; today's payments aren't there | As expected. | ✅ pass |
| 99.4 | Choose tomorrow, then a day before the sale | Tomorrow is refused; before the sale there is no statement | As expected. | ✅ pass |
| 99.5 | Make it, download it and read the file | The same totals as on the screen, and every payment; the recalled part as a correction | As expected. | ✅ pass |
| 99.6 | Share it and answer Not sent, then Yes | Only the Yes is on the timeline | As expected. | ✅ pass |
| 99.7 | Send as text | The words are read first; the link goes to the buyer's own number | As expected. | ✅ pass |

[Screenshot 99.2](screenshots/phase-7b/phone-production/99-statement.webp)

#### 100. The Owner plans a group day with 4 seats; Ada and Bayo add their own buyers; the last seat; asking a buyer, and Said yes; the day moves and is cancelled (Owner/Admin, two sales reps)

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 100.1 | The Owner invites two reps; both join and have buyers of their own | Ada has three, Bayo two | As expected. | ✅ pass |
| 100.2 | From Inspections, the Owner plans a day in three days at 11:00, 4 seats | “0 of 4 seats taken” | As expected. | ✅ pass |
| 100.3 | Ada adds Amina with one more person, and Bola | 3 seats taken; she sees her own two | As expected. | ✅ pass |
| 100.4 | Bayo adds both of his: one seat is left | One added, the other “No seat left”, and he sees none of Ada's buyers | As expected. | ✅ pass |
| 100.5 | Ada asks Chidi with a message, and Chidi says yes when it is full | Asking takes no seat; Said yes is refused with the reason until the Owner raises the seats | As expected. | ✅ pass |
| 100.6 | The Owner moves the day by one day | Everyone coming must be told again: those who agreed by phone too, with no message to them ever logged | As expected. | ✅ pass |
| 100.7 | Ada tells Amina by message, and says she rang Bola | Each leaves her list; both are on their timelines | As expected. | ✅ pass |
| 100.8 | The Owner cancels the day: heavy rain | Every visit is cancelled, and all four are to be told | As expected. | ✅ pass |

[Screenshot 100.5](screenshots/phase-7b/phone-production/100-rep-day.webp) · [Screenshot 100.6](screenshots/phase-7b/phone-production/100-to-be-told.webp) · [Screenshot 100.8](screenshots/phase-7b/phone-production/100-cancelled.webp)

#### 101. A group day today: marks with one tap, one undone, one with no network, an arrival and an arrival undone, one person for the gate list, and closing (Owner/Admin, two sales reps)

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 101.1 | A day that is on now, with three of Ada's buyers and one of Bayo's | Each rep sees their own | As expected. | ✅ pass |
| 101.2 | Ada taps Came for Gbenga, Came for Halima, then Undo on Halima | One tap each; Halima is not marked again | As expected. | ✅ pass |
| 101.3 | With no network, Ada taps Didn't come for Halima; the network comes back | “Waiting to be saved”, then saved only after the server's answer | As expected. | ✅ pass |
| 101.4 | Somebody arrives who was never booked, with 2 people | Looked up by number, added as Ada's buyer, on the list as Came | As expected. | ✅ pass |
| 101.5 | Another arrival is added by mistake, and undone | Off the day; they stay in Ada's list of buyers | As expected. | ✅ pass |
| 101.6 | The Owner lets Bayo mark everyone on this day | Bayo now sees Idris, with the last 3 digits only, and marks them | As expected. | ✅ pass |
| 101.7 | The Owner closes the day with one buyer left | Asked about Jumoke, marked as Didn't come; the gate list ends by itself | As expected. | ✅ pass |
| 101.8 | Read the day in numbers | Booked 4, came without a booking 1, came 3, didn't come 2, not marked 0, 5 people who came in all | Booked 4, Came without a booking 1, Came 3, Didn't come 2, Not marked 0, Cancelled 0, People who came, in all 5 | ✅ pass |

[Screenshot 101.2](screenshots/phase-7b/phone-production/101-no-network.webp) · [Screenshot 101.6](screenshots/phase-7b/phone-production/101-gate-list.webp) · [Screenshot 101.8](screenshots/phase-7b/phone-production/101-closed.webp)

#### 102. Ada is in charge without the gate list and closes the day; Bayo's tap from before the close arrives after it; “How did it go?” on Today and on the day (Owner/Admin, two sales reps)

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 102.1 | The Owner plans a day that is on now, with Ada in charge; each rep adds a buyer | Ada can close it; she can't mark Bayo's buyer, or see them | As expected. | ✅ pass |
| 102.2 | Bayo's phone has no network; he taps Came for Lami | Waiting on his phone | As expected. | ✅ pass |
| 102.3 | Ada closes the day | “1 buyer of another rep isn't marked. Their reps will be asked.”, with no name; closed | As expected. | ✅ pass |
| 102.4 | Bayo's network comes back | The mark is saved, as tapped before the close; the timeline says it was saved later | As expected. | ✅ pass |
| 102.5 | Bayo opens Today | Lami's row: “Came on …. How did it go?”; saved in place, and the row goes | As expected. | ✅ pass |
| 102.6 | Ada writes how it went with Kemi, from the closed day's page | The count of those with nothing written goes from 1 to none | As expected. | ✅ pass |

[Screenshot 102.5](screenshots/phase-7b/phone-production/102-how-did-it-go.webp)

#### 103. The Owner notes every figure, then books, marks, undoes and writes the outcome of a group day: only the inspections move (Owner/Admin)

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 103.1 | Two qualified buyers and a day that is on now; note every figure | Sales and Collections, this month | As expected. | ✅ pass |
| 103.2 | Put both on the day | Only this moves: inspections booked +2 | inspections booked +2 | ✅ pass |
| 103.3 | Mark Musa as Came | Only this moves: inspections completed +1 | inspections completed +1 | ✅ pass |
| 103.4 | Undo it | Only this moves: inspections completed −1 | inspections completed −1 | ✅ pass |
| 103.5 | Mark Musa as Came again, and Ngozi as Didn't come | Only this moves: inspections completed +1 | inspections completed +1 | ✅ pass |
| 103.6 | Write how it went, and close the day | Nothing moves | Nothing moved. | ✅ pass |

#### 104. Bayo types the address of Ada's receipt, statement and day; Ada after her buyer moved to Bayo; another company; a new company with nothing; an API that doesn't answer (all roles)

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 104.1 | Ada's buyer pays ₦1,234,000, and Ada makes the receipt | Ada reads the receipt and the statement | As expected. | ✅ pass |
| 104.2 | Bayo types the addresses of the receipt and the statement, and asks the API | “Not found” every time | As expected. | ✅ pass |
| 104.3 | Bayo opens the day of scenario 101, and tries to change, cancel and close it | His own buyer only; no Owner's buttons; 403 from the API | As expected. | ✅ pass |
| 104.4 | The Owner moves Ada's buyer to Bayo | Now Bayo reads the receipt and the statement, and Ada finds neither | As expected. | ✅ pass |
| 104.5 | The Owner of Second Homes Ltd types our receipt, statement and day | “Not found” for each, on screen and from the API | As expected. | ✅ pass |
| 104.6 | A new company opens Group days | It says what to do first; no other company's day | As expected. | ✅ pass |
| 104.7 | The service stops answering while a receipt's file is fetched | The page says the file didn't come, and Try again fetches it | As expected. | ✅ pass |

[Screenshot 104.6](screenshots/phase-7b/phone-production/104-empty.webp)

#### 105. Opening receipts, statements and group days changes no sale, payment, balance or stage; labels, names and focus on each (Owner/Admin)

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 105.1 | Read this run's sale, payments and buyer, open every new page and make a statement, read them again | The same to the last character | As expected. | ✅ pass |
| 105.2 | Tab through the receipt | Every field has a label, every button a name, and focus shows | As expected. | ✅ pass |
| 105.3 | Tab through the statement | Every field has a label, every button a name, and focus shows | As expected. | ✅ pass |
| 105.4 | Tab through group days | Every field has a label, every button a name, and focus shows | As expected. | ✅ pass |
| 105.5 | Tab through planning a day | Every field has a label, every button a name, and focus shows | As expected. | ✅ pass |
| 105.6 | Tab through a day | Every field has a label, every button a name, and focus shows | As expected. | ✅ pass |

### Desktop (1280×800), production mode

_Results written on 2027-01-02 06:31 UTC._

58 steps: 58 passed, 0 failed, 0 with no screen.

#### 98. The Owner records a payment, confirms it, makes the buyer's receipt, reads the file, shares it (a stand-in for the share sheet), and part of the money is recalled (Owner/Admin)

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 98.1 | Sign in; a QA estate, a buyer, and a ₦10,000,000 sale dated 40 days ago | The sale's page | As expected. | ✅ pass |
| 98.2 | Record a ₦2,000,000 payment made 35 days ago | While it is being checked there is no way to a receipt, and its address says why | As expected. | ✅ pass |
| 98.3 | Confirm it, open Receipt for the buyer, make the receipt | ₦2,000,000 in figures and words, and what is left to pay as the sale page says | Receipt 290-167-956; the sale page: paid ₦2,000,000, balance ₦8,000,000. | ✅ pass |
| 98.4 | Download the file, open it and read it | One page; the same number, buyer, amount and balance as on the screen | Read in the file: 290-167-956, ₦2,000,000, left ₦8,000,000. | ✅ pass |
| 98.5 | Ask for the same payment's receipt again: come back to the page, and twice at once through the API | The same receipt every time | As expected. | ✅ pass |
| 98.6 | Share it, then answer Not sent | The stand-in got the PDF; nothing is on the timeline | As expected. | ✅ pass |
| 98.7 | Share it again, answer Yes, and read the buyer's timeline | “Shared as a file”, with the receipt's number | As expected. | ✅ pass |
| 98.8 | Read the sale and the buyer again | Making, reading and sharing moved no money and no stage | Paid ₦2,000,000, balance ₦8,000,000, stage paying_instalments. | ✅ pass |
| 98.9 | Reverse ₦500,000 of the payment | Straight away: the buyer holds a receipt that is no longer true | As expected. | ✅ pass |
| 98.10 | Open it, make the new receipt, and tell the buyer | ₦1,500,000, replacing the old number; the balance is the sale page's; the warning goes only once they are told | As expected. | ✅ pass |

[Screenshot 98.3](screenshots/phase-7b/desktop-production/98-receipt.webp) · [Screenshot 98.9](screenshots/phase-7b/desktop-production/98-no-longer-true.webp)

#### 99. The Owner makes the buyer's statement for today and for 30 days ago, beside the sale page, and gives it to them (Owner/Admin)

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 99.1 | Record and confirm ₦1,250,000 paid today, and record ₦300,000 that nobody has checked | The sale: paid ₦2,750,000, balance ₦7,250,000 | As expected. | ✅ pass |
| 99.2 | From the sale, open Statement for the buyer | Today: paid in all and left to pay are the sale page's; the ₦300,000 is named and not counted | Paid in all ₦2,750,000, left to pay ₦7,250,000. | ✅ pass |
| 99.3 | Choose 30 days ago | Paid in all ₦1,500,000 (the ₦2,000,000 of 35 days ago less what was recalled since), left ₦8,500,000; today's payments aren't there | As expected. | ✅ pass |
| 99.4 | Choose tomorrow, then a day before the sale | Tomorrow is refused; before the sale there is no statement | As expected. | ✅ pass |
| 99.5 | Make it, download it and read the file | The same totals as on the screen, and every payment; the recalled part as a correction | As expected. | ✅ pass |
| 99.6 | Share it and answer Not sent, then Yes | Only the Yes is on the timeline | As expected. | ✅ pass |
| 99.7 | Send as text | The words are read first; the link goes to the buyer's own number | As expected. | ✅ pass |

[Screenshot 99.2](screenshots/phase-7b/desktop-production/99-statement.webp)

#### 100. The Owner plans a group day with 4 seats; Ada and Bayo add their own buyers; the last seat; asking a buyer, and Said yes; the day moves and is cancelled (Owner/Admin, two sales reps)

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 100.1 | The Owner invites two reps; both join and have buyers of their own | Ada has three, Bayo two | As expected. | ✅ pass |
| 100.2 | From Inspections, the Owner plans a day in three days at 11:00, 4 seats | “0 of 4 seats taken” | As expected. | ✅ pass |
| 100.3 | Ada adds Amina with one more person, and Bola | 3 seats taken; she sees her own two | As expected. | ✅ pass |
| 100.4 | Bayo adds both of his: one seat is left | One added, the other “No seat left”, and he sees none of Ada's buyers | As expected. | ✅ pass |
| 100.5 | Ada asks Chidi with a message, and Chidi says yes when it is full | Asking takes no seat; Said yes is refused with the reason until the Owner raises the seats | As expected. | ✅ pass |
| 100.6 | The Owner moves the day by one day | Everyone coming must be told again: those who agreed by phone too, with no message to them ever logged | As expected. | ✅ pass |
| 100.7 | Ada tells Amina by message, and says she rang Bola | Each leaves her list; both are on their timelines | As expected. | ✅ pass |
| 100.8 | The Owner cancels the day: heavy rain | Every visit is cancelled, and all four are to be told | As expected. | ✅ pass |

[Screenshot 100.5](screenshots/phase-7b/desktop-production/100-rep-day.webp) · [Screenshot 100.6](screenshots/phase-7b/desktop-production/100-to-be-told.webp) · [Screenshot 100.8](screenshots/phase-7b/desktop-production/100-cancelled.webp)

#### 101. A group day today: marks with one tap, one undone, one with no network, an arrival and an arrival undone, one person for the gate list, and closing (Owner/Admin, two sales reps)

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 101.1 | A day that is on now, with three of Ada's buyers and one of Bayo's | Each rep sees their own | As expected. | ✅ pass |
| 101.2 | Ada taps Came for Gbenga, Came for Halima, then Undo on Halima | One tap each; Halima is not marked again | As expected. | ✅ pass |
| 101.3 | With no network, Ada taps Didn't come for Halima; the network comes back | “Waiting to be saved”, then saved only after the server's answer | As expected. | ✅ pass |
| 101.4 | Somebody arrives who was never booked, with 2 people | Looked up by number, added as Ada's buyer, on the list as Came | As expected. | ✅ pass |
| 101.5 | Another arrival is added by mistake, and undone | Off the day; they stay in Ada's list of buyers | As expected. | ✅ pass |
| 101.6 | The Owner lets Bayo mark everyone on this day | Bayo now sees Idris, with the last 3 digits only, and marks them | As expected. | ✅ pass |
| 101.7 | The Owner closes the day with one buyer left | Asked about Jumoke, marked as Didn't come; the gate list ends by itself | As expected. | ✅ pass |
| 101.8 | Read the day in numbers | Booked 4, came without a booking 1, came 3, didn't come 2, not marked 0, 5 people who came in all | Booked 4, Came without a booking 1, Came 3, Didn't come 2, Not marked 0, Cancelled 0, People who came, in all 5 | ✅ pass |

[Screenshot 101.2](screenshots/phase-7b/desktop-production/101-no-network.webp) · [Screenshot 101.6](screenshots/phase-7b/desktop-production/101-gate-list.webp) · [Screenshot 101.8](screenshots/phase-7b/desktop-production/101-closed.webp)

#### 102. Ada is in charge without the gate list and closes the day; Bayo's tap from before the close arrives after it; “How did it go?” on Today and on the day (Owner/Admin, two sales reps)

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 102.1 | The Owner plans a day that is on now, with Ada in charge; each rep adds a buyer | Ada can close it; she can't mark Bayo's buyer, or see them | As expected. | ✅ pass |
| 102.2 | Bayo's phone has no network; he taps Came for Lami | Waiting on his phone | As expected. | ✅ pass |
| 102.3 | Ada closes the day | “1 buyer of another rep isn't marked. Their reps will be asked.”, with no name; closed | As expected. | ✅ pass |
| 102.4 | Bayo's network comes back | The mark is saved, as tapped before the close; the timeline says it was saved later | As expected. | ✅ pass |
| 102.5 | Bayo opens Today | Lami's row: “Came on …. How did it go?”; saved in place, and the row goes | As expected. | ✅ pass |
| 102.6 | Ada writes how it went with Kemi, from the closed day's page | The count of those with nothing written goes from 1 to none | As expected. | ✅ pass |

[Screenshot 102.5](screenshots/phase-7b/desktop-production/102-how-did-it-go.webp)

#### 103. The Owner notes every figure, then books, marks, undoes and writes the outcome of a group day: only the inspections move (Owner/Admin)

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 103.1 | Two qualified buyers and a day that is on now; note every figure | Sales and Collections, this month | As expected. | ✅ pass |
| 103.2 | Put both on the day | Only this moves: inspections booked +2 | inspections booked +2 | ✅ pass |
| 103.3 | Mark Musa as Came | Only this moves: inspections completed +1 | inspections completed +1 | ✅ pass |
| 103.4 | Undo it | Only this moves: inspections completed −1 | inspections completed −1 | ✅ pass |
| 103.5 | Mark Musa as Came again, and Ngozi as Didn't come | Only this moves: inspections completed +1 | inspections completed +1 | ✅ pass |
| 103.6 | Write how it went, and close the day | Nothing moves | Nothing moved. | ✅ pass |

#### 104. Bayo types the address of Ada's receipt, statement and day; Ada after her buyer moved to Bayo; another company; a new company with nothing; an API that doesn't answer (all roles)

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 104.1 | Ada's buyer pays ₦1,234,000, and Ada makes the receipt | Ada reads the receipt and the statement | As expected. | ✅ pass |
| 104.2 | Bayo types the addresses of the receipt and the statement, and asks the API | “Not found” every time | As expected. | ✅ pass |
| 104.3 | Bayo opens the day of scenario 101, and tries to change, cancel and close it | His own buyer only; no Owner's buttons; 403 from the API | As expected. | ✅ pass |
| 104.4 | The Owner moves Ada's buyer to Bayo | Now Bayo reads the receipt and the statement, and Ada finds neither | As expected. | ✅ pass |
| 104.5 | The Owner of Second Homes Ltd types our receipt, statement and day | “Not found” for each, on screen and from the API | As expected. | ✅ pass |
| 104.6 | A new company opens Group days | It says what to do first; no other company's day | As expected. | ✅ pass |
| 104.7 | The service stops answering while a receipt's file is fetched | The page says the file didn't come, and Try again fetches it | As expected. | ✅ pass |

[Screenshot 104.6](screenshots/phase-7b/desktop-production/104-empty.webp)

#### 105. Opening receipts, statements and group days changes no sale, payment, balance or stage; labels, names and focus on each (Owner/Admin)

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 105.1 | Read this run's sale, payments and buyer, open every new page and make a statement, read them again | The same to the last character | As expected. | ✅ pass |
| 105.2 | Tab through the receipt | Every field has a label, every button a name, and focus shows | As expected. | ✅ pass |
| 105.3 | Tab through the statement | Every field has a label, every button a name, and focus shows | As expected. | ✅ pass |
| 105.4 | Tab through group days | Every field has a label, every button a name, and focus shows | As expected. | ✅ pass |
| 105.5 | Tab through planning a day | Every field has a label, every button a name, and focus shows | As expected. | ✅ pass |
| 105.6 | Tab through a day | Every field has a label, every button a name, and focus shows | As expected. | ✅ pass |

<!-- results-production:end -->
