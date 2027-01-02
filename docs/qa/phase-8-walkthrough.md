**File: `docs/qa/phase-8-walkthrough.md`**

# Phase 8 walkthrough (Part 8.1: removing a buyer's details, private files, speed)

A real user's run through Part 8.1 on a phone (390×844, slow 3G) and a desktop (1280×800). The scenarios are in `estapath-frontend/e2e/walkthrough/phase-8.spec.ts`, numbered 106 to 110 after Phase 7b. In production mode every request goes through the proxy, and every file is in the local cloud store. Every scenario makes its own QA reps, buyers, sales and payments; seeded money is read and never touched.

## Scenarios

| # | Scenario | Who |
| --- | --- | --- |
| 106 | A buyer who only enquired and one who paid in full are removed; one who still owes is refused. Every figure and every amount before, straight after, and once the worker has finished | Owner/Admin |
| 107 | Both are looked for on every screen, in the search, the downloads, the receipt and the activity log; a bank takes a payment back; the locked record is opened with a reason | Owner/Admin |
| 108 | The rep whose buyer it was, and another company, try the removal, the list and the locked record | A rep, another company |
| 109 | A receipt found by its number; a group day's two answers; a logo; a slip's photo out of the store; a chat's messages that come with their page | Owner/Admin, a rep |
| 110 | Labels, names and focus on the new screens; a removal with the keyboard alone | Owner/Admin |

## Verification (29 and 30 December 2026)

Final app code: backend `55b7757` (later commits change only scripts, tests and documents), frontend `63e1bc0` (`df901f7` after it adds a speed check only). Every count comes from the results JSON or the runner's own output.

**Three local passes, each from the reset, phases 1 to 8, 30 December:**

| Pass | Time (WAT) | Phase 1 | 2 | 3 | 4 | 5 | 6 | 7 | 7b | 8 | Total | Failed |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Production, phone (slow 3G) | 09:54–11:16 | 127 | 76 | 113 | 123 | 205 | 50 | 53 | 58 | 37 | 842 | 0 |
| Production, desktop | 11:18–12:01 | 127 | 76 | 113 | 123 | 208 | 50 | 53 | 58 | 37 | 845 | 0 |
| Development, desktop | 13:40–14:25 | 127 | 76 | 113 | 123 | 208 | 50 | 53 | 58 | 37 | 845 | 0 |

- They ran on frontend `dd0e2f0`. One app change came after them, `63e1bc0`: a sentence moved out of a list on the locked record, for screen readers. Scenarios 106 to 110 were run again on it: 37 of 37 on the production phone and 37 of 37 on the production desktop.
- The reports of all nine phases, and the results below, are those passes' own.
- Only this phase's pictures are new (0.9 MB; the design shots, 3.7 MB). Earlier scenarios ran and are counted, but keep the pictures of their own phases (RUNBOOK §4).

**One more pass on 1 January 2027, after the owner's review,** because the production passes above ran without five indexes (18 §H) and a second fault was found (PROGRESS, "One fix after the review"). Backend `be1324b`, frontend `990a64e`, from the reset:

| Pass | Time (WAT) | Phase 1 | 2 | 3 | 4 | 5 | 6 | 7 | 7b | 8 | Total | Failed |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Production, desktop | 15:22–15:54 | 127 | 76 | 113 | 123 | 208 | 50 | 53 | 58 | 37 | 845 | 0 |

- The production desktop results in the nine reports are now this pass's. The other two passes' results are those of 30 December.
- Seeded money `a6c4e9a6156a368c` before and after. Backend 2,863 of 2,863 tests (128 files). Browser tests: 322 of 322 in one full run with the five indexes; the 13 files that the second fix touches were run again after it (177 tests, one failed by its own fault; corrected, and its file 35 of 35).

**Automatic tests, 30 December:** backend 2,851 of 2,851 (127 files) and typecheck clean; frontend 407 of 407 unit tests, lint and typecheck clean; browser tests 322: 320 passed in the full run and the other two after their own faults were corrected (see the table below).

**Seeded money (local):** `a6c4e9a6156a368c` before and after.

**The Atlas check, 1 January 2027** (production, phone, slow 3G, `DB_PRIVILEGE_CHECK=true`, 17:23:53–17:42:25 WAT, from the reset; backend `9fdd786`, frontend `4a50004`):
- **60 of 60 steps passed:** scenario 74, one chat import (8 steps), 90, Collections beside Performance (15), and 106 to 110 (37). Rule B was not needed.
- **Step 90.13,** the figures that the second fault had made different: collected ₦3,000,000, overdue ₦3,000,000 and waiting ₦1,242,000 on both pages.
- No `Database privileges:` line, no "not authorized", no error line and no server error (5xx) in the API's or the worker's log.
- The web server's log had 5 fallbacks: four answers of 404 that the scenarios ask for, and one slow read of the dashboard (`reason: [timeout]`). No step failed because of it.
- **Role and indexes:** the owner changed the role (46 / 46 / 33 / 8) and ran `npm run db:sync-indexes`: 12 built, 0 dropped. Before the check they were confirmed by reading only: all 12 are there, and none of the 156 declared is missing. The API was started with `node dist/server.js` and the seed container was not started, so the check ran no index command on Atlas.
- **Seeded money:** `4f4ee5b03eb35ee1` before and after.

**Phases 4, 7 and 8 again on a phone, 1 January 2027,** because `be1324b` changed a figure on Home and Collections after the full phone pass of 30 December. Local database, production mode, phone, slow 3G, from the reset, backend `9fdd786`, frontend `4a50004`:

| Run | Time (WAT) | Phase 4 | 7 | 8 | Total | Failed |
| --- | --- | --- | --- | --- | --- | --- |
| Production, phone (slow 3G), partial | 17:43:43–18:10:50 | 123 | 53 | 37 | 213 | 0 |

- It is a partial run: its results are apart, and the full pass's results files and reports did not change (the same checksum before and after). The results below are still those of the full passes. No phase needed an earlier one.
- Step 90.13: collected ₦56,000,000, overdue ₦8,000,000 and waiting ₦5,443,623 on both pages.
- Seeded money `a6c4e9a6156a368c` before and after. No server error (5xx).
- **One error line in the API's log, at its start:** "the check that files are private could not run". The local file store had just been started and took more than the 10 seconds allowed for its first write. The API then starts without the check, as designed (`src/storage/s3.ts`), and doesn't repeat it until its next start. Asked directly afterwards, the store refused a stranger's read of its list and of a file (403). On the Atlas check's start the line was not there.
- **Older money still waiting, in two pictures:** [Home](../design/8.1/waiting/after/phone/home.webp) and [Collections](../design/8.1/waiting/after/phone/collections.webp). A QA payment of ₦123,456,789.50 dated 15 December raised both from ₦5,443,623 to ₦128,900,412.50, and Performance said the same. No figure is clipped, nothing scrolls sideways, axe 0. Taken by `e2e/design/waiting.spec.ts`.

**Design shots** (`docs/design/8.1/after/`, production): 15 screens at each of three sizes. axe 0, targets under 48 px 0, missing "e.g." 0, clipped words 0, nothing under the floating button, nothing scrolls sideways. All three sizes were looked at. **tailwind-merge's removal:** 58 pages were drawn by the build before Part 8.1 and by the new one, over the same data, on a phone and a desktop. 108 of the 116 pictures are the same to the pixel. The other eight: the activity log (amounts, on purpose), the time of day on two Performance pages, and the AI usage page, whose rows the database gives back in no fixed order in either build.

**Speed:** doc 10 §8.19.

### Every run that failed

| When (WAT) | What failed | Cause | What was done |
| --- | --- | --- | --- |
| 29 Dec, 21:33–22:51 | Production phone, 1 of 842: step 69.5, an error in the browser's console | The seeded slips' photos were on the server's disk and never in the store. Proved: 404 for each | The production run copies them into the store first (`1985d89`) |
| 30 Dec, 00:34 and 00:57 | Two checks of first taps: "the page's scripts never ran" | The Mac went to sleep at 00:49:09, shown by its power log | Speed checks keep the Mac awake (`dd0e2f0`) |
| 30 Dec, 05:12 and 05:31 | `fetchAhead.spec.ts`: the browser didn't start; a tap test took 17 minutes | The same | The Mac was kept awake; run again |
| 30 Dec, 06:55–07:17 | Browser tests, 2 of 322: `fetchAhead.spec.ts:69`, `messages.spec.ts:332` | Test faults: the two requests of a pair may be seen in either order; the message box's scripts were counted with what is fetched ahead for the menu | Corrected; both files 26 of 26, twice |
| 30 Dec, 08:18 and 12:24 | Two passes stopped by hand, no step failed | Less than 10 GB free on the disk: another project's build filled the memory, and macOS moved it to disk | Stopped as the rule says, then run again in full |
| 30 Dec, 12:39–13:39 | Development desktop, 1 of 845: step 81.3, "socket hang up" | The script's own request to the API used a kept connection that the server had closed. The effect was reproduced (5 of 11 requests after 6 seconds idle), but not proved for this one request | Each such request asks for its own connection (`db34bdb`); the pass run again in full: 845 of 845 |
| 1 Jan, 14:20 | No step ran | My command named the pass wrongly | Started again |
| 1 Jan, 14:21–14:52 | Production desktop, 2 of 845. 90.13: Collections and Performance showed different money waiting | **App fault** since 5 December: Collections left out payments from earlier months | Fixed (`be1324b`), tests first; the pass run again in full |
| The same | 91.2: "This year" read "This month" | Test fault: in January they are the same days | The step expects it (`990a64e`) |
| 1 Jan, 15:00 | Browser test `performance.spec.ts:203`, 1 of 177 | Test fault: with one payment the page says "makes up", and the test knew only "make up" | It now checks the exact count; 35 of 35 in its file |
| 30 Dec, 14:28 | Design shots: axe `definition-list` on the locked record | **App fault:** a sentence inside a list of terms and answers | Fixed (`63e1bc0`); 0 on all three sizes |

## Results

<!-- results-production:start -->
_Generated by `WALKTHROUGH_MODE=production npm run walkthrough`._

### Phone (390×844, slow 3G), production mode

_Results written on 2027-01-02 05:57 UTC._

37 steps: 37 passed, 0 failed, 0 with no screen.

#### 106. The Owner removes the details of a buyer who only enquired and of one who paid in full, and tries one who still owes; every figure and balance is the same to the kobo (Owner/Admin)

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 106.1 | Sign in; a QA estate with plots at ₦9,876,543.21, and a new rep | Ready | As expected. | ✅ pass |
| 106.2 | Add a buyer who only enquires, with a note and a follow-up that is late | On their timeline | As expected. | ✅ pass |
| 106.3 | Add a buyer who buys a plot and pays all of it in two payments, the first with a photo of the slip | Balance ₦0, and a receipt made for them | Receipt 169-530-979. | ✅ pass |
| 106.4 | Add a buyer who buys and pays only the first part | They still owe | As expected. | ✅ pass |
| 106.5 | Note every figure on Performance, and every amount on the sale, its payments and the dashboard | Read, to the kobo | 13 figures and 70 amounts. | ✅ pass |
| 106.6 | Try to remove the buyer who still owes | Refused, with the amount, the way to settle it, and what to do if they only want no more calls | As expected. | ✅ pass |
| 106.7 | Open the enquirer's removal: read what goes, type the wrong name, then the right one | Nothing is kept of somebody who never paid; the wrong name is refused | As expected. | ✅ pass |
| 106.8 | Open the payer's removal and confirm | The screen says what is kept locked and until when, and never that the law says so | As expected. | ✅ pass |
| 106.9 | Read every figure and every amount again | All the same to the kobo; only follow-ups that are late now may be fewer | The same: 12 figures, 70 amounts. Late follow-ups 17, then 17. | ✅ pass |
| 106.10 | Wait for the worker to finish both | Settings, Removed buyers says Finished for each | As expected. | ✅ pass |
| 106.11 | Read the figures and amounts once more, with the worker done | Still the same | As expected. | ✅ pass |

[Screenshot 106.6](screenshots/phase-8/phone-production/106-still-owes.webp) · [Screenshot 106.7](screenshots/phase-8/phone-production/106-what-goes-and-what-stays.webp)

#### 107. The Owner looks for both buyers on every screen, in the search, the downloads, the receipt and the activity log; opens the locked record; and corrects a payment that a bank took back (Owner/Admin)

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 107.1 | Type each one's address, in their pages' every form | “Buyer not found.” for each; their statement with no name on it | As expected. | ✅ pass |
| 107.2 | Look for them on every list: Home, Buyers, Today, Payments, Collections, Inspections, Campaigns, Imports, Performance | Neither name nor number on any | 11 screens. | ✅ pass |
| 107.3 | Search for each name and number | Nothing found | As expected. | ✅ pass |
| 107.4 | Open the payer's sale and both payments | The money is there as “Removed buyer”, with no way to their page and nobody to call | As expected. | ✅ pass |
| 107.5 | Open the receipt made for them, and its file | The number and the amount; “Name removed at the buyer's request” for the name | As expected. | ✅ pass |
| 107.6 | Download the buyers, the sales and the payments | Neither buyer in the first; the sale and the payments as “Removed buyer” | As expected. | ✅ pass |
| 107.7 | Read the activity log | Who removed the details and when, never whose; and payments with their amounts | As expected. | ✅ pass |
| 107.8 | The bank takes back ₦1,000,000.10 of the first payment | The sale owes it again, under “Removed buyer”; nobody to message or call, and the way to the locked record | As expected. | ✅ pass |
| 107.9 | Open the locked record: first without a reason, then with one | Refused without; then the name, the number, the sender and the photo | As expected. | ✅ pass |
| 107.10 | The enquirer's row | No locked record: nothing of theirs is left to open | As expected. | ✅ pass |
| 107.11 | Add a new buyer with the enquirer's old number | Allowed: the number is free, and nothing joins the two | As expected. | ✅ pass |

[Screenshot 107.4](screenshots/phase-8/phone-production/107-sale-of-a-removed-buyer.webp) · [Screenshot 107.7](screenshots/phase-8/phone-production/107-activity-log.webp)

#### 108. The rep whose buyer it was, and the Owner of Second Homes Ltd, try the removal, the list and the locked record (sales rep; another company)

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 108.1 | The rep adds a buyer of their own and opens the page | No way to remove the details | As expected. | ✅ pass |
| 108.2 | The rep types the addresses, and asks the API | “You do not have access to this.”, and 403 for each | As expected. | ✅ pass |
| 108.3 | The rep looks for the buyer who was theirs | Gone from their list, their search and Today | As expected. | ✅ pass |
| 108.4 | The Owner of Second Homes Ltd asks for our buyer's removal and our locked record | Not found, and their own list doesn't show ours | As expected. | ✅ pass |
| 108.5 | The rep's buyer is still there | Nothing was removed | As expected. | ✅ pass |

#### 109. The Owner finds a receipt by its number, marks a group day, puts a logo on receipts, and opens a slip's photo; then reads a chat's messages (Owner/Admin, sales rep)

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 109.1 | Make a receipt for the buyer who still owes, and search for its number | One receipt, and it opens | Found 824-650-063. | ✅ pass |
| 109.2 | Type it without the dashes, and a rep and another company type it | Found by the Owner; nothing for a rep whose buyer it isn't | As expected. | ✅ pass |
| 109.3 | A group day today at the QA estate with three buyers | Each buyer's row has its two answers side by side, none hidden | As expected. | ✅ pass |
| 109.4 | Mark one Came and one Didn't come | Saved, and still there after opening the page again | As expected. | ✅ pass |
| 109.5 | Put a logo on receipts, and record a payment with a photo | The logo shows in Settings and is in the receipt's file; the photo opens on the payment, the very same bytes | As expected. | ✅ pass |
| 109.6 | Ask who may read the photo without signing in, and where the files are | Nobody; in production mode none is on the server's own disk | No file on the server's disk: all are in the store. | ✅ pass |
| 109.7 | Import a chat for the rep's buyer, and open its messages and its review | Each comes with its page: the browser asks the API for neither | As expected. | ✅ pass |

[Screenshot 109.4](screenshots/phase-8/phone-production/109-group-day.webp)

#### 110. Labels, names and focus on the removal page, Removed buyers and the locked record (Owner/Admin)

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 110.1 | Tab through the removal page | Every field has a label, every button a name, and focus shows | As expected. | ✅ pass |
| 110.2 | Tab through Removed buyers, then through the locked record's question | The same | As expected. | ✅ pass |
| 110.3 | Remove the details with the keyboard alone | Done, and back on Buyers | As expected. | ✅ pass |

### Desktop (1280×800), production mode

_Results written on 2027-01-02 06:38 UTC._

37 steps: 37 passed, 0 failed, 0 with no screen.

#### 106. The Owner removes the details of a buyer who only enquired and of one who paid in full, and tries one who still owes; every figure and balance is the same to the kobo (Owner/Admin)

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 106.1 | Sign in; a QA estate with plots at ₦9,876,543.21, and a new rep | Ready | As expected. | ✅ pass |
| 106.2 | Add a buyer who only enquires, with a note and a follow-up that is late | On their timeline | As expected. | ✅ pass |
| 106.3 | Add a buyer who buys a plot and pays all of it in two payments, the first with a photo of the slip | Balance ₦0, and a receipt made for them | Receipt 386-330-211. | ✅ pass |
| 106.4 | Add a buyer who buys and pays only the first part | They still owe | As expected. | ✅ pass |
| 106.5 | Note every figure on Performance, and every amount on the sale, its payments and the dashboard | Read, to the kobo | 13 figures and 70 amounts. | ✅ pass |
| 106.6 | Try to remove the buyer who still owes | Refused, with the amount, the way to settle it, and what to do if they only want no more calls | As expected. | ✅ pass |
| 106.7 | Open the enquirer's removal: read what goes, type the wrong name, then the right one | Nothing is kept of somebody who never paid; the wrong name is refused | As expected. | ✅ pass |
| 106.8 | Open the payer's removal and confirm | The screen says what is kept locked and until when, and never that the law says so | As expected. | ✅ pass |
| 106.9 | Read every figure and every amount again | All the same to the kobo; only follow-ups that are late now may be fewer | The same: 12 figures, 70 amounts. Late follow-ups 17, then 17. | ✅ pass |
| 106.10 | Wait for the worker to finish both | Settings, Removed buyers says Finished for each | As expected. | ✅ pass |
| 106.11 | Read the figures and amounts once more, with the worker done | Still the same | As expected. | ✅ pass |

[Screenshot 106.6](screenshots/phase-8/desktop-production/106-still-owes.webp) · [Screenshot 106.7](screenshots/phase-8/desktop-production/106-what-goes-and-what-stays.webp)

#### 107. The Owner looks for both buyers on every screen, in the search, the downloads, the receipt and the activity log; opens the locked record; and corrects a payment that a bank took back (Owner/Admin)

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 107.1 | Type each one's address, in their pages' every form | “Buyer not found.” for each; their statement with no name on it | As expected. | ✅ pass |
| 107.2 | Look for them on every list: Home, Buyers, Today, Payments, Collections, Inspections, Campaigns, Imports, Performance | Neither name nor number on any | 11 screens. | ✅ pass |
| 107.3 | Search for each name and number | Nothing found | As expected. | ✅ pass |
| 107.4 | Open the payer's sale and both payments | The money is there as “Removed buyer”, with no way to their page and nobody to call | As expected. | ✅ pass |
| 107.5 | Open the receipt made for them, and its file | The number and the amount; “Name removed at the buyer's request” for the name | As expected. | ✅ pass |
| 107.6 | Download the buyers, the sales and the payments | Neither buyer in the first; the sale and the payments as “Removed buyer” | As expected. | ✅ pass |
| 107.7 | Read the activity log | Who removed the details and when, never whose; and payments with their amounts | As expected. | ✅ pass |
| 107.8 | The bank takes back ₦1,000,000.10 of the first payment | The sale owes it again, under “Removed buyer”; nobody to message or call, and the way to the locked record | As expected. | ✅ pass |
| 107.9 | Open the locked record: first without a reason, then with one | Refused without; then the name, the number, the sender and the photo | As expected. | ✅ pass |
| 107.10 | The enquirer's row | No locked record: nothing of theirs is left to open | As expected. | ✅ pass |
| 107.11 | Add a new buyer with the enquirer's old number | Allowed: the number is free, and nothing joins the two | As expected. | ✅ pass |

[Screenshot 107.4](screenshots/phase-8/desktop-production/107-sale-of-a-removed-buyer.webp) · [Screenshot 107.7](screenshots/phase-8/desktop-production/107-activity-log.webp)

#### 108. The rep whose buyer it was, and the Owner of Second Homes Ltd, try the removal, the list and the locked record (sales rep; another company)

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 108.1 | The rep adds a buyer of their own and opens the page | No way to remove the details | As expected. | ✅ pass |
| 108.2 | The rep types the addresses, and asks the API | “You do not have access to this.”, and 403 for each | As expected. | ✅ pass |
| 108.3 | The rep looks for the buyer who was theirs | Gone from their list, their search and Today | As expected. | ✅ pass |
| 108.4 | The Owner of Second Homes Ltd asks for our buyer's removal and our locked record | Not found, and their own list doesn't show ours | As expected. | ✅ pass |
| 108.5 | The rep's buyer is still there | Nothing was removed | As expected. | ✅ pass |

#### 109. The Owner finds a receipt by its number, marks a group day, puts a logo on receipts, and opens a slip's photo; then reads a chat's messages (Owner/Admin, sales rep)

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 109.1 | Make a receipt for the buyer who still owes, and search for its number | One receipt, and it opens | Found 237-739-123. | ✅ pass |
| 109.2 | Type it without the dashes, and a rep and another company type it | Found by the Owner; nothing for a rep whose buyer it isn't | As expected. | ✅ pass |
| 109.3 | A group day today at the QA estate with three buyers | Each buyer's row has its two answers side by side, none hidden | As expected. | ✅ pass |
| 109.4 | Mark one Came and one Didn't come | Saved, and still there after opening the page again | As expected. | ✅ pass |
| 109.5 | Put a logo on receipts, and record a payment with a photo | The logo shows in Settings and is in the receipt's file; the photo opens on the payment, the very same bytes | As expected. | ✅ pass |
| 109.6 | Ask who may read the photo without signing in, and where the files are | Nobody; in production mode none is on the server's own disk | No file on the server's disk: all are in the store. | ✅ pass |
| 109.7 | Import a chat for the rep's buyer, and open its messages and its review | Each comes with its page: the browser asks the API for neither | As expected. | ✅ pass |

[Screenshot 109.4](screenshots/phase-8/desktop-production/109-group-day.webp)

#### 110. Labels, names and focus on the removal page, Removed buyers and the locked record (Owner/Admin)

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 110.1 | Tab through the removal page | Every field has a label, every button a name, and focus shows | As expected. | ✅ pass |
| 110.2 | Tab through Removed buyers, then through the locked record's question | The same | As expected. | ✅ pass |
| 110.3 | Remove the details with the keyboard alone | Done, and back on Buyers | As expected. | ✅ pass |

<!-- results-production:end -->

## Bugs found

They are in PROGRESS.md, "Part 8.1, Stage 2", each with the test that failed first.


<!-- results:start -->
_Generated by `npm run walkthrough`._

### Desktop (1280×800)

_Results written on 2027-01-02 07:17 UTC._

37 steps: 37 passed, 0 failed, 0 with no screen.

#### 106. The Owner removes the details of a buyer who only enquired and of one who paid in full, and tries one who still owes; every figure and balance is the same to the kobo (Owner/Admin)

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 106.1 | Sign in; a QA estate with plots at ₦9,876,543.21, and a new rep | Ready | As expected. | ✅ pass |
| 106.2 | Add a buyer who only enquires, with a note and a follow-up that is late | On their timeline | As expected. | ✅ pass |
| 106.3 | Add a buyer who buys a plot and pays all of it in two payments, the first with a photo of the slip | Balance ₦0, and a receipt made for them | Receipt 777-284-506. | ✅ pass |
| 106.4 | Add a buyer who buys and pays only the first part | They still owe | As expected. | ✅ pass |
| 106.5 | Note every figure on Performance, and every amount on the sale, its payments and the dashboard | Read, to the kobo | 13 figures and 70 amounts. | ✅ pass |
| 106.6 | Try to remove the buyer who still owes | Refused, with the amount, the way to settle it, and what to do if they only want no more calls | As expected. | ✅ pass |
| 106.7 | Open the enquirer's removal: read what goes, type the wrong name, then the right one | Nothing is kept of somebody who never paid; the wrong name is refused | As expected. | ✅ pass |
| 106.8 | Open the payer's removal and confirm | The screen says what is kept locked and until when, and never that the law says so | As expected. | ✅ pass |
| 106.9 | Read every figure and every amount again | All the same to the kobo; only follow-ups that are late now may be fewer | The same: 12 figures, 70 amounts. Late follow-ups 17, then 17. | ✅ pass |
| 106.10 | Wait for the worker to finish both | Settings, Removed buyers says Finished for each | As expected. | ✅ pass |
| 106.11 | Read the figures and amounts once more, with the worker done | Still the same | As expected. | ✅ pass |

[Screenshot 106.6](screenshots/phase-8/desktop/106-still-owes.webp) · [Screenshot 106.7](screenshots/phase-8/desktop/106-what-goes-and-what-stays.webp)

#### 107. The Owner looks for both buyers on every screen, in the search, the downloads, the receipt and the activity log; opens the locked record; and corrects a payment that a bank took back (Owner/Admin)

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 107.1 | Type each one's address, in their pages' every form | “Buyer not found.” for each; their statement with no name on it | As expected. | ✅ pass |
| 107.2 | Look for them on every list: Home, Buyers, Today, Payments, Collections, Inspections, Campaigns, Imports, Performance | Neither name nor number on any | 11 screens. | ✅ pass |
| 107.3 | Search for each name and number | Nothing found | As expected. | ✅ pass |
| 107.4 | Open the payer's sale and both payments | The money is there as “Removed buyer”, with no way to their page and nobody to call | As expected. | ✅ pass |
| 107.5 | Open the receipt made for them, and its file | The number and the amount; “Name removed at the buyer's request” for the name | As expected. | ✅ pass |
| 107.6 | Download the buyers, the sales and the payments | Neither buyer in the first; the sale and the payments as “Removed buyer” | As expected. | ✅ pass |
| 107.7 | Read the activity log | Who removed the details and when, never whose; and payments with their amounts | As expected. | ✅ pass |
| 107.8 | The bank takes back ₦1,000,000.10 of the first payment | The sale owes it again, under “Removed buyer”; nobody to message or call, and the way to the locked record | As expected. | ✅ pass |
| 107.9 | Open the locked record: first without a reason, then with one | Refused without; then the name, the number, the sender and the photo | As expected. | ✅ pass |
| 107.10 | The enquirer's row | No locked record: nothing of theirs is left to open | As expected. | ✅ pass |
| 107.11 | Add a new buyer with the enquirer's old number | Allowed: the number is free, and nothing joins the two | As expected. | ✅ pass |

[Screenshot 107.4](screenshots/phase-8/desktop/107-sale-of-a-removed-buyer.webp) · [Screenshot 107.7](screenshots/phase-8/desktop/107-activity-log.webp)

#### 108. The rep whose buyer it was, and the Owner of Second Homes Ltd, try the removal, the list and the locked record (sales rep; another company)

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 108.1 | The rep adds a buyer of their own and opens the page | No way to remove the details | As expected. | ✅ pass |
| 108.2 | The rep types the addresses, and asks the API | “You do not have access to this.”, and 403 for each | As expected. | ✅ pass |
| 108.3 | The rep looks for the buyer who was theirs | Gone from their list, their search and Today | As expected. | ✅ pass |
| 108.4 | The Owner of Second Homes Ltd asks for our buyer's removal and our locked record | Not found, and their own list doesn't show ours | As expected. | ✅ pass |
| 108.5 | The rep's buyer is still there | Nothing was removed | As expected. | ✅ pass |

#### 109. The Owner finds a receipt by its number, marks a group day, puts a logo on receipts, and opens a slip's photo; then reads a chat's messages (Owner/Admin, sales rep)

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 109.1 | Make a receipt for the buyer who still owes, and search for its number | One receipt, and it opens | Found 282-996-214. | ✅ pass |
| 109.2 | Type it without the dashes, and a rep and another company type it | Found by the Owner; nothing for a rep whose buyer it isn't | As expected. | ✅ pass |
| 109.3 | A group day today at the QA estate with three buyers | Each buyer's row has its two answers side by side, none hidden | As expected. | ✅ pass |
| 109.4 | Mark one Came and one Didn't come | Saved, and still there after opening the page again | As expected. | ✅ pass |
| 109.5 | Put a logo on receipts, and record a payment with a photo | The logo shows in Settings and is in the receipt's file; the photo opens on the payment, the very same bytes | As expected. | ✅ pass |
| 109.6 | Ask who may read the photo without signing in, and where the files are | Nobody; in production mode none is on the server's own disk | Development mode keeps files in a folder, as before. | ✅ pass |
| 109.7 | Import a chat for the rep's buyer, and open its messages and its review | Each comes with its page: the browser asks the API for neither | As expected. | ✅ pass |

[Screenshot 109.4](screenshots/phase-8/desktop/109-group-day.webp)

#### 110. Labels, names and focus on the removal page, Removed buyers and the locked record (Owner/Admin)

| Step | What | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| 110.1 | Tab through the removal page | Every field has a label, every button a name, and focus shows | As expected. | ✅ pass |
| 110.2 | Tab through Removed buyers, then through the locked record's question | The same | As expected. | ✅ pass |
| 110.3 | Remove the details with the keyboard alone | Done, and back on Buyers | As expected. | ✅ pass |

<!-- results:end -->
