**File:** `estapath-backend/docs/architecture/17-receipts-and-inspection-days-design.md`

# 17. Buyer receipts, statements and group inspection days (Phase 7b)

Written 28 December 2026, before the build. **Approved by the owner the same day, with fifteen corrections,** written in below and marked (correction 1) to (correction 15). C7 has the answers to the two questions.

Spec: §7 Stage 1 items 16 and 17, §13 row 7b. Ledger: `04`. Buyers' own receipts: `11`. Messages: `15`. Figures: `16`. Decisions: Q22, Q23, Q24, Q28, Q35, Q48.

**Done when (§13 row 7b):** receipts and statements match a hand-calculated dataset exactly; a receipt can never exist for money that isn't confirmed; a person can run a group inspection day from a phone.

**Not in Phase 7b:** a public web link, a buyer portal, email to buyers, tax invoices, bulk or automatic messages, working with no signal from a cold start (§B4).

## 1. What it does, in one paragraph

When a payment is confirmed, anyone who may open it can make a **payment receipt**: a small PDF the buyer can open, print or keep. For any buyer they can also make a **statement** as at a chosen day: what was bought, what was paid, what is left. The person shares it from their own phone. Separately, a company can plan a **group inspection day**: one estate, one time, many buyers, marked at the gate with one tap each. Nothing here changes a payment, a sale or a balance. The AI has no part in it.

# Part A. Receipts and statements

## A1. When a receipt exists (a)

A receipt is made **when a person asks for it**, not when the payment is confirmed. So confirming a payment is unchanged, and older and imported payments can have one too. The server refuses (409) unless the payment is **confirmed, has a buyer, and still has money in it after reversals**.

| Case | What happens |
| --- | --- |
| Waiting, rejected, or no buyer | No receipt. The API refuses; the screen says why |
| Buyer with no sale yet | A receipt that says "Held for you. Not yet put towards a plot" |
| One payment over several instalments | One receipt for the whole amount. It doesn't list the instalments; the statement does |
| Money beyond the balance | One receipt for the whole amount, with "Paid ahead, held for you: ₦…" |
| Confirmation corrected to rejected | The receipt is no longer true (A2). No new one can be made |
| Moved to another buyer | The first buyer's receipt is no longer true. The new buyer gets their own, which never mentions the other buyer or their receipt |
| Imported payment | The same as any other. "Confirmed by" is whoever confirmed the import |
| Partly reversed | The old one is no longer true. The new one shows the corrected amount |
| Fully reversed | No longer true. No new one; the person gets a message to send instead |
| Refunded, partly or fully | The old one is no longer true. The new one shows the amount received **and** the amount paid back, with its date |
| Sale cancelled | The money was still received, so the receipt stands. One made afterwards says "Sale cancelled on …" and has no "left to pay" |
| Money moved between instalments (Q28) | Nothing changes: a receipt never says which instalment |
| Payment for a buyer with no sale, later used for one | The first receipt was true and stays so: it said the money was held, and it was (A2). A new one that names the plot can be made |
| Buyer's personal data removed | A2 |

**Two receipts, two names, everywhere.**

| | On screen | In code |
| --- | --- | --- |
| What a buyer sends us | **Receipt from the buyer** | `src/receipt`, as now |
| What we give a buyer | **Receipt for the buyer** | `src/issuedReceipt`, `IssuedReceipt` |

The payment page's "Receipt" heading becomes "Receipt from the buyer". The document itself is titled "Payment receipt".

## A2. What is written stays written (b)

**Copied into the record when made,** and never read live again: the amount, dates, method and reference; estate and plot names; what was left to pay, held or paid back; the company's name, phone, address, registration number and logo; the buyer's name; who confirmed it. **Read live:** only whether it is still true.

**The record can't be changed.** `issuedreceipts` is append-only: the database user can find and insert, nothing else. Names are kept apart in `issuedreceiptparties`, as `PaymentParty` does (Q48), because a deletion request must be able to overwrite them.

**Is it still true?** Worked out each time from the payment, never stored. A receipt is no longer true when, and only when, one of these holds:
1. the payment isn't confirmed any more;
2. the payment's own **match** (`PaymentState.currentBuyerId`, `currentSaleId`) names **another buyer**; or the match named **a sale** when the receipt was made, and now names another sale or none;
3. its reversed or refunded total isn't the one on the receipt.

This needs no change to any ledger operation, and it can't fall out of step with the ledger.

**The match, not where the money sits (correction 3).** Which instalment, credit or plot the money lies on is never compared. A receipt made when the match named **no sale** ("Held for you") stays true when the same buyer's money is later put towards a plot. So P7's receipt R7b is still true on 10 June, after its 400,000 went to S3. The receipt keeps the match it was made under (`matchedSaleId`, or none).

*Found while building (28 December 2026):* putting held money towards a plot does change the payment's match: the ledger writes a new "matched" event that names the sale (`applyUnappliedToSale`). "The match is unchanged" would have been false, and comparing the match alone would have called R7b untrue. That is why rule 2 is written as it is: from no sale to a sale is not a change; from a sale to anything else is.

| | "No longer valid" mark alone | A new receipt that replaces it |
| --- | --- | --- |
| The buyer's own copy | Still says the old figure | They get a paper that is right |
| Money still there (part reversal, refund) | They have no proof of it | They do |
| Nothing left (full reversal, rejected) | Right | Nothing to give |

**Recommended: a new receipt that replaces the old one,** and the mark follows from it. The new one prints "This replaces receipt 482-930-716" (never across two buyers). Where nothing is left, only the mark applies, with a message ready: "Payment receipt 482-930-716 is no longer valid. Please contact us."

**Telling the person who shared it.** A receipt counts as shared when someone answered "Yes" (A6).
- Straight after the reversal, refund, move or correction, the Owner sees: "Amaka holds receipt 482-930-716, which is no longer true", with **Make the new receipt**.
- It shows on the payment and on the buyer until it is dealt with, below.
- For 60 days it is also on **Today**, for the buyer's rep now (the Owner if there is none). Today finds these from the money corrections of the last 60 days, which are few, so it stays quick.

**When the warning ends (correction 4).** Each way is recorded on the buyer's timeline, with who and when. The first of:
- a new receipt that replaces it is shared and answered "Yes, I sent it";
- the "no longer valid" message is answered "Yes, I sent it";
- a person taps **"I've told them"**.

After a full reversal, a rejection or a move to another buyer there is never a new receipt, so the last two are the only ways. If the message is later corrected as "I didn't send this", the warning is back.

**A misspelt name:** an Owner/Admin can make a corrected receipt, reason "name corrected".

**A deletion request (§11, Q35, Q48).** The buyer's name in `issuedreceiptparties` is overwritten. The number, amounts and dates stay, as the money record must. Made again, the file says "Name removed at the buyer's request". *Seen while designing: anonymising a buyer isn't built yet anywhere; the fields exist. This phase makes receipts ready for it, and doesn't build it.*

## A3. The number (c)

**Nine digits in threes: `482-930-716`.** Eight are random; the ninth is a check digit (Luhn), so one misheard digit is caught when it is typed into search.

- **Unique in the company:** a unique index on company and number. On the rare clash, the server draws again.
- **Two at the same moment:** a second unique index on payment and version. Two people asking at once get the same receipt.
- **Asking twice** gives the same receipt and number. A new number comes only with a replacement.
- **Gaps:** there is no sequence, so none can be missing or found missing. That suits a payment receipt. To check completeness, look at the payments: each receipt belongs to one.
- **It tells a buyer nothing** about how many sales the company has made.
- **Nothing may stand beside it (correction 1).** The filter reads digits split by a space or a dash as one number: "Receipt 482-930-716 15 June" is eleven digits to it, and the number goes. The filter isn't weakened. In every message a **full stop or a new line** follows the number, never a space and another digit. A test runs every message, in both languages, with real dates and amounts, through the filter and looks for the number. The timeline shows the number **from the linked receipt**, not from the words, so a person's own edit can't lose it.
- **Nine digits on purpose:** Estapath removes 10- and 11-digit numbers from saved messages as possible account, BVN or NIN numbers (`11` §6). A 10-digit receipt number would be removed too.

## A4. What it says (d)

| Line | Shown | Note |
| --- | --- | --- |
| Company name, phone | Always (phone if set) | |
| Logo, address, registration number | If the Owner has added them | Below |
| "Payment receipt", number, date made | Always | |
| Received from | Always | The name only: no phone, no address |
| Amount, in figures and in words | Always | |
| Paid on, how, payment reference | Always; the reference if there is one | **If the filter would change the reference, the whole line is left out** (correction 2), here and on the statement: an account or card number typed there never shows, and a buyer never reads "[number removed]" |
| For | Estate and plot, or "Held for you…" | |
| Paid ahead, paid back | If any | |
| Left to pay on *the day it was made* | If there is an active sale | Dated, so it can't be read as today's figure later |
| Confirmed by | Always | Takes the place of the signature on a paper receipt |
| "This is a receipt for a payment. It is not a tax invoice or a proof of ownership." | Always | |

**Left out:** the bank and sender's name (not needed, and the sender may be someone else), the rep's name, which instalments, the internal reason for a correction, and any account, card, BVN or NIN number.

**The words are never "tax invoice", "proof of ownership" or "title document"** as a name for it; the last line only says what it isn't.

**The same file, byte for byte, years later (correction 7).**
- PDFKit is pinned to one exact version, with no `^`.
- Each layout is its own file (`layouts/v1.ts`), and each receipt holds its layout's number. A new design is a new file; an old one is never edited or removed.
- `tests/issuedReceipts/approved/` keeps one approved file for each layout, and a test compares the bytes. An upgrade that would change old receipts fails there.
- A company's old logo is kept while any receipt uses it. Each receipt holds the id of the logo it was made with, a new logo is a new file, and no clean-up may remove a `company_logo`. Test: change the logo, then make an old receipt again.

**New company details**, all optional, in Settings → Company, typed by an Owner/Admin: logo (JPEG, PNG or WebP, up to 5 MB, made smaller by the server and stored privately), address, registration number (for example an RC number). Without them, the company's name is set large at the top. Nothing looks missing.

**The amount in words** is written by code from the market file (`naira`, `kobo`), up to the largest amount the ledger allows. **"₦"** and names such as Ṣadé and Ǹkẹ́m: the file carries its own font (Inter, Open Font Licence), so every phone draws the same letters.

## A5. The statement (e)

For one buyer, on a chosen day (today or earlier). It says when it was made.

**Where the figures come from.** `ledgerHistory.buyerStatement` already exists (`04` example 9) and uses `salePosition`, which the sale page uses. The statement prints its **as corrected** answer. There is no other calculation. One change is needed: it reads each payment on its own, about 200 reads for 100 payments, so it will read them together. Its answers must not change, and its existing tests stay as they are.

| Section | What it shows |
| --- | --- |
| At the top | Paid in all, paid back, left to pay, overdue, next payment due |
| Each sale | Plot, price, paid, left; then each instalment: due date, amount, paid, still owed, in words ("Paid", "Part paid", "Overdue", "Not due yet") |
| Payments | Date, how, reference, amount, receipt number if one is in force |
| Corrections | In a buyer's words, below |
| Held for you | Credit, and money not yet put towards a plot |
| Payments we are still checking | Apart, at the end, never added in |

- **"Next payment due"** is the first unpaid instalment due on that day or later. The ledger's own `nextDueDate` is the first unpaid one, which may be overdue, so it isn't used under this name.
- **Reversal:** "Payment of ₦5,500,000 on 10 July was corrected to ₦4,500,000 on 5 August. Please ask us if you have a question." Fully reversed: "Payment of ₦200,000 on 8 August was taken off your account on 14 August. Please ask us if you have a question." **Refund:** "We paid back ₦600,000 on 12 August." The internal reason is never printed: it may say "fake receipt".
- **Never more than the record proves (correction 5).** A payment is also reversed because it was typed twice, or for the wrong buyer, so "did not reach us" may be untrue. Every sentence was checked the same way: "We have your payment of…" became "A payment of… is recorded", because a payment being checked may not have arrived.
- **A receipt they hold that is no longer valid is named (correction 6).** When a receipt was shared with this buyer, isn't true any more, has no newer one in its place and isn't explained by a line above it: "Payment receipt 482-930-716 is no longer valid." It never says where the money went, and names nobody. It stands at the date of its payment, on a statement of that day or later. Alone, it doesn't make a statement.
- **Payments still being checked: yes, a buyer should see them,** in their own section: "A payment of ₦750,000 dated 19 August is recorded and is being checked. It is not counted above." It answers the commonest question, "I've paid". Rejected ones aren't shown.
- **Two sales:** one section each, and one total. **A cancelled sale:** what was paid, paid back and is still held; no "left to pay". **Money and no sale:** only "Held for you". **All paid:** "Paid in full". **Nothing at all:** no statement is offered.
- **Long ones** (60 instalments, 100 payments): one column, 10-point text, headings repeated on each page, "Page 2 of 5". On screen, paid instalments are folded behind "Show 48 paid instalments"; the file lists them all.

## A6. How it reaches the buyer (f)

Read on 28 December 2026: MDN's `Navigator.share` (changed 16 July 2026) and `canShare`, and WhatsApp's "How to use click to chat". WhatsApp's page offers a number and a pre-filled text, and says nothing of files.

| Way | Good | Bad |
| --- | --- | --- |
| **Share sheet with the file** | The buyer gets a real file, in the chat they already use | The person picks the chat, so it can go to the wrong one; we never learn who; not in every browser |
| Download | Works everywhere | More steps |
| Text only (`wa.me`) | Right number already chosen; no file to open | No paper to keep or print |
| Private web link | Small; can be withdrawn | Can be forwarded, and shows a buyer's money |

**I agree with the owner's view:** the main button is **Share the receipt** (share sheet), **Download** where `canShare({ files })` says no, and **Send as text** second. No web link.

**Two facts from MDN shape the screen.**
- Sharing must start from a tap. On slow 3G, fetching the file *after* the tap could outlast it. So the page fetches the file first, and the button works once the file is on the phone.
- The page is not told which app or person was chosen. A cancelled share is an error of its own (`AbortError`), so then nothing is asked.

*MDN's table of browser versions didn't load, so which phones support files is not proved here. `canShare` decides on each phone, and the owner's phone check covers it.*

**Against the wrong person:** above the button, "For **Amaka Obi**, +234 803 555 0142. Choose this chat." The buyer's name is the first line of the file. Under the question afterwards: "Wrong chat? Delete it there for everyone, then choose Not sent."

**"Did you send it?"** is Phase 6's question, kept on the phone and the server in the same way. "Yes" puts it on the buyer's timeline as a message of a new kind (`payment_receipt` or `buyer_statement`). Nothing is recorded as sent without it. Two rules differ from other messages:
- the follow-up is not asked about or changed;
- it never rests a debt's row on Today or counts as a reminder. A receipt isn't a request for money.

It does count as contact with the buyer, as any message we sent does (`16` §5).

**PDF, not a picture.** Measured with a throwaway script, not in either repo:

| | Size | Made in (this Mac, busy) |
| --- | --- | --- |
| A receipt, ₦12,345,678,900, name with ṣ, ǹ, ẹ́ | 15 KB | 61 ms |
| A statement, 60 instalments and 100 payments, 5 pages | 33 KB | 113 ms |

A picture is larger, blurs on A4, and a screen reader can't read it. A PDF needs a viewer on the phone; "Send as text" is for buyers without one. One format, so there is one thing to keep right.

**Where it is made: on the server, with PDFKit.** Version 0.21.0, MIT licence, last release 19–20 November 2026, 4.7 MB installed, no browser. It embeds only the letters used and can tag the text for screen readers. Looked at too: `pdf-lib` (last release November 2021), `jsPDF` (runs on the phone: more JavaScript, and a file the server can't vouch for), a headless browser (heavy, not needed). Without a library we would write font embedding ourselves.

**Not kept: made again each time** from the record, which can't change. The file's dates come from the record, the font is in the repo and each record holds its layout's version, so the same receipt gives the same file, byte for byte (seen in the trial). No store of private files to guard. A statement is made from the ledger; its activity entry holds the day and the totals, and if the ledger has changed since, the app says so and makes a new one.

| Buyer's setting | Receipt or statement |
| --- | --- |
| Asked not to be contacted | Can always be made and downloaded. Sharing and text only after ticking **"The buyer asked me for this"**, each time, recorded with who and when (the owner's answer 2). Receipts, statements and the "no longer valid" message only: every other message to them stays refused |
| Outside normal hours | The same note as Phase 6; not refused |
| Payment reminders off or paused | No effect: it doesn't ask for money |
| Landline or no phone | Share or download; no text |

## A7. Who may do it, and the log (g, h)

| Person | May |
| --- | --- |
| Owner/Admin | Every buyer |
| Sales rep | Buyers who are theirs **today**. Once a buyer moves, the old rep gets "not found", files included |
| Rep who may not verify payments | Yes, for their own buyers. I agree: the payment is already confirmed |
| Support | May not make one |
| Another company | Sees nothing |

A receipt is opened by **its own buyer**, not by its payment. When a payment moves to another rep's buyer, the new rep must not see the first buyer's receipt.

**Activity log:** `issued_receipt.made`, `issued_receipt.shared`, `statement.made`, `statement.shared`, with ids, number, amount and day; never the buyer's name.

**No AI.** No model writes, words or checks any of it. The messages are plain templates, with no "Improving the wording…". Phase 6's rule refusing money words in AI drafts is unchanged.

# Part B. Group inspection days

## B1. What it is (i)

A day has one estate, a date and start time (the estate's time), a meeting point, a person in charge, and optionally seats and a note.

| | Each buyer is an ordinary inspection, linked to the day | A separate list of names |
| --- | --- | --- |
| Buyer's page, Today, messages, Phase 7 | Work as they are | Each needs a second rule |
| One buyer, one visit | Counted once | Could be counted twice |
| Changing the day | Must change each one, together | One change |

**Recommended: the owner's view, a linked inspection.** Its cost, changing many at once, is one transaction (B5).

| Case | Rule |
| --- | --- |
| Same buyer twice | Refused by a unique index; "already on the list" |
| Already has a visit there that week | Shown, with a choice: **Move that visit to this day** (the default, so it stays one visit) or keep both |
| Two estates in one day | Two days, one per estate. A buyer can be on both |
| Start time in the past | Up to 7 days back, as for one inspection now, to write down a day that has happened |
| Buyer in another time zone | The day is in the estate's time. Messages show both times, as Phase 6 does |

## B2. Who is coming (j)

**"Asked", "coming" and "came" are three facts, and Estapath keeps them apart.**

| On screen | What it rests on | An inspection? |
| --- | --- | --- |
| **Asked** | A person answered "Yes, I sent it" to an invitation | **No** |
| **Coming** | A person put them on the list, because they said yes | Yes, `scheduled` |
| **Came** | Marked | `completed` |
| **Didn't come** | Marked | `no_show` |
| **Cancelled** | Taken off, or the day was cancelled | `cancelled` |
| **Not marked** | The time has passed and nobody marked them | Still `scheduled` |

**Why asking doesn't book:** booking moves the buyer's stage, takes a seat and counts in "Inspections booked". Asking 100 people would make all three false. "Asked" is read from the messages, so it is never a guess. One tap on **Said yes** moves the person to Coming.

**Adding many.** Search, tick, **Add 12 buyers**: up to 50 at a time, up to **200 on a day**. One request, one `Idempotency-Key`, one transaction. Before writing, each buyer is checked, and the answer lists every one: added; already on the list; has another visit; not yours any more; no seat. Those who can be added are added together; if the write fails, none is, and the screen says so. After a lost connection, sending again gives the first answer.

**How many come with them:** a number, 0 to 10, on the buyer's line. No names.

**Seats** count buyers and those with them. **When full, adding is refused,** for everyone; an Owner/Admin can raise the number. A warning would be passed over, and a bus has a fixed number of seats. The last seat is safe: the count is on the day's own record and changes only if there is room, so of two reps at the same moment one gets it and the other is told "Full: 40 of 40".

**Arriving without a booking** is never refused for seats: they are standing there. The page then says "41 came for 40 seats". (Correction 11.)
1. Tap **Someone else came** and type the phone number.
2. Known buyer of their own (any buyer, for an Owner/Admin): one tap adds them as Came.
3. Another rep's buyer, asked by a rep **without** the gate list: the answer of Q34, as when adding a buyer: the number is taken, and who has the buyer. Never the buyer's name. **With** the gate list: they can mark that buyer as Came.
4. New: name, and **"How did they hear about us?"**, with Walk-in already chosen and one tap to change it. Fixing it to Walk-in would hide the advert that brought them, and Phase 7's figures by source would be wrong.
5. A new buyer belongs to the rep who adds them. An Owner/Admin chooses a rep, or none.
6. Saved as a buyer, on the list, and Came, in one transaction.

## B3. Who sees what (n)

| | Owner/Admin | Rep | Rep with the gate list |
| --- | --- | --- | --- |
| Own buyers on the day | Everyone | Theirs, in full | Theirs, in full |
| Other reps' buyers | Everyone | Not shown; only the number of seats taken | Name, how many with them, last 3 digits of the phone, and their mark |
| Mark | Everyone | Theirs | Everyone |
| Make, change, cancel or open again a day; turn the gate list on or off (correction 8) | Yes | No | No |
| Close it | Yes | Only the person in charge | Only the person in charge |
| Add and take off buyers | Everyone | Their own | Their own |
| Open another rep's buyer, message them, record their outcome | Yes | No | No |

**The gate list (the owner's answer 1).** An Owner/Admin turns on **"Can mark everyone"** for one person on one day. It is off by default, even for the person in charge. It ends when the day is closed, at the end of the following day, or when the Owner turns it off, whichever is first. Turning it on and off is in the activity log. The last 3 digits tell two people of one name apart, without giving a number away.

Another company sees nothing.

## B4. On the day (k)

One screen: counts at the top, search, and a list. Each line has the name, how many with them, and two buttons, **Came** and **Didn't come**, 48 px high, with the word and an icon, never colour alone.

- **One tap marks.** "Came" makes the inspection completed, with no outcome yet; the buyer's stage moves as it does now.
- **Undo** is on the line until the day is closed. It puts the inspection back to scheduled, and the stage back **only if nothing else has changed it since**. Both are written on the timeline as a correction. This is new: today a finished inspection can't be reopened, and outside a group day it still can't.
- **No network:** the tap is kept on the phone, and the line says **"Waiting to be saved"**, with a count at the top. It is sent again when the signal returns or the page is opened. It says "Saved" only after the server's answer. Signing out with marks waiting asks first. The time kept is when it was tapped.
- **Limit, said plainly:** the page must have been opened while there was signal. If the phone closes it, the marks are safe but the list needs signal to open again. A page that opens with no signal is a larger piece of work, not in this phase.
- **A mark that arrives late (correction 10).** A tap kept on the phone may reach the server after the day was closed, or after that person's gate list ended.
  - Tapped while they were still allowed, and nobody has marked that buyer since: saved with the time of the tap, and the timeline says it arrived late.
  - Otherwise refused. The phone then shows who wasn't saved, and why, until the person has read it. Never dropped in silence. The phone holds no name, so it is read from the list, or "A buyer you can't open now".
  - **The phone's clock isn't trusted.** The phone never sends a time. It sends **how long ago** the tap was, measured on its own clock at both ends, so a clock that is simply wrong changes nothing. The server takes that from the moment the request reached it, before it reads anything, and allows a late mark only when all hold: not in the future; not before marking opened (midnight at the start of the day's date, at the estate), or before that person was given the gate list; at most **48 hours** ago. A person who changes the clock on purpose can gain at most that, only for a buyer nobody has marked, and the timeline shows both times and their name.
  - **What is kept:** ids, the mark and the time; no name, no phone number. Removed at sign-out, after the warning.
- **Two people at once:** each mark says what the person saw. The same mark twice is one mark. Opposite marks: the second person is told "Bayo marked Kola as Came at 10:42. Change it?" Nothing is overwritten in silence.

**Afterwards,** "How did it go?" opens the existing form for each person who came, one by one. It must be able to add an outcome to a completed inspection that has none (once; changing one that is there stays a later item). Until then the buyer is on their rep's Today for 7 days: "Came on 15 August. How did it go?" After 7 days it leaves Today, and stays on the buyer's page and on the day's page, with a count of those still without an outcome (correction 15).

**What undo does (correction 12).**

| Case | Undo |
| --- | --- |
| A booked buyer, marked by mistake | Back to Coming; the stage back only if nothing else has changed it since |
| An arrival added by mistake | They leave the day, because there is no booking to go back to. The visit is removed (`isDeleted`), so it counts in no figure, "Inspections booked" included, and the stage move it caused counts in none either. A new buyer stays a buyer, and the screen says so |
| An outcome has been written | Refused: "How it went has been written down, so this can't be undone." |
| The buyer has bought since | The mark changes; the stage never does |

**Closing the day** (person in charge, or Owner/Admin). If some aren't marked, the app names how many and asks:
- **Mark these 4 as "Didn't come"**, or
- **Leave them for their reps**: they stay on Today, as any unrecorded visit does now.

**Closing never goes round the gate rule (correction 9).** The person in charge without the gate list can close the day and mark only **their own** buyers as "Didn't come". The others are left to their reps, and the screen says how many, without names: "3 buyers of other reps aren't marked. Their reps will be asked." The server decides whose they are; it never trusts the list the screen sends.

Nobody is ever marked by a clock. A day nobody closes stays open and is listed under "Still to close". An Owner/Admin can open a closed day again.

## B5. Changes (l)

| Change | Each buyer's inspection | Stage | Today | Message already sent |
| --- | --- | --- | --- | --- |
| New date or time | All those still coming are moved with it | Unchanged | Follows the new date | **To be told again** |
| New meeting point | Unchanged | Unchanged | Unchanged | **To be told again** |
| Day cancelled | Cancelled, with the reason | Unchanged, as now | Leaves Today | **To be told it is off** |
| One person taken off | Cancelled; seat freed | Unchanged | Leaves Today | Offered a message |
| One person's visit moved on their own page | Leaves the day after a warning; seat freed | Unchanged | Follows | As now |

- A day with anyone already marked can't be moved. The estate can't change: cancel and make a new day.
- **To be told again** is worked out, not guessed (correction 13). When the date, the time or the meeting point changes, or the day is cancelled, everyone who was **Coming** or **Asked** at that moment is on it, whether or not a message about the day was ever logged: a buyer who said yes on the phone has none, and would arrive on the old date. Each leaves it when, after the change, a message about the day is answered "Yes, I sent it", or a person taps **"I've told them"**, recorded with who and when. Each has a message ready.
- **Nobody is left out in silence.** A buyer who asked not to be contacted, or has no number we can message, is on the list too, marked "Asked not to be contacted" or "No number to message", so a person can decide.
- Someone put on the day after the change was told the new details, so isn't on it. Changing the seats, the note or the person in charge puts nobody on it.
- **Each change is one transaction,** all or nothing: the day, every inspection, every timeline and log line. Writes are sent in groups, so 200 people take about the same number of trips as 5. **Largest: 200 people,** proved by a test that moves and cancels a full day, and one that fails halfway and finds nothing changed.
- Two people changing the day at once: the second is told to look again (version check).

## B6. Messages (m)

One by one, from the person's own phone. No bulk, nothing automatic. Every Phase 6 rule holds: opted out, quiet hours, "Did you send it?".

| Message | Kind |
| --- | --- |
| Invitation | New: `day_invitation` |
| Reminder the day before; confirmation on the day | Phase 6's `inspection_reminder`, `inspection_confirm`, plus a line written by code: "Meet at: …" |
| After the visit; after a no-show | Phase 6's, unchanged |
| The day has changed; the day is off | New: `day_changed`, `day_cancelled` |

New marker: `{{meeting_point}}`. The new kinds are plain templates in English and Pidgin, with no AI wording. **No message says who else is coming, or how many.**

## B7. The figures (o)

No definition changes, and doc 16 §13's answers stay exactly. A linked inspection is booked on the day it was put on the list and completed on the day of the visit; moving an earlier visit to the day keeps its first booking date, so it is counted once. **Who handles it** is the buyer's rep, as now, never the person in charge: otherwise one person at the gate would take every rep's figures.

**On the day's page:** booked, came, didn't come, not marked, cancelled, arrived without a booking, people in all, and **"Of the 5 who came, 1 has bought since"**: buyers with a sale dated on or after the day and not cancelled, each once. A rep sees their own buyers' numbers. Reps are never listed side by side.

# Both parts

## C1. Screens (p)

**No new menu items.** "A buyer" has no room left for JavaScript, so every way in from an existing screen is a plain link to a new page.

| From | To |
| --- | --- |
| A confirmed payment, and each payment on a sale | `/payments/[id]/receipt`: the receipt, Share, Send as text, Download, earlier versions |
| A buyer, a sale | `/buyers/[id]/statement`: choose the day, read it, share it |
| Inspections, an estate | "Group days", above the list; `/inspections/days/new`; `/inspections/days/[id]` |
| Settings → Company | Logo, address, registration number, with a preview |

In the Inspections list a group day is **one line**, not 100: that list reads 100 at a time and would show nothing else.

**States, each with a design shot:**

| | Receipt and statement | Group day |
| --- | --- | --- |
| Empty, first day | "This payment is still being checked, so there is no receipt yet" | "Plan a day when many buyers visit together" |
| Loading, error, offline | Share is off until the file is there; Try again | Kept marks, "Waiting to be saved" |
| Large and long | ₦12,345,678,900; a 120-letter name; ṣ and ǹ | 100 people; a full day; one over |

Targets 48 px, "e.g." in every field, words in `src/resources/`, nothing under the floating button, colour never the only sign.

## C2. Data (q)

| Collection | Main fields | Changed? | Indexes |
| --- | --- | --- | --- |
| **`issuedreceipts`** (new) | `paymentId`, `buyerId`, `saleId?`, `matchedSaleId?`, `number`, `version`, `replacesReceiptId?`, `reason`, the copied facts and company details, `layout`, `madeByUserId`, `createdAt` | Never (append-only) | `{organizationId, number}` unique; `{paymentId, version}` unique; `{organizationId, buyerId, createdAt}` |
| **`issuedreceiptparties`** (new) | `receiptId`, `buyerId`, `buyerName`, `confirmedByName`, `anonymisedAt?` | Only to remove names | `{receiptId}` unique; `{organizationId, buyerId}` |
| **`inspectiondays`** (new) | `estateId`, `startsAt`, `timezone`, `meetingPoint`, `inChargeUserId`, `seats?`, `seatsTaken`, `note?`, `status` (open, closed, cancelled), `cancelReason?`, `gates` (who could mark everyone, from when, until when; C9), `detailsVersion` (C9), `openedAt`, `closedAt?`, `changedAt`, `version` | Yes; never removed | `{organizationId, status, startsAt}`; `{organizationId, estateId, startsAt}` |
| `inspections` | + `inspectionDayId`, `isOnDay`, `onDaySince`, `guests`, `arrivedUnbooked`, `mark` (which, when, who, when it arrived if late, the stage before) | As now | + `{organizationId, inspectionDayId, status}` (partial); `{organizationId, inspectionDayId, buyerId}` unique while `isOnDay` |
| `timelineevents` | + `inspectionDayId`, `issuedReceiptId`, `statementOn`; channel `shared` | Never | + `{organizationId, inspectionDayId, occurredAt}` and `{organizationId, issuedReceiptId}` (both partial) |
| `organizations` | + `settings.address`, `registrationNumber`, `logoFileId` | As now | None |
| `storedfiles` | + purpose `company_logo` | As now | None |

**"I've told them"**, about a receipt or a day, is a line on the buyer's timeline (`told_receipt_invalid`, `told_day_changed`) with the id it is about: no new collection. **The corrections change no collection, no index and no database action in this list.**

**Old records** simply lack the new fields: an inspection without `inspectionDayId` is an ordinary visit; a company without the details gets the plain receipt. No migration. Each new collection gets the tenant plugin, `entities.ts`, the walkthrough reset, two-company tests and its `APP_ROLE` row.

**The Atlas role change** (test project, role `estapathApp`), in Stage 2 when I ask for it: after the code is pushed, before the Atlas check. Add on database `estapath-test`:

| Collection | find | insert | update | remove |
| --- | --- | --- | --- | --- |
| `issuedreceipts` | yes | yes | **no** | **no** |
| `issuedreceiptparties` | yes | yes | yes | **no** |
| `inspectiondays` | yes | yes | yes | **no** |

Totals go from 42 / 42 / 29 / 8 to **45 / 45 / 31 / 8**. As Atlas CLI privileges:

```
FIND@estapath-test.issuedreceipts,INSERT@estapath-test.issuedreceipts,FIND@estapath-test.issuedreceiptparties,INSERT@estapath-test.issuedreceiptparties,UPDATE@estapath-test.issuedreceiptparties,FIND@estapath-test.inspectiondays,INSERT@estapath-test.inspectiondays,UPDATE@estapath-test.inspectiondays
```

**The index command,** straight after it, from `estapath-backend`: `npm run db:sync-indexes`. It builds 11 indexes and should drop none. Both are the owner's to run. The build checks this list against `npm run db:print-roles`; if the code ends up different, I will send the corrected one.

## C3. Speed (r)

- New pages are server-first: content within 2.5 s on a phone's first visit on slow 3G. No existing "usable" limit changes, and **no existing screen's JavaScript grows** (checked by size).
- **File ready to share** on slow 3G: 3 s for a receipt, 4 s for the largest statement, from opening the page's Share part. The server's own part: under 300 ms.
- **API p95,** local database: largest statement (60 instalments, 100 payments) 300 ms; a day of 200 people 300 ms; adding 50 people 800 ms; moving 200 people 1,500 ms.
- **No collection scan,** checked by `explain`. Most database trips allowed, lowered to the measured count once built:

| Endpoint | At most |
| --- | --- |
| `POST /payments/:id/issued-receipts` | 14 |
| `GET /issued-receipts/:id`, and its `/file` | 6 |
| `GET /buyers/:id/statement` | 12, however many payments |
| `POST /buyers/:id/statements`; its file | 14; 13 |
| `GET /inspection-days`; `GET /inspection-days/:id` | 5; 9 |
| `POST /inspection-days`; `PATCH` one | 9; 14 |
| `POST /inspection-days/:id/buyers` (1 to 50) | 16 |
| `POST /inspection-days/:id/marks` | 13 |
| `POST /inspection-days/:id/arrivals` | 18 |
| `POST /inspection-days/:id/close`, `/cancel` | 14 |

`GET /daily-list` needs up to 2 more trips, for receipts no longer true (A2). Accepted by the owner, at most two (rep 10 to 12, Owner 12 to 14), with the reason beside the budget. The first asks only for the money corrections of the last 60 days, through the index on `paymentevents` that exists (`organizationId, type, createdAt`), beside the other reads. The second runs only when the first finds something.

## C4. The hand-calculated dataset (s)

Written before any code. Stage 2 copies it into `tests/issuedReceipts/dataset.ts` and `tests/inspectionDays/dataset.ts` with the working in comments, and commits it first. If the code disagrees, the sum is worked again by hand and the report says which was wrong.

### C4.1 The company, buyers and sales

Palm Homes Ltd, Africa/Lagos, naira. **Now is Thursday 20 August 2026, 12:00.** Owner: Ngozi. Statement days: **30 June, 31 July** (both past) and **20 August**.

| Sale | Buyer, plot | Date | Price | Instalments |
| --- | --- | --- | --- | --- |
| S1 | Amaka Obi, Plot 4 | 15 Jun | 10,000,000 | 4,000,000 on 15 Jun; 2,000,000 on 15 Jul, 15 Aug, 15 Sep |
| S2 | Amaka Obi, Plot 9 | 20 Jul | 3,000,000 | 1,000,000 on 20 Jul; 2,000,000 on 20 Aug. **Cancelled 10 Aug** |
| S3 | Ṣadé Adéọlá, Plot 2 | 10 Jun | 3,000,000 | 600,000 on 10 Jun; 2,400,000 on 10 Dec |
| S4 | Chike Eze, Plot 7 | 10 May (imported) | 6,000,000 | 2,000,000 on 10 May, **10 Aug**, 10 Sep |

Dami Ojo has no sale.

*Changed while building (28 December 2026):* S4's second instalment was written as 10 July. Estapath's plans are monthly, so 10 July then 10 September can't be made in it. With 10 August every answer below stays as it was, but one that was wrong for another reason (Chike's next payment on 30 June, C4.4): on 31 July and 20 August 4,500,000 covers 10 May, 10 August and 500,000 of 10 September, so 1,500,000 is left on it, and nothing is overdue.

### C4.2 The payments

| | Buyer | Paid (Lagos) | Amount | What happened |
| --- | --- | --- | --- | --- |
| P1 | Amaka, S1 | 15 Jun | 1,500,000 | Confirmed. A **part payment** of the deposit |
| P2 | Amaka, S1 | 10 Jul | 5,500,000 | Confirmed, over **three instalments**: 2,500,000 + 2,000,000 + 1,000,000. **1,000,000 reversed on 5 Aug** (from the latest, 15 Aug) |
| P4 | Amaka, S2 | 20 Jul | 1,000,000 | Confirmed. Sale cancelled 10 Aug. **600,000 refunded 12 Aug** |
| P5 | Amaka, S1 | 19 Aug | 750,000 | **Pending** |
| P6 | Amaka, S1 | 18 Aug | 250,000 | **Rejected** |
| P7 | Ṣadé, **no sale yet** | 1 Jun | 500,000 | Confirmed 2 Jun. **100,000 refunded 5 Jun.** 400,000 put to S3 on 10 Jun |
| P8 | Ṣadé, S3 | 15 Jul | 3,000,000 | Confirmed. 200,000 + 2,400,000, and **400,000 too much** |
| P9 | Chike, S4 | 10 May | 2,000,000 | **Imported** and confirmed |
| P10 | Dami, then Chike | **30 Jun 23:50** | 2,000,000 | Confirmed for Dami by mistake on 1 Jul. **Moved to Chike, S4, on 3 Jul** |
| P11 | Chike, S4 | **1 Jul 00:10** | 500,000 | Confirmed 2 Jul |
| P12 | Dami | 5 Aug | 300,000 | Confirmed. No sale |
| P13 | Dami | 8 Aug | 200,000 | Confirmed 9 Aug. **Fully reversed 14 Aug** |
| P14 | Dami | 10 Aug | 100,000 | Confirmed 11 Aug, **corrected to rejected 13 Aug** |

(There is no P3.) A second company has payments of 77,777,777 on the same days. None may appear.

### C4.3 Expected receipts

| Receipt | Made | Amount, paid on | Also says | Left to pay | Today, is it true? |
| --- | --- | --- | --- | --- | --- |
| R1, P1 | 16 Jun | 1,500,000, 15 Jun | Plot 4 | 10 − 1.5 = **8,500,000** | Yes |
| R2, P2 | 11 Jul | 5,500,000, 10 Jul | Plot 4 | 10 − 7 = **3,000,000** | **No:** part reversed |
| R2b, P2 | 6 Aug | **4,500,000**, 10 Jul | Replaces R2 | 10 − 6 = **4,000,000** | Yes |
| R4, P4 | 21 Jul | 1,000,000, 20 Jul | Plot 9 | 3 − 1 = **2,000,000** | **No:** refunded |
| R4b, P4 | 13 Aug | 1,000,000, 20 Jul | Replaces R4. Paid back 600,000 on 12 Aug. Sale cancelled 10 Aug | None | Yes |
| R7, P7 | 2 Jun | 500,000, 1 Jun | Held, no plot | None | **No:** refunded |
| R7b, P7 | 6 Jun | 500,000, 1 Jun | Replaces R7. Paid back 100,000 on 5 Jun. Held: 400,000 | None | Yes |
| R7c, P7 | 11 Jun | 500,000, 1 Jun | Replaces R7b. Plot 2. Paid back 100,000 | 3 − 0.4 = **2,600,000** | Yes |
| R8, P8 | 16 Jul | 3,000,000, 15 Jul | Plot 2. Paid ahead: 400,000 | **0, paid in full** | Yes |
| R9, P9 | 1 Aug | 2,000,000, 10 May | Plot 7 | 6 − 4.5 = **1,500,000** | Yes |
| R10, P10 | 1 Jul | 2,000,000, **30 Jun** | For Dami. Held, no plot | None | **No:** moved |
| R10b, P10 | 4 Jul | 2,000,000, **30 Jun** | For Chike, Plot 7. **No mention of R10** | 6 − 4.5 = **1,500,000** | Yes |
| R11, P11 | 4 Jul | 500,000, **1 Jul** | Plot 7 | **1,500,000** | Yes |
| R12, P12 | 6 Aug | 300,000, 5 Aug | Held, no plot | None | Yes |
| R13, P13 | 9 Aug | 200,000, 8 Aug | Held, no plot | None | **No:** reversed. No new one |
| R14, P14 | 11 Aug | 100,000, 10 Aug | Held, no plot | None | **No:** rejected. No new one |
| P5, P6 | — | — | **Refused** | — | — |

R7b was true and has been replaced: it is shown as "replaced", not as wrong.

**In words:** 1,500,000 "One million, five hundred thousand naira"; 4,500,000 "Four million, five hundred thousand naira"; 12,345,678,900 "Twelve billion, three hundred and forty-five million, six hundred and seventy-eight thousand, nine hundred naira"; 500,000.50 "Five hundred thousand naira, fifty kobo".

**Which receipt is true, step by step (correction 3).** On 10 June, after P7's 400,000 went to S3 and before R7c is made: **R7b is still true.** After R7c: R7b is replaced.

### C4.4 Expected statements

**Amaka**

| | 30 June | 31 July | 20 August |
| --- | --- | --- | --- |
| Paid in all | 1,500,000 | 1.5 + 4.5 + 1 = **7,000,000** | **7,000,000** |
| Paid back | 0 | 0 | **600,000** |
| S1 paid / left | 1,500,000 / 8,500,000 | 6,000,000 / 4,000,000 | 6,000,000 / 4,000,000 |
| S1 overdue | 4 − 1.5 = **2,500,000** since 15 Jun | 0 | **2,000,000** since 15 Aug |
| S1 next due | 2,000,000 on 15 Jul | 2,000,000 on 15 Aug | 2,000,000 on **15 Sep** |
| S2 | Not yet | Paid 1,000,000, left 2,000,000, next 2,000,000 on 20 Aug | Cancelled: paid 1,000,000, paid back 600,000, **held 400,000** |
| **Left to pay in all** | **8,500,000** | **6,000,000** | **4,000,000** |
| Being checked, apart | None | None | 750,000 of 19 Aug |

On 31 July, P2 already reads 4,500,000: a correction counts from the day of the payment. P6 is on none.

**The others**

| | 30 June | 31 July | 20 August |
| --- | --- | --- | --- |
| **Ṣadé:** paid / paid back | 500,000 / 100,000 | 3,500,000 / 100,000 | The same |
| S3 paid / left | 400,000 / 2,600,000 | 3,000,000 / **0, paid in full** | The same |
| Overdue; next due | 600,000 − 400,000 = 200,000 since 10 Jun; 2,400,000 on 10 Dec | None | None |
| Paid ahead | 0 | 3,500,000 − 100,000 − 3,000,000 = **400,000** | 400,000 |
| **Chike:** paid | 2 + 2 = **4,000,000** (P10 in, P11 out) | **4,500,000** | 4,500,000 |
| S4 left; overdue | 2,000,000; 0 | 1,500,000; 0 | 1,500,000; 0 |
| Next due | **500,000 on 10 Aug** | 1,500,000 on 10 Sep | 1,500,000 on 10 Sep |
| **Dami:** paid; held | Nothing: no statement | Nothing | 300,000; 300,000 |

**Corrections lines, 20 August** (a line about a payment also ends "Please ask us if you have a question."):

| Buyer | Lines, in order |
| --- | --- |
| Amaka | "Payment of ₦5,500,000 on 10 July was corrected to ₦4,500,000 on 5 August." "We paid back ₦600,000 on 12 August." |
| Ṣadé | "We paid back ₦100,000 on 5 June." |
| Chike | None. P10 came to him by a move, which is never mentioned |
| Dami, R10 and R14 **shared** | "Payment receipt *R10's number* is no longer valid." "Payment of ₦200,000 on 8 August was taken off your account on 14 August." "Payment receipt *R14's number* is no longer valid." |
| Dami, **neither shared** | "Payment of ₦200,000 on 8 August was taken off your account on 14 August." |

R13 isn't named, shared or not: the line about P13 explains it. Dami's figures are the same either way.

*One figure corrected by hand (28 December 2026).* Chike's next payment on 30 June was written as 2,000,000 on 10 September. The ledger said otherwise, so it was worked again, step by step:

| When | What | 10 May | 10 Aug | 10 Sep |
| --- | --- | --- | --- | --- |
| 10 May | P9, 2,000,000 | 2,000,000 | 0 | 0 |
| 2 Jul | P11, 500,000, confirmed first | 2,000,000 | 500,000 | 0 |
| 3 Jul | P10, 2,000,000, moved to Chike | 2,000,000 | 500,000 + 1,500,000 | 500,000 |
| **30 June,** without P11 (paid 1 Jul) | | 2,000,000 | **1,500,000** | 500,000 |

So on 30 June 500,000 was still owed on 10 August and 1,500,000 on 10 September: 2,000,000 left, as written, but the next payment is **500,000 on 10 August**. The hand figure was wrong: it took the money in the order it was paid, not the order it was confirmed. The sale page says the same as the ledger. No other figure is touched by it.

**Cross-check:** for each sale, the receipts in force, less money paid back, equal paid + paid ahead.

| Sale | Receipts in force | Less paid back | The sale says |
| --- | --- | --- | --- |
| S1 | 1,500,000 + 4,500,000 | 0 | **6,000,000** |
| S2 | 1,000,000 | 600,000 | **400,000** |
| S3 | 500,000 + 3,000,000 | 100,000 | 3,000,000 + 400,000 = **3,400,000** |
| S4 | 2,000,000 + 2,000,000 + 500,000 | 0 | **4,500,000** |

### C4.5 The group day

A company of its own. Reps Ada and Bayo. **Day: Saturday 15 August 2026, 10:00, 9 seats.** Period read: 1–20 August.

| Buyer | Rep | Booked | With them | What happened |
| --- | --- | --- | --- | --- |
| Kola | Ada | 10 Aug | 1 | Came. Bought 18 Aug, 5,000,000 |
| Lami | Ada | 10 Aug | 0 | Came |
| Moji | Ada | 11 Aug | 0 | Didn't come |
| Sani | Ada | 12 Aug | 0 | **Nobody marked them** |
| Nura | Bayo | 11 Aug | 2 | Came. Bought 19 Aug, 4,000,000; **cancelled 20 Aug** |
| Rotimi | Bayo | **3 Aug**, for 14 Aug 16:00; refused on 12 Aug (full); moved to the day on **14 Aug, after Ola cancels** | 0 | Came |
| Ola | Bayo | 12 Aug | 0 | Cancelled 14 Aug |
| Peju | Bayo | 15 Aug 10:20, **unbooked, new** | 0 | Came |
| Tobi (not on the day) | Ada | 5 Aug, for 13 Aug | — | An ordinary visit, completed |

| Phase 7, 1–20 Aug | Company | Ada | Bayo |
| --- | --- | --- | --- |
| Inspections booked | **9** (1 cancelled) | 5 Kola, Lami, Moji, Sani, Tobi | 4 Nura, Rotimi, Ola, Peju |
| Completed | **6** | 3 Kola, Lami, Tobi | 3 Nura, Rotimi, Peju |
| No-shows | **1** | 1 Moji | 0 |
| Purchases, value | **2**, 9,000,000 | 1, 5,000,000 | 1, 4,000,000 |
| Sales cancelled | **1**, 4,000,000 | 0 | 1, 4,000,000 |

| The day's own page | Owner | Ada | Bayo |
| --- | --- | --- | --- |
| Booked before the day | **6** | 4 | 2 |
| Arrived without a booking | **1** | 0 | 1 |
| Came | **5** | 2 | 3 |
| Didn't come | **1** | 1 | 0 |
| Not marked | **1** | 1 | 0 |
| Cancelled | **1** | 0 | 1 |
| Of those who came, bought since | **1 of 5** Kola | 1 of 2 | 0 of 3 |

**Seats, step by step (correction 14):**

| When | What | Taken, of 9 |
| --- | --- | --- |
| 10 Aug | Kola and one with them | 2 |
| 10 Aug | Lami | 3 |
| 11 Aug | Moji | 4 |
| 11 Aug | Nura and two with them | 7 |
| 12 Aug | Sani | 8 |
| 12 Aug | Ola | **9, full** |
| 12 Aug | Rotimi | **Refused**; still 9 |
| 14 Aug | Ola cancels | 8 |
| 14 Aug | Rotimi | **9, full** |
| 15 Aug 10:20 | Peju arrives, never refused | 10 for 9 |

Check: 6 + 1 = 5 + 1 + 1. **Seats** before the day: 2 + 1 + 1 + 1 + 3 + 1 = **9 of 9, full**. After Peju: 10 for 9. People who came: 2 + 1 + 3 + 1 + 1 = **8**.

## C5. Tests

| Rule | Test |
| --- | --- |
| Every figure in C4.3 and C4.4 | API tests, exact; **and the text read back out of the made PDF** (`pdfjs-dist`, for tests only) compared with the expected answer |
| Every figure in C4.5 | The day's page and Phase 7's service, company and each rep |
| Doc 16 §13 unchanged | Its existing tests, untouched |
| A statement equals the sale page (A5) | Any data: random companies, `salePosition` against each statement, to the kobo |
| Receipts less money back equal the sale (C4.4) | Any data, the same companies |
| No receipt without confirmed money (A1) | Pending, rejected, unmatched, fully reversed: through the API, and by writing to the model directly |
| A receipt can't be changed or deleted (A2) | Every update and delete path refused; the role has neither |
| Later changes don't alter it (A2) | Rename buyer, company, estate, plot; change price and plan; the file is the same, byte for byte |
| No longer true (A2) | One case per row of A1; the person is told on the payment, the buyer and Today |
| Never names another buyer (A1, A7) | P10: neither receipt mentions the other |
| The number (A3) | 50 at once: one per payment; a forced clash draws again; one wrong digit refused; not removed by the mask |
| Never shows (A4) | A payment whose reference holds account, card, BVN and NIN numbers: none in the file |
| Words, "₦", letters (A4) | A table of amounts; ṣ, ǹ, ẹ́ read back; a design shot of the file |
| Long statement (A5) | 60 and 100: every row in the file; trips to the database unchanged from 1 payment to 100 |
| Never sent without the answer (A6) | Cancelled share, closed page, "Not sent": nothing on the timeline |
| A receipt doesn't rest a debt or move the follow-up (A6) | Today before and after sharing |
| Opted out (A6) | Refused without the tick, in the API too |
| Who may (A7, B3) | Every route: old rep, other rep, support, other company |
| No AI (A7) | No AI run is recorded by any route here |
| Nothing is changed | A copy of payments, ledger, sales, accounts and stages, before and after every receipt route |
| One visit, counted once (B1) | Same buyer twice; an earlier visit moved |
| Asked is not booked (B2) | An invitation changes no stage, seat or figure |
| A half-finished group (B2) | A mix of all five answers; a failure halfway; the same key again |
| The last seat (B2) | Two reps at once: one gets it |
| Marks (B4) | Undo, with and without a later stage change; two people, same and opposite; the network cut, in a browser |
| Never marked without saying (B4) | Close with each choice; a day left open for a week |
| Changes (B5) | 200 people moved and cancelled; failure halfway; "to be told again" exact |
| Nobody learns who else is coming (B6) | Every template, both languages |
| Gate list (B3) | What it shows, what it doesn't, and all three ways it ends |
| Two companies; no scan; budgets | Every route; `explain`; `queryBudgets.test.ts` |
| The number survives the filter (1) | Every message, both languages, real dates and amounts; an edited message still shows the number on the timeline |
| A reference the filter changes is left off (2) | Receipt and statement, read back from the file: no line, no "[number removed]" |
| The match, not the money (3) | P7 on 10 June: R7b still true; after R7c, replaced |
| When the warning ends (4) | Each of the three ways; it returns when the message wasn't sent |
| Only what is proved (5) | The exact sentences of C4.4 |
| An invalid receipt they hold (6) | Dami on 20 August, R10 and R14 shared, and neither |
| Byte for byte (7) | The approved file of each layout; an old receipt after a new logo; nothing in the code removes a `company_logo` |
| Who may make, change, cancel, close (8) | Every route, as Owner, person in charge, rep, rep with the gate list, support, another company |
| Closing and the gate rule (9) | The person in charge without the gate list closes: only their own marked, a count and no names, even when the request names others |
| A late mark (10) | After closing and after the gate list ended: saved, refused as already marked, refused as never allowed, older than 48 hours, in the future; nothing but ids on the phone; read before it goes |
| Someone who arrives (11) | The source asked and kept; whose buyer a new one is; Q34's answer; the gate list |
| Undo (12) | An arrival, new and known, and every Phase 7 figure before and after; after an outcome; after a sale |
| To be told again (13) | Agreed by phone, asked, opted out, no number, added after the change; each way off the list |
| Seats after each step (14) | The table in C4.5; Rotimi refused on 12 August |
| After 7 days (15) | Off Today on the 8th day; on the buyer's page and the day's, with the count |
| Existing screens don't grow (C3) | Size of first-visit JavaScript, before and after |

**Not provable here:** that a file arrives in WhatsApp itself. Tests use a stand-in for the share sheet; the owner's five-minute phone check covers the rest.

## C6. Build order (t)

Each slice is API and tests, then the screen, then end to end, pushed when it passes.

| | Slice |
| --- | --- |
| 7b.0 | The dataset and expected answers, before any code |
| 7b.1 | A receipt: record, number, file, page, download |
| 7b.2 | No longer true, replacing it, and telling the person |
| 7b.3 | Sharing, Send as text, "Did you send it?" |
| 7b.4 | Company details and logo |
| 7b.5 | Statement: batched reads, page, file, sharing |
| 7b.6 | A group day: make it, add buyers, seats |
| 7b.7 | The gate: marks, undo, no network, arrivals, closing |
| 7b.8 | Invitations, changes, "to be told again" |
| 7b.9 | Outcomes afterwards, the day's figures, the gate list |
| 7b.10 | Speed, design shots, the Phase 7b walkthrough, then verification |

## C7. The owner's answers (28 December 2026)

1. **One person marking everyone at the gate: yes.** Off by default. An Owner/Admin turns it on for one person and one day; they see names, how many are with each, and the last 3 digits of the phone; it ends by itself (B3, corrections 8 to 11).
2. **A receipt for a buyer who asked not to be contacted: yes.** It can always be made and downloaded. Sharing it, or sending it as text, needs the tick "The buyer asked me for this", recorded with who and when, each time. The same for statements. It opens nothing else (A6).

Also accepted: the nine-digit number, a PDF made on the server with PDFKit, nothing kept, no web link, a new receipt that replaces the old one, a full day refusing new bookings but never someone who turns up, and up to two more database trips for Today (C3).

## C8. The owner's rules

None was found wrong. Four needed a detail:
- **"What remains to be paid on that day"** is read as the day the receipt is made, and printed with that date (A4).
- **"A linked inspection"** begins when the buyer says yes, not when they are asked (B2).
- **"One tap, with undo"** needs a finished inspection to be reopened, which nothing allows today; it is allowed only on an open group day (B4).
- **"A person at a gate with poor signal"** is covered once the page is open, not from a cold start (B4).

## C9. Decided while building (28 December 2026)

None of these changes the product, a collection, an index or the database role list of C2.

**Receipts and statements**
- **An instalment due on the statement's own day** reads "Due this day": not yet late, and not "not due yet".
- **A statement for an earlier day says "Corrections made after this day are already counted."** when there are any, so that a reader who remembers the older figure isn't surprised.
- **A receipt sent as text has its own limit, 1,500 characters.** The longest real one is 1,140; the limit for ordinary messages would have refused it.
- **The words that will be sent can be read and copied, not changed.** A receipt with edited words is not a receipt.
- **A made statement has no collection.** It is an entry in the activity log (the day, the totals, who), and its file is drawn again from the account; if the account has changed since, the file is refused (409) and the page offers to make it again.
- **A buyer's reply about a receipt never clears a row on Today** or moves the follow-up (A6): the first version would have, and a test holds it.
- **A statement's file is compressed; a receipt's is not.** A receipt must be the same file, byte for byte, years later, and two versions of Node may compress differently. A statement is drawn again from the account each time and can be long: not compressed, the largest was 347 KB and took 7.4 seconds on slow 3G; compressed, it is ready within C3's 4 seconds. A test holds its size.
- **The closing line of a statement is never alone on a page.**
- **Known edge:** money moved from buyer A to B and back to A makes A's first receipt true again, although A may have been told otherwise in between. Its amount and buyer are right, so it is left.

**At the gate**
- **`gates` is a list, not three fields.** A mark that arrives late is judged by who held the gate list when it was tapped (correction 10), so an earlier holder must stay on record.
- **Someone who arrives needs signal.** Looking up a number can't be done without the server; only marks are kept on the phone.
- **`POST /inspection-days/:id/arrivals/find`** reads and changes nothing. It is a POST so that the phone number is never in an address or a log.
- **A similar name isn't asked about at the gate.** The number decides; the ordinary warning would hold up a queue.
- **Somebody who arrives and already has another visit there keeps it.** Only adding buyers beforehand asks "Move" or "Keep both".
- **Undo works while the day is open,** and needs signal unless the mark is still waiting on the phone. **An undo tapped while the mark is on its way** takes it back at the server too; at first it was lost, found in 7b.9 and fixed with a test.
- **A tap that waited, on a buyer whose mark somebody undid later,** is asked about, not applied.
- **The time of a tap runs back from when the request arrived.** At first it ran back from a clock read after signing in and reading the day, about a second later on Atlas, so a tap just before closing was refused as made after it. Found by the Atlas check and fixed with a test. What is left is the time the request itself travels: a tap that close to closing can still be refused, and the phone then says so and why.

- **On the day itself the badge says "Today", in a calm colour.** "Still to close", in red, waits until the date has passed at the estate.
- **The day's five sheets are fetched as soon as the page has opened,** before anybody taps. They are not part of the page itself, so that it opens fast; at first they were fetched on the tap, and with no network nothing opened.

**Changes and messages**
- **"To be told again" is judged by version, not by clock.** `detailsVersion` is the day's version when its date, time or meeting point last changed; each message or "I've told them" records the version it spoke of (`dayVersion`). Two phones with different clocks can't disagree.
- **Telling ends when the day starts;** for a cancelled day, at the end of its own date.
- **A visit reminder for the same visit counts as telling,** because it states the new time and place.
- **Messages about a day leave the buyer's next follow-up alone.** The day keeps its own lists.
- **A rep has no Today row for "to be told again".** The list of group days says "Check who must be told", and Today stays within its two extra database trips.
- **A buyer who was asked, came onto the list, then moved their visit off the day** shows as Asked again.

**How it went (correction 15)**
- **Asked only where a mark was made with no form.** A form saved empty is an answer: the person was asked, and had nothing to add.
- **The day itself is the first of the seven days** on Today.
- **It is saved once,** by `PATCH /inspections/:id/outcome`, and moves no stage: the mark already did.
- It needed no further database trip: Today reads those visits with the inspections it already reads. So Today grew by one trip, not two (rep 11, Owner 13).

**On existing screens**
- **No existing screen's first visit carries more JavaScript than before the phase** (C3). To make room, the forms for a visit's outcome, for booking a visit, for giving a buyer to a rep and the "no longer true" warnings are fetched when they are first needed. If one doesn't come, the page stays and offers "Try again".
