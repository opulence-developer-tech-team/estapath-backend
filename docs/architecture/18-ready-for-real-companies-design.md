**File:** `estapath-backend/docs/architecture/18-ready-for-real-companies-design.md`

# 18. Ready for real companies (Phase 8)

Written 29 December 2026, before the build. **Approved by the owner on 29 December 2026 (`APPROVED: BUILD PHASE 8.1`), with answers to the five questions (N) and fourteen corrections, marked "correction 1" to "correction 14" where they apply.** Part 8.1 is settled in full (A to J), built, and **approved by the owner on 1 January 2027** (app code backend `be1324b`, frontend `63e1bc0`; what is not proved is under O). Part 8.2 has its own design: [19-first-hour-design.md](19-first-hour-design.md). Part 8.3 (L) is an outline. M lists what the owner must arrange, for Phase 8 and Phase 9.

Spec: §13 rows 8.1 to 8.3, §13 "Phase 8 notes", §15 items 1, 8, 13 and 14. Speed: `10`. Database users: `12`. Receipts and statements: `17`. Decisions: Q9, Q35, Q48, Q49.

## 0. In fifteen lines

1. **First visits are slow because of download.** Of the 7.2 s before "A buyer" can be used on slow 3G, 6.7 s is files arriving; running them takes 0.1 s.
2. We cut what arrives by over a quarter, mostly without touching a screen. "A buyer" goes from about 7.3 s to about 5.8 s; the goal is 6.0 s or less for every screen.
3. **The slow returns are partly the measuring.** 1.9 s is really 1.5 s. The rest is that two chat screens ask for their data only after their scripts start.
4. Those two become server-first, like the others. Content within 2.5 s on every run.
5. **A long statement can hold everyone up for 1.7 s** when ten people ask at once. Drawing it in a worker thread fixes that, and keeping the fonts open halves the work. Files stay the same, byte for byte.
6. **Removing a buyer's details** overwrites their name, number, words and pictures in 12 collections and in the stored files, and keeps the money exactly as it is.
7. Only an Owner/Admin can do it, by typing the name, and never while money is unsettled. It can't be undone.
8. **The law may ask the developer to keep a paying customer's identity for 5 years.** So in production a buyer who paid can't be removed until a lawyer has answered (correction 1). Then a small locked record is kept for that many years, or none.
9. Two tests make sure no place is forgotten, today or when someone adds a new field.
10. The timeline must become changeable by the app's database user: **one role change, for you to make after the build.**
11. **Files go to Cloudflare R2, in the EU,** always read through our API, never by a link.
12. The activity log shows the amounts it is missing, read from the payment itself.
13. Two gaps found: an import's original files, and the names in its trial run, are never cleared.
14. **Replaced on 29 December 2026 (L0).** ~~**Hosting (8.3): AWS Lightsail in Frankfurt with Atlas, about $64–108 a month at launch,** staging included.~~ From Lagos, Cape Town measured further away than Europe.
15. **Start now: company papers, a domain, a lawyer, and the details for a one-page website.** Meta's verification comes after it.

# Part 8.1. The app itself

## A. A first visit's speed (a)

### A1. What was measured

29 December 2026: production build, local database, phone screen, slow 3G (50 KB a second, 0.4 s to answer), Low Power Mode off, three rounds, medians. Tools: `phone-time-split`, `js-size` (frontend `e2e/perf`), and a copy of the app built with source maps.

**Where the time goes until the buttons work, in seconds.**

| Screen | Waiting for the server | The page's own HTML | The rest arriving (scripts, style, font) | Running scripts | Buttons work | The check says |
| --- | --- | --- | --- | --- | --- | --- |
| **A buyer** | 0.41 | 0.43 | 6.27 | 0.10 | **7.21** | 7.44 |
| Dashboard | 0.41 | 0.41 | 5.86 | 0.11 | 6.79 | 6.99 |
| Today | 0.41 | 0.32 | 6.12 | 0.11 | 6.96 | 7.12 |
| My figures | 0.41 | 0.32 | 6.03 | 0.07 | 6.84 | 7.09 |
| Chat review | 0.41 | 0.29 | 5.95 | 0.09 | 6.74 | 6.87 |
| Imported messages | 0.41 | 0.29 | 5.89 | 0.07 | 6.66 | 6.89 |

- **Waiting for data costs nothing** on a server-first screen: it comes inside the HTML.
- **On a processor four times slower** (a cheap phone), "A buyer" works at 7.33 s, not 7.21 (one round). Running scripts isn't the problem.
- The check says about 0.2 s more, because it tries the button every so often.

**What "A buyer" downloads first: 309 KB.** Scripts 241, font 35, HTML 20, style 11, logo 2.

**A correction to our own figures.** `js-size` said 280 KB for this page. 38.7 KB of that is one file for browsers from before 2021, marked so that a modern phone never downloads it. The real sizes are 38.7 KB lower on every screen. The tool stops counting it.

### A2. What the scripts are

Compressed KB, by package and by part of our code, without the old-browser file:

| Screen | **Total** | React | Next.js | axios | tailwind-merge | Redux and immer | Our words | Our enums, constants, formats | Our components and hooks | Glue |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| A buyer | **241** | 73 | 59 | 21 | 9 | 10 | 20 | 13 | 30 | 6 |
| Daily list | **228** | 73 | 59 | 21 | 9 | 10 | 13 | 12 | 25 | 6 |
| Performance, all five sections | **225** | 73 | 58 | 21 | 9 | 10 | 15 | 12 | 21 | 6 |
| My figures | **225** | 73 | 58 | 21 | 9 | 10 | 15 | 12 | 21 | 6 |
| Receipt for the buyer | **225** | 73 | 58 | 21 | 9 | 10 | 14 | 12 | 22 | 6 |
| A statement | **225** | 73 | 58 | 21 | 9 | 10 | 14 | 12 | 22 | 6 |
| A group day | **222** | 73 | 58 | 21 | 9 | 10 | 13 | 11 | 21 | 6 |
| Dashboard | **221** | 73 | 58 | 21 | 9 | 10 | 15 | 12 | 18 | 6 |
| Buyers list | **221** | 73 | 58 | 21 | 9 | 10 | 15 | 11 | 18 | 6 |
| Chat review | **221** | 73 | 58 | 21 | 9 | 10 | 14 | 11 | 20 | 6 |
| A sale | **217** | 73 | 58 | 21 | 9 | 10 | 11 | 12 | 18 | 6 |
| Payments | **216** | 73 | 58 | 21 | 9 | 10 | 10 | 12 | 17 | 6 |
| Behind a figure | **216** | 73 | 58 | 21 | 9 | 10 | 14 | 12 | 13 | 6 |
| Imported messages | **216** | 73 | 58 | 21 | 9 | 10 | 14 | 11 | 15 | 6 |
| Group days | **214** | 73 | 58 | 21 | 9 | 10 | 12 | 11 | 14 | 6 |
| Collections | **212** | 73 | 58 | 21 | 9 | 10 | 10 | 11 | 15 | 6 |
| Estate page (public) | **208** | 73 | 58 | 21 | 9 | 10 | 9 | 11 | 12 | 6 |

**"A buyer", our own part, largest first:** components for buyers 8.1 (the timeline 2.3, the page 1.2, the note and call form 0.9, the stage card 0.7), the app's frame 8.0, shared parts 5.7, hooks 1.9, inspections 1.5, reading a receipt 1.1 and more. Words: buyers 3.6, payments 3.2, chats 3.0, sales 1.7, today 1.6, placeholders 1.5, dashboard 1.3, messages 1.1, receipts 1.1. The enums alone are 7.0. **It carries the whole word lists of eight other screens to show a few labels from each.**

- React and Next are 131 KB and can't be cut without leaving them. **With the HTML, style and font, that makes a floor of about 4.6 s on slow 3G,** even with brotli. No plan gets under it.
- **The public estate page downloads 208 KB, though its own code is 0.8 KB.** The app's "not found" page (`src/app/not-found.tsx`) brings the whole signed-in frame to every page, this one included. Its visitors are buyers, on the worst connections.

### A3. The plan

Saved on "A buyer", at 50 KB a second. Steps 1, 5 and 6 come from exact sizes; the others are estimates.

| | Step | Saves | Time | Who gains |
| --- | --- | --- | --- | --- |
| 1 | **Brotli instead of gzip,** made once at build time and served by a small proxy (Caddy) in front of the web server. Production needs that proxy anyway | 32 KB as things are, about 24 KB after the other steps | 0.5 s | Every screen |
| 2 | **A buyer's page loads on tap:** reading a receipt, the stage form, the note and call form, the chat card's words | about 16 KB | 0.3 s | A buyer |
| 3 | **Words and enums split,** so that a screen brings its own. Today one label pulls a whole file, and every enum in the app comes to every page | about 5 KB beyond step 2 | 0.1 s | Every screen |
| 4 | **The search panel loads when search is tapped** | about 5 KB | 0.1 s | Every screen |
| 5 | **axios replaced** by about 2 KB of our own over the browser's `fetch`, inside `src/lib/axios.ts`. No screen changes: the same hook, retries, sign-in refresh and time limits, held by the tests that exist | 21 KB | 0.4 s | Every screen |
| 6 | **tailwind-merge replaced** by plain joining. Each place where two classes clash is fixed by hand; every design shot must come out the same | 9 KB | 0.2 s | Every screen |
| 7 | "Not found" brings the signed-in frame only when it is shown | about 60 KB | 1.2 s | The public estate page |

**Not planned:** Redux (10 KB; it holds the session everywhere, and it is your reference project's way), and a smaller font (35 KB; to be tried, not promised).

**Steps 5 and 6 leave your reference project's libraries,** though not its shape. Approved (question 2), with conditions:

- **axios (correction 6).** First, one set of tests for everything `src/lib/axios.ts` promises, passed on axios: cookies sent; the 15 s and 30 s limits, with the body's download included; one refresh for many 401s; 409 on refresh; one repeat of a GET after 503, a timeout or no connection; never a repeat of a write; a cancelled request; a file as the answer; a photo, a receipt and a chat as the body; an answer that isn't JSON. The same tests then pass, unchanged, on the replacement.
- **tailwind-merge (correction 7)** stays as a development dependency only. A test fails when plain joining gives a different result from merging, anywhere a component's classes are joined. No page may download it, and a test on the built files checks that.
- **The proxy, Caddy (correction 8),** joins the local production stack in front of both the web server and the API, so every production pass and speed check goes through it. Tested: a server-first page still arrives in pieces (the first content before the slow part); each visitor is counted by their own address on both servers (`trust proxy 1`, the last `X-Forwarded-For` entry), two visitors don't share a sign-in limit, and a made-up header changes nothing; security headers, cookies, upload size limits and time limits are as before.
- **The speed is reported in three steps:** before, with the proxy alone, and with everything. If 6.0 s isn't reached after steps 1 to 7, nothing a person uses is removed and the goal isn't changed: what is left, and why, is reported.

### A4. The goal

| | Now (`p7b-a`) | Expected | **The goal** |
| --- | --- | --- | --- |
| A buyer, usable, slow 3G | 7,317 ms | about 5,800 | **6,000 or less** |
| Every other server-first screen, slow 3G | 6,691–7,150 | about 5,400–5,800 | **6,000 or less** |
| Every screen, usable, 4G | 979–1,371 | 900–1,250 | **1,250 or less** |
| Content, first visit, slow 3G | under 2,500 | under 2,500 | **under 2,500, every run** |

**Measured at the end (30 December 2026, doc 10 §8.19):** 19 of the 20 screens are at 6,000 or less (5,510 to 5,979). "A buyer" misses it: 5,979 in one check, 6,039 in the last. The owner accepted this on 1 January 2027; the goal stays 6,000 and its limit 6,400. Content is under 2,500 on every run. **4G isn't met as the check measures it:** 1,264 to 1,375.

**Why 6 seconds.** The floor is 4.6 s, and our own code and the smaller packages add about 1.1 s after the cuts. That leaves about 0.2 s for this machine's noise. Content is readable from about 2.1 s; what waits is tapping. A returning phone, which is most visits, is usable in about 0.9 s.

**The limits afterwards:** each screen's new median, plus 300 ms for this machine's noise, rounded up to 100, and never above today's limit. A unit test stops any limit going up.

## B. Slow returns and slow first taps (b)

**The measuring is part of it.** The check looks at the page after 0.1, 0.25, 0.5 and 1 second, so it can notice late. With the page itself noting the frame (three rounds, slow 3G, medians):

| | The check says | **It really shows** | What it waited for |
| --- | --- | --- | --- |
| Chat review, coming back | 1,912 ms | **1,476** | Page 0.70, scripts start at 0.92, **then** it asks for its data: 0.5 s more |
| Imported messages, coming back | 1,879 | **1,498** | The same, three requests |
| Other screens, coming back | 884–897 | 860–870 | The data is in the page |
| Chat review, first tap | 2,007 | **1,650** | Page 0.48, **then** scripts to 1.15, **then** data to 1.62 |
| Imported messages, first tap | 1,897 | **1,641** | The same |
| My figures, first tap | 1,337 | **1,329** | Page 0.51, **then** scripts to 1.28 |
| Today, first tap | 840 | about 840 | Nothing: its scripts had already been fetched ahead |

**The cause is waiting in a queue:** one round trip after another, 0.4 s each. Tapping at once makes the queue longer, because the phone is still fetching ahead for the menu's and the Estates list's links. The same three screens, three rounds each way:

| First tap, shown | After a quiet moment | **At once** |
| --- | --- | --- |
| Today | about 840 ms | **1,827** |
| My figures | 1,329 | **2,205** |
| Chat review | 1,650 | **2,485** |

In the list of requests, the files for estate pages nobody asked for (their data and four scripts) travel in the same queue as the tapped screen's own scripts. That is where the older figures of about 1.8 and 2.2 s came from.

| Fix | From → to |
| --- | --- |
| Data inside the page (C) for the two chat screens | Coming back: 1.5 → about 0.9 s |
| The scripts of a screen are asked for at the tap, together with its page, not after it | First tap: 1.3–1.65 → about 1.0 s |
| Fetching ahead starts with the menu's own screens, and stops when somebody taps | A tap right after opening isn't behind a queue: about what a quiet tap takes |
| The check notes the frame itself | The figure is true. Today's limits stay; both figures are shown side by side for this part |

## C. Chat review and Imported messages, server-first (c)

Built as the other screens are (doc 10 §8): the web server reads the data as the signed-in person and streams it with the page; if it can't within its limit, the browser reads it as today.
- **Chat review:** the import and its proposals, one request.
- **Imported messages:** the buyer, the first 50 messages and the list of imports, three requests side by side.
- **While a chat is still being read,** the page shows its progress from the server and keeps checking in the browser, as now.
- **Content:** 7.4 s today, about 2.1 s after, and held to 2,500 ms on every run, as the others are.

## D. Statement files when several people ask at once (d)

**Measured** with the largest statement (60 instalments, 100 payments).

On the real production stack, as a person's computer sees it:

| | Median | 95 of 100 | Slowest |
| --- | --- | --- | --- |
| A file, one at a time | 150 ms | 184 | 189 |
| A file, ten at once | 841 | 1,494 | 1,763 |
| An ordinary request, quiet | 4 | 6 | 6 |
| **An ordinary request while ten files are made** | 21 | **1,368** | **1,682** |
| An ordinary request while ten statements are only read, not drawn | 10 | 97 | 106 |

So drawing is what blocks. Reading and working out a statement is not a problem.

**The ways compared** (the drawing alone, ten at once, on this Mac):

| | A file, 95 of 100 | An ordinary request meanwhile, 95 of 100 |
| --- | --- | --- |
| As now | 705 ms | 637 ms |
| At most one at a time, same thread | 725 | 641 (**no help:** one drawing can't be paused) |
| Fonts kept open | 394 | 356 |
| One worker thread | 719 | **6** |
| **One worker thread, fonts kept open (chosen)** | 424 | **6** |
| Two worker threads, fonts kept open | 253 | 6 |

- **Fonts kept open:** a third of the drawing is spent opening the same two font files again for every document. PDFKit accepts a font that is already open. A statement goes from 72 to 38 ms, a receipt from 39 to 6.5 ms.
- **The files are the same, byte for byte:** the largest statement, 60 random statements and 40 random receipts, in both ways, 0 different. The approved receipt files stay the test.
- **One thread, not two:** the server at launch has two processors, and the API needs one. The number is a setting; the load test may raise it.
- **At most 20 wait.** After that the answer is "Many files are being made. Try again in a moment". If the thread dies, it is started again and the file is drawn once more.
- **Proved in the built Docker image, not only in the tests (correction 10):** ten of the largest statements at once in production mode, the thread killed halfway, and the server stopped while a file is being drawn.
- **The limit stays 300 ms** for one file, and gets a second line: an ordinary request while ten files are made, 300 ms.

## E. Removing a buyer's personal details (e)

### E1. The law, and one owner rule that may be wrong

Read on 29 December 2026. **This is a reading, not legal advice; E9 lists what a lawyer must confirm.**

| What the law says | Where | What it means here |
| --- | --- | --- |
| Personal data is kept no longer than its purpose needs | Data Protection Act 2023, s.24(1)(d) ([the Act](https://ndpc.gov.ng/wp-content/uploads/2024/03/Nigeria_Data_Protection_Act_2023.pdf)) | Removing must be possible, and imports must be cleared (E8) |
| A person may have their data erased "without undue delay" when it is no longer needed and there is no other lawful ground | the Act, s.34(1)(d) and (2) | The feature itself. No fixed number of days was found in the Act or the GAID |
| Erasure may be refused for a legal duty or a legal claim, and others who were given the data must erase it too | GAID 2025, Art. 38 ([the directive](https://ndpc.gov.ng/wp-content/uploads/2025/07/NDP-ACT-GAID-2025-MARCH-20TH.pdf)) | We refuse while money is unsettled (E3), and tell the company about its own copies (E4) |
| The company decides; we act for it | the Act, s.29 | A written agreement with each company (table M) |
| The developer's duty, not ours (correction 3): **"Dealers in real estate, estate developers, estate agents and brokers" must keep customers' identification records "for at least five years following the termination of the business relationship", and transaction records five years after the transaction** | Money Laundering (Prevention and Prohibition) Act 2022, s.8 and s.30 ([a law firm's copy](https://lawpadi.com/money-laundering-prevention-and-prohibition-act-2022/), not the official gazette) | **See below** |

**The rule that may be wrong.** The plan was to remove a paid-in-full buyer's name and phone completely, at once. If the last row applies, the company would break the law by doing so. A person who only enquired and never paid is not affected.

**Whose duty it is (correction 3).** The Act names the developer, not Estapath. Our record holds a name, a phone number and receipt photos. It isn't an identity document, so it may not be enough for the developer's own duty. **We never tell a customer that Estapath meets it for them.**

**A buyer who paid can't be removed in production until a lawyer has answered (correction 1).** The Act's section 8 speaks of identification records, account files and "business correspondence". Removing messages can't be undone, so we don't guess. `identityRecordYears` therefore has three states:

| `identityRecordYears` | A buyer with confirmed money | Where |
| --- | --- | --- |
| **Not set** | Refused, with a plain sentence | Production, Nigeria, until the owner gives the lawyer's answer |
| **0** | Everything goes at once | If the lawyer says nothing need be kept |
| **A number** | The locked record is kept for that many years | 5 in tests, the walkthrough and staging |

- The value lives in the market file (`config/markets/NG.json`), where it is not set. A server can be given its own with `IDENTITY_RECORD_YEARS=NG=5`; the test settings, the local stacks and staging do. When the lawyer answers, the number goes into the market file.
- **A buyer who never had money confirmed can be removed from the first day,** in all three states.
- "Had money confirmed" means: any payment of theirs was ever confirmed, even one reversed or refunded later.
- What the locked record keeps is **one list in one place** (`IDENTITY_RECORD_KEEPS`), so the lawyer's answer changes one list.

**Two endings, chosen by the record, not by the person tapping.**

| The buyer | At once | Later |
| --- | --- | --- |
| **Never had money confirmed** | Everything is removed, for good | Nothing is left to do |
| **Had money confirmed** | The same removal from every screen, search, download, message, chat, note and receipt. **A small locked record keeps only** the name, the phone number, the names on their payments, and the photos of their receipts | The locked record is erased by itself 5 years after the last payment, or the end of the last sale if that is later |

- Only an Owner/Admin can open a locked record, one at a time, by giving a reason. Each opening is written in the activity log. It never appears in a search or a download.

This was question 1. Approved with corrections 1 to 3.

### E2. How it works

1. **One short transaction** marks the buyer removed and does everything that makes them disappear: the buyer's own record is overwritten ("Removed buyer") and gets `removedAt`, the phone number is freed, open messages and follow-ups go, the locked record is written if there is one, and the activity log gets an entry (who, when, which buyer's id; never the name).
2. From that moment **every read hides the rest**, even if it is not yet overwritten: one function, used by the timeline, receipts, statements, search, downloads and files, answers "removed" for that buyer.
3. **The worker overwrites the rest** in small steps, each safe to repeat. A stopped worker's job is taken over after five minutes, as imports and chats are today.
4. **A last step looks for anything left,** then looks again five minutes later. A save that began just before the removal can finish up to 27 seconds after it, so one look isn't enough.
5. **A list kept outside the database** (one tiny file for each removal, ids only, in private storage). After a restore from a backup, the list is applied again **before** the app opens to anyone. (Correction 5.)
   - A removal isn't called finished until its file is written. If storage is down, the worker tries again.
   - The list is kept apart from the bucket it protects against losing: its own bucket or folder, with its own settings (`REMOVAL_LIST_…`). In production the API refuses to start if both are the same place.

The buyer's record itself stays, with no personal details: its stage, source, dates, budget range and sales rep. That is what keeps every figure the same.

### E3. Who, when, and when it is refused

- **Owner/Admin only.** They type the buyer's name to confirm. The server checks the typed name and the buyer's version.
- **It can't be undone,** by the company or by us.
- **Refused, with the reason in words, while any of these is true:** the buyer still owes on a sale; we hold money of theirs; a payment is waiting to be checked; a refund is due; an inspection or group day is still ahead; an import or chat with them is being worked on. The screen lists each with a link to settle it.
- **A buyer who owes** and asks for removal: the company may refuse while the debt stands (the contract and a legal claim). "Asked not to be contacted" is offered instead.
- **Afterwards, money can still be corrected.** If a bank later takes back a payment, the Owner reverses it as usual, on "Removed buyer". The confirmation screen says that they could then no longer call the person.
- **If a reversal makes a removed buyer owe money (correction 5),** Collections shows the debt under "Removed buyer", nothing offers to message or call them, and the Owner is pointed to the locked record if there is one.
- **The same person enquiring later is a new buyer.** Their number is free, and nothing joins the two records.
- **A buyer already hidden with today's "Remove buyer"** still has every detail in the database: that button only hides. Settings → "Removed buyers" lists them, so their details can be removed too.

### E4. What the person is told before they confirm

> **Remove Amaka Obi's personal details?**
> Their name, phone number, notes, messages, chats and calls will be removed for good. We can't bring them back.
> Their sales and payments stay, as "Removed buyer". No balance or figure changes.
> *(if money was confirmed)* We keep the name, number and receipt photos locked until 14 March 2031, because the law may ask you for them. Then we erase them.
> If you import an old spreadsheet or chat again, their details come back. Notes about other buyers that mention them aren't changed.
> Not reached by this: files you downloaded, receipts and messages already on somebody's phone, and WhatsApp itself. Delete those yourself.
> Type **Amaka Obi** to confirm.

(Corrections 2 and 5: the law is never stated as a fact on the screen, and the two limits are said.)

### E4a. A removed buyer isn't a deleted buyer (correction 4)

The metrics leave out every buyer with `isDeleted` (`src/metrics/salesFacts.ts`, `src/metrics/sources.ts`), so setting it would lower Enquiries and other past figures. **Removal sets `removedAt` alone and never changes `isDeleted`.** The soft-delete filter therefore doesn't hide a removed buyer, and each read says what it does. Each line has its test:

| Read | What a removed buyer is there |
| --- | --- |
| Buyers, and its counts of people to work on; the buyers download | Not shown |
| Today; reminders; drafted messages; AI reads | Not shown, never offered |
| Search; every buyer picker; group day invitations | Not found, not offered |
| A buyer's own page, notes, calls, chats, inspections | "Not found", for everyone |
| Sales, payments, Collections; the sales and payments downloads | "Removed buyer", with no link to contact them |
| Past group days; the activity log | "Removed buyer" |
| Receipts and statements | "Name removed at the buyer's request" |
| Every Phase 7 figure about the past | Still counted |

### E5. Every place a buyer's details are kept

"Overwritten" means the value is replaced or emptied in the database. "Kept" says why.

| Place | What it can hold | What happens |
| --- | --- | --- |
| `buyers` | Name (twice), phone, country, city, language, interests and other notes, lost note, next action, pause reason, chat summary, messages opened and not answered, asked-for drafts, sheet reference | Overwritten. Stage, source, dates, budget, rep and campaign kept: figures use them |
| `buyercontacts` | Phone, on three channels | Overwritten, switched off |
| `timelineevents`: notes, calls, messages sent, imported chat messages, system events | Typed words, numbers called, chat words and the sender's label, a follow-up's words before and after, small data | Words overwritten; kind, dates and people of the company kept, because figures count them. **Needs the role change in H** |
| `inspections` | Notes, objections, next action, the rep's note, cancel reason, a lost note kept for undo | Words overwritten; dates and result kept |
| `inspectiondays` | A note for the whole day, typed by staff | Kept: it is about the day. The confirmation shows any day note that holds the buyer's name, to edit first |
| `aisuggestions` | A receipt as read, chat proposals and quotes, an inspection's outcome, drafts, edited versions | Contents overwritten; kind, result and dates kept (the AI figures count them) |
| `airuns` | Cost, tokens, error detail | Kept: no words are stored by design. The test in E6 proves it for the error detail |
| `chatimports` | File name, senders' labels, AI output, notice, remove reason | Overwritten |
| `importrows` | Every cell of the row, name, phone, email, notes | Overwritten. Found by the buyer it made, and by the same buyer's other rows |
| `importbatches` | **Every buyer's name and phone in the trial run, kept with no end date today** | This buyer's entry overwritten; all of them cleared after 90 days (E8) |
| Files: receipt photos | A photo with a name, bank and signature | Never had money confirmed: erased. Otherwise moved behind the lock. A photo also used by another buyer's payment stays with that payment |
| Files: chat exports | The whole chat | Erased at once (today: 30 days after the review) |
| Files: spreadsheets and ledger photos | **Many buyers in one file, kept with no end date today** | Can't be edited. Erased 30 days after the import ends (E8). The removal says "not finished until 14 January" and finishes by itself |
| Stored files' names | "receipt-amaka.jpg" | Overwritten |
| `paymentparties` | Sender's name, bank, last 4 digits | Overwritten (the locked record keeps them if money was confirmed) |
| `issuedreceiptparties` | The buyer's name on each receipt | Overwritten. The receipt then prints "Name removed at the buyer's request", as its layout already does |
| `issuedreceipts` | The payment's reference, printed on it | Kept: part of the money record |
| `payments`, `paymentevents`, `ledgerentries`, `sales`, `scheduleversions` | A bank reference; reasons typed by staff | **Kept: the money record is never changed.** They can hold a name if somebody typed one. The lawyer confirms (E9) |
| `auditevents` | Ids. The day and totals of statements. Reasons typed by staff | Kept: audit content is never changed. No buyer's name is written by our code |
| `buyerattributions`, `linkclicks` | Campaign and link details, hashed addresses | Kept: nothing names a person |
| `idempotencyrecords` | The answer sent for the last 48 hours of saves | Overwritten where the answer holds the buyer's id |
| Redis | Locks and counts only | Nothing to do |
| The server's logs | Ids and paths; never what was searched for | Nothing to do; kept 30 days (8.3) |
| Phones of the company's own people | The name in a message opened and not answered; a receipt being recorded | The phone's copy is cleared when it next opens the app: the server says which buyers are gone |
| Downloads, sent receipts and messages | Everything in them | Out of our reach. The person is told (E4) |
| Backups | Everything, as of that day | Gone as each backup ages out: 8 days on Atlas Flex, 35 days for our own copy (L3). After a restore the list is applied again (E2, step 5) |
| The AI provider | The words sent for a read | The provider's own retention terms: checked before launch (table M) |

### E6. The test that finds a forgotten place

1. The test fills a buyer through the real API with a **different made-up word in every place** a word can go, plus a photo, a chat and a spreadsheet.
2. It removes the buyer and lets the worker finish.
3. It reads **every document in every collection and every stored file** and looks for each word, the phone number (in every written form) and the name.
4. The only hits allowed are a named list: the money record's own reasons and references, and the locked record.

**When someone adds a new place,** a second test walks every model's fields. Every text field must be in a list that says "removed", "kept, because …" or "not about a buyer". A new field that isn't in the list fails the test, with a message that says what to do. 45 collections are in that list from the start.

Other tests: every balance, sale, statement total and Phase 7 figure is the same to the kobo before and after; the worker is stopped after each step in turn and still finishes; two people remove at once; a payment is recorded at the same moment; the refusals of E3; a rep and another company get "not found"; a restored old copy is cleaned from the list.

**One figure will change, and should.** "Overdue follow-ups" counts follow-ups waiting now, so a removed buyer's follow-up leaves it. Figures about the past don't change.

**Files are opened, not searched as bytes (correction 5).** A word inside a compressed file can't be found by looking at its bytes, so spreadsheets, zips and PDFs are opened and their text is read. For photos, the test checks that the file itself is gone or locked. The test is shown to fail when one file is left behind on purpose, and when a new text field isn't in the list.

### E7. Why the timeline must allow a change

Today the app's database user can only read and add to the timeline. Notes, calls and chats are personal words, so they must be overwritten. (Our own documents disagree: 07 §11 says a timeline's words are removed on request, 07 §12 says that never needs a new right. §12 is wrong and is corrected in this part.)

| Way | For | Against |
| --- | --- | --- |
| **Let the app's user update `timelineevents` (chosen)** | One line in the role. The model still refuses every change except through one guarded function, and a test checks that nothing else calls it | The database itself no longer stops a change to the timeline. It is not the money record, whose collections stay add-only |
| A separate database user for the worker only | The API could never change the timeline | One more user, password and connection to look after |
| A separate key for each buyer, thrown away on removal | Backups are covered too | Every existing word must be rewritten first; search stops working on them |
| Words in their own collection | The timeline stays add-only | Every screen's read gets a second lookup; old words must still be removed from the timeline once |

### E8. Two gaps found while writing this

Both are in today's app and belong to this part:
- **An import's original files are never erased,** and the trial run keeps every name and phone. Decision D11 (doc 09) says only the created records and totals stay after 90 days. Fix: files erased 30 days after the import ends (when undo ends too), the trial run's names cleared with the rows at 90 days.
- **A receipt photo uploaded but never used** has no end date. Fix: erased after 30 days.
- **Both limits also apply to files that are already stored (correction 5):** the daily job finds them by their own dates, not by a date written on upload.
- **The import screen says** that the originals are erased 30 days after the import ends, so the company should keep its own copy.

### E9. For the lawyer

1. Does s.8 of the Money Laundering Act cover our customers' buyers, and from which day do the 5 years run for a buyer who has finished paying?
2. Is a name, a phone number and the receipt photos enough? Must the company also keep the messages ("business correspondence")?
3. May the money record keep a bank reference or a typed reason that happens to hold a name?
4. How soon must a request be finished, and what must the buyer be told?
5. The agreement between us and each company, the privacy notice, and data stored in Europe (the Act, s.41–43).
6. **Does the developer need its customers' identity documents, and a registration with SCUML** (the EFCC's money-laundering unit)? (Correction 3.)
7. **Does Estapath have any duty of its own** under the Money Laundering Act? (Correction 3.)

## F. Private files in the cloud (f)

### F1. Cloudflare R2 or AWS S3

Prices read 29 December 2026: [R2](https://developers.cloudflare.com/r2/pricing/), [S3](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonS3/current/region_index.json) (Amazon's own price files).

| | Cloudflare R2 | S3, Ireland | S3, Cape Town |
| --- | --- | --- | --- |
| Storage, a GB a month | $0.015 until 15 March 2027, then $0.0185 (correction 12) | $0.023 | $0.0274 |
| Reading out, a GB | **free** | charged | $0.154 after the first 100 GB |
| 1,000 saves / 1,000 reads | $0.0045 / $0.00036 | $0.005 / $0.0004 | $0.006 / $0.0004 |
| Free each month | 10 GB, 1 million saves, 10 million reads | – | – |
| Where | EU can be guaranteed; no Africa choice ([data location](https://developers.cloudflare.com/r2/reference/data-location/)) | Ireland | South Africa |
| An erased file is really gone | Yes: it keeps no old versions ([S3 features](https://developers.cloudflare.com/r2/api/s3/api/)) | Only with versioning left off | the same |

**R2, in its EU jurisdiction. The reviewer's recommendation is right.** It is cheaper, and distance from Nigeria doesn't matter here because a phone never talks to it: the API does (F2). What matters is the distance from the API, and both are in Europe (L1). At 50 companies with 200 photos a month each (about 3 GB a month), a year of files costs under $1 a month.

**The date it is opened doesn't matter (correction 12).** Cloudflare's page: a subscription started before 1 January 2027 also moves to $0.0185 on 15 March 2027. At our size the difference is cents.

### F2. How a file is read

**Through the API, as today. No links to storage at all.** Approved (question 3). Q9, D7, the spec (§5) and doc 06, which spoke of links that last 5 minutes, are changed to say so.

| | Through the API (chosen) | A link of 5 minutes |
| --- | --- | --- |
| Another company's rep | "Not found", checked on every read | "Not found" for the link, but a link sent on opens for anyone until it ends |
| After a removal | Closed at once | Open until the link ends |
| Storage's address | Never seen by a browser | Seen |
| Cost | The file passes through our server; the largest is a few MB | Lighter on our server |

So: how long does a link last? There is none. The published estate page's photos also go through the API, as now.

**Correction 9.**
- **This section first said that every file is answered with `no-store`. That wasn't so:** the picture of an imported row (`src/importBatch/controller.ts`) was kept by the browser for 10 minutes. Anything that can show a buyer's details becomes `no-store`. The estate's own photos keep their short caching.
- **Reading files must not slow the rest.** Measured on the cloud adapter: a receipt photo and the largest allowed file, one at a time and ten at once, with ordinary requests beside them. An ordinary request stays within 300 ms for 95 of 100. If a whole file held in memory is the problem, it is sent in pieces.
- **Tested:** a store that is slow, one that is down, and one that stops halfway through a file.

### F3. The adapter

- **One adapter for both** (`STORAGE_DRIVER=s3`): endpoint, region, bucket, key id and secret are settings. R2's region is `auto` ([Cloudflare's example](https://developers.cloudflare.com/r2/examples/aws/aws-sdk-js-v3/)).
- **Never overwrites:** a save says "only if it doesn't exist", as the folder adapter does. R2 answers 412 to the loser.
- **Never public:** no public address on the bucket and no custom domain. At start-up the API asks for a file without signing in and refuses to start if it gets one.
- **A slow or failing store** gives up after 10 seconds, tries a read once more, and says "Try again". A payment is never lost because a photo couldn't be saved: the photo is uploaded first, as now.
- **A known trap:** Amazon's library adds a checksum to every save by default since version 3.729 ([its page](https://docs.aws.amazon.com/sdk-for-javascript/v3/developer-guide/s3-checksums.html)), and Cloudflare's page doesn't clearly say which ones a save accepts. We set it to "only when required". **Working against the real R2 is not proved until 8.3,** when you have an account.
- **Production refuses to start with the local folder.**

### F4. Testing without an account

- **The local test server is SeaweedFS** ([project](https://github.com/seaweedfs/seaweedfs), Apache-2.0). The usual choice, MinIO, was archived on 25 April 2026 and gets no more security fixes ([its page](https://github.com/minio/minio)).
- It joins `docker-compose.localdb.yml`. The production-mode stack must use it, because production refuses the folder. So all three full passes run on the cloud adapter or the folder: production passes on the cloud one, development on the folder.
- **One set of tests runs on both adapters:** save, read, a missing file, no overwriting, erasing twice, a bad key, 10 MB, ten at once, the store down, and that an unsigned read is refused.

### F5. Moving files

`npm run storage:copy` copies every file that has a record from the folder to the bucket, checks each one's size and fingerprint, and prints the counts. It can be run again and never deletes. Production starts empty, so it is for staging and for a move between providers.

## G. The activity log's missing amounts (g)

**Yes: the page reads the amount from the payment.** "Confirmed a payment" becomes "Confirmed a payment of ₦200,000", and the same for rejected and corrected.
- A payment's amount is written once and never changes, so the page can't show a different amount from the one confirmed.
- The log's own content isn't touched. The amounts are looked up beside the names, in one more read, by id, at the same time as the others.
- An older entry gets its amount too, because the payment is still there.

## H. Data, indexes and the database role (h)

**One new collection, `buyerremovals`:** the buyer's id, who asked and when, the step reached, the time the worker may take it next (`dueAt`), when it finished, and (E1) the locked name, number, senders and photo ids with the day they are erased.

**New fields:** `buyers.removedAt`; `buyers.anonymisedAt` was planned in 07 and is not needed beside it. Market file: `identityRecordYears`, not set for Nigeria (correction 1). No old record needs changing.

| New index | Why |
| --- | --- |
| `buyerremovals {organizationId, buyerId}`, unique | One removal for each buyer, even if two people tap |
| `buyerremovals {organizationId, requestedAt}` | The "Removed buyers" list, newest first |
| `buyerremovals {dueAt}`, partial | The worker finds what it may take next (O, slice 4: one date in place of a state and a heartbeat) |
| `buyerremovals {eraseAt}`, partial | The locked records whose time is up |
| `importrows {organizationId, created.buyerId}`, partial, named `row_buyer` | Finding the rows a buyer came from |
| `paymentparties {organizationId, senderName}` | Search by a sender's name reads every sender today (found on 29 December). With the index it reads only this company's names |
| `buyers {organizationId, deletedAt}`, partial, named `hidden_buyers` | The buyers that aren't shown any more, without reading every buyer |

**Five indexes that the command never built (found by the owner's reviewer, 1 January 2027).** They are on `timelineevents`, and were declared on 24 December 2026 (`c425f49`; the last on 26 December, `c0213fc`):

| Index | What it is for |
| --- | --- |
| `imported_message_seq`, unique | One message for each place in an imported chat |
| `imported_message_key`, unique | A save that is run again adds no message twice (13 §4.4) |
| `imported_message_buyer_key` | Finding messages that an earlier import saved |
| `imported_message_page` | The Imported messages page |
| `conversation_message_send_key`, unique | One record for each message sent (15 §8.3) |

- **Cause:** their partial filter names `kind`, which tells the timeline's kinds apart. Mongoose 9 skips such an index for the base model, and each kind's model then drops it. `npm run db:sync-indexes` still said "in sync". The tests' and the browser tests' databases used the same loop, so no test noticed.
- **What it did:** a worker stopped after saving a chat's messages and before marking the import done added them all again: 36 messages in place of 18.
- **Now:** `src/scripts/indexes.ts` is the one place that builds indexes, for the command, the tests and the browser tests. It compares the database with the schemas itself, and looks again at the end: if one is missing, it names it and ends with an error.
- **Doubled records:** a unique index can't be built over them. The command counts them first. If there are any, it changes nothing and says which index and how many, never what they hold.
- **What ran without them:** every production pass, the Atlas checks, and the tests and browser tests, up to 30 December 2026. Development passes had them: in development the server also lets Mongoose build indexes as it starts, and that way skips none. So development hid the fault. Checked on 1 January 2027 with the images of 30 December: production left none of the five in the database, development all five.

So the command adds **12 indexes on the test project: the seven above and these five.**

**The role `estapathApp`:**

| Action | Today | After | Change |
| --- | --- | --- | --- |
| find | 45 | 46 | + `buyerremovals` |
| insert | 45 | 46 | + `buyerremovals` |
| update | 31 | 33 | + `buyerremovals`, + `timelineevents` |
| remove | 8 | 8 | none |

**Done on 1 January 2027:** the owner changed the role and built the 12 indexes, and the Atlas check passed ([the report](../qa/phase-8-walkthrough.md)). The plan was: after the 8.1 code is pushed and before its Atlas check, you run `npm run db:print-roles`, change the role on the test project, then run `npm run db:sync-indexes`. I will ask at that point and wait.

## I. The rules and their tests (i)

| Rule | Test |
| --- | --- |
| A buyer's page loads only what it shows | e2e: the receipt, chat, stage and search scripts aren't asked for before the tap (fails first today) |
| Chat review and Imported messages show without scripts | Content in the HTML the server sends; one data request each; the fallback when the API is slow |
| A usable limit only ever goes down | A unit test holds each limit at or under its last value |
| A long statement never blocks anyone | Speed test: ten at once, with ordinary requests beside them |
| A receipt's file is the same byte for byte | The existing fingerprint tests, unchanged, on the new way of drawing |
| Nothing of a removed buyer is left | E6, both tests |
| No figure or balance moves | Every Phase 7 figure, balance and statement total, before and after |
| Only an Owner/Admin; never another company | Each new route, as a rep, a rep without the buyer, and another company |
| It can't half-happen | The worker stopped after each step; two at once; a payment at the same moment |
| A file is never public | An unsigned read is refused, on both adapters; another company's rep gets "not found" |
| Production never uses the folder | Start-up refuses |
| The log shows the amount and its content is untouched | The page's words; the stored event compared before and after |
| Every new read uses an index | The query budgets; `KNOWN_SCANS` is empty at the end of 8.1 (correction 11). Search's budgets of 12 and 7 are accepted as first measurements |
| Each read treats a removed buyer as E4a says | One test for each line of E4a |
| Three states of `identityRecordYears` | Not set: refused in words. 0: nothing kept. 5: the locked record |

## J. The slices, in build order (j)

Each one is built, tested, committed and pushed before the next.

| | Slice | Why here |
| --- | --- | --- |
| 1 | Statement files: opened fonts kept, drawing in a worker thread | Small, measured, on its own |
| 2 | The storage adapter, the local test server, the same tests on both, `storage:copy`, production refuses the folder | Removal erases files through it |
| 3 | The import and unused-photo gaps (E8) | Fewer places for removal to reach |
| 4 | Removal: the record, the refusals, the first transaction, every read hides | The API before any screen |
| 5 | Removal: the worker's steps, the look for leftovers, the outside list, both tests of E6 | |
| 6 | Removal: the screens, "Removed buyers", the locked record | |
| 7 | The activity log's amounts; the index for search by sender | Small |
| 8 | Speed: brotli, axios replaced, class merging, words and enums split, "not found" | Every screen gains |
| 9 | Speed: a buyer's page loads its cards on tap; the first tap brings data and scripts together | "A buyer" first |
| 10 | Chat review and Imported messages server-first | Uses 9's splitting |
| 11 | Full verification (2B), then the limits lowered | |

After slice 7 I ask you for the role change and the index command (H), and wait only for the Atlas check, not for slices 8 to 10.

# Part 8.2. A new company's first hour (outline) (k)

**The full design is [19-first-hour-design.md](19-first-hour-design.md)** (1 January 2027). It settles every point of this outline and takes its place; where the two differ, 19 is right.

**Onboarding.** Each step is saved when it is finished, so closing the app loses at most one step.

| Step | Required? | What is saved |
| --- | --- | --- |
| 1. The company: name, phone, address, time zone | Required | The organisation |
| 2. The first estate | Required | An estate |
| 3. Its plots or houses, typed or many at once | Required | Units |
| 4. One payment plan | Required | A plan |
| 5. Property information for the AI | Skip for now. "The AI can't answer about this estate until it's done" | A draft, then approved |
| 6. Switch the sales AI on | Offered only when step 5 is complete (§15 items 13, 14) | The estate's switch |
| 7. Invite sales reps | Skip | Invitations |
| 8. Import buyers and payments | Skip | An import |
| 9. First campaign | Skip. Suggested after step 6, never required (item 14) | A campaign and its link |
| 10. Receipt details: address, registration number, logo | Skip | Settings |
| 11. Connect WhatsApp | Hidden until Phase 9 | – |

- **Afterwards** the dashboard shows a checklist with progress and the one most useful next step. It is worked out from what exists, never ticked by hand, so it can't be wrong.
- **An invited rep** gets four short cards (Today, a buyer, record a payment, the gate), shown once and found again under More.
- **"Under 1 hour" is measured two ways:** the walkthrough does the required steps by hand as a new company, with its time from the results file; and the app keeps when a company signed up and when its first payment was recorded. A walkthrough is quicker than a person, so **the real proof is one real developer timed at a desk.** You arrange that.

**Sign in with Google (Owner/Admin only).** From [Google's OpenID page](https://developers.google.com/identity/openid-connect/openid-connect):
- We ask only for the name and email. Google's own id for the person (`sub`) is what we keep and match on, never the email.
- **An account that already has a password:** Google never opens it by email alone. The person signs in once with the password, then joins the two. Otherwise anyone who controls an old email address could walk in.
- **An email Google hasn't verified** is refused.
- **Privacy:** the answer never says whether an email has an account. **Lockout:** too many failures on the password don't stop Google, and the reverse; "log out everywhere" ends both. A deactivated person is refused either way.
- **Google is never the only way in** for the last Owner: they set a password too.
- **You create at Google:** a project, the consent screen (name, logo, support email, privacy page), a web client id and secret, and the domain proved in Search Console. We ask for nothing sensitive, so only the brand check applies: minutes, or 2 to 3 working days if a person looks at it ([Google](https://developers.google.com/identity/protocols/oauth2/production-readiness/brand-verification)).

# Part 8.3. Running it for real (outline) (l)

## L0. The services (owner, 29 December 2026)

Recorded here on 1 January 2027. These decisions **replace** what L1, L3, L5, table M and answer 4 of N say; each old line is marked. The prices beside the old lines are not worked out again here: 8.3 does that.

| What | Decided |
| --- | --- |
| Database | **Atlas's free tier** to start, then **Flex when a developer pays**, then **M10** |
| Hosting | **Railway**, not AWS Lightsail |
| Domain | At Namecheap |
| Emails the app sends | Resend (free) |
| The inbox | Zoho (free) |
| Files | Cloudflare R2 (as before, F1) |
| Our own copy | Every night, encrypted: the database **and** the files, to a separate company (**Backblaze B2**), kept **35 days** |
| The load test | On the free tier |

**For 8.3 to settle:** where Railway runs and how far that is from the database; what the free tier allows (its size, operations a second, and whether it keeps any backup: if not, the nightly copy is the only one); whether the pass marks of L5 can be met on it; and how a file erased on request also leaves a copy that is kept 35 days (E2's removal list is applied after a restore).

## L1. Where it runs

**Distance, measured.** From this Mac in Lagos on 29 December 2026, the time to open a connection, 12 tries each, median: Paris 153 ms, **Frankfurt 156**, London 160, Ireland 163, **Cape Town 196**, Hetzner in Germany 238, Hetzner in Finland 256. **Cape Town is no nearer than Europe from here.** One line on one morning proves little about phones, so 8.3 repeats it from an MTN and an Airtel phone before you pay for anything.

**The database decides the region:** Atlas offers its Flex tier in Frankfurt, Ireland and Cape Town, but not in London ([Atlas on AWS](https://www.mongodb.com/docs/atlas/reference/amazon-aws/)).

**Replaced on 29 December 2026 (L0).** The table, the recommendation and "Not chosen" below are kept as the record of what was compared. Hosting is Railway.

Monthly prices for one production server and one staging server, with the database. AI spending and domains are extra.

| | A. AWS Lightsail, Frankfurt (recommended) | B. Render, Frankfurt | C. AWS EC2, Cape Town |
| --- | --- | --- | --- |
| What it is | A plain server running the same Docker files as today | A service that runs containers for you | As A, in South Africa |
| At launch, with a database for staging too (correction 13) | 2 × $24 (2 processors, 4 GB) + 2 × Atlas Flex $8–30 = **$64–108** | 2 × $85 + 2 × Flex = **$186–230** | 2 × $32 + 2 × Flex = **$80–124**, plus disks |
| At 50 companies | $44 + $24 + staging $24 + Atlas M10 $57 + staging's Flex $8–30 + alerts $26 + email $20 = **about $205–225** | about **$370–390** | about **$240–260**, plus $0.154 a GB sent after 100 GB |
| Same region as the database | Yes | Yes (Frankfurt) | Yes |
| Looking after it | Ours: updates, certificates | Theirs | Ours |

- ~~**A is recommended:**~~ (replaced, 29 December 2026: Railway) the lowest price that keeps the server and database in one place, and the same files already tested here. **The size at 50 companies is a guess until the load test, so every total in that row is an estimate.** Prices are read again on the day you open the account.
- **Atlas (correction 13).** $57 for M10 is MongoDB's price in Virginia; the Frankfurt price is read in 8.3. **Flex stops at 500 operations a second and 5 GB** ([its limits](https://www.mongodb.com/docs/atlas/reference/flex-limitations/)). ~~The load test (L5) runs on the same Atlas tier that we launch on.~~ Replaced, 29 December 2026: we start on the free tier, and the load test runs there.
- **Not chosen:** Hetzner (cheapest, but about 80 ms further from here, and not in Atlas's own data centre), Fly.io (its Johannesburg site is closing), ~~Railway~~ (replaced, 29 December 2026: Railway is chosen) and DigitalOcean (dearer or no nearer).
- Sources: [Lightsail](https://aws.amazon.com/lightsail/pricing/), [Render](https://render.com/pricing), [EC2](https://aws.amazon.com/ec2/pricing/on-demand/), [Atlas](https://www.mongodb.com/pricing).

## L2. Putting out a version, and going back

1. Merge to main → tests → one image built, named by its commit → staging → a short smoke walkthrough → **you press the button** → the same image goes to production.
2. Indexes are added before the new version starts. A version only adds to the database, so the one before it still runs.
3. **Going back** is starting the previous image: under 5 minutes, practised on staging and timed.

## L3. Backups and a restore

**Replaced on 29 December 2026 (L0).** The database starts on the free tier, and our own nightly copy holds the database and the files, at Backblaze B2, for 35 days. The two "Our own copy" rows are replaced by that one; the Flex and M10 rows apply once we are on those tiers.

| | What | How often | Kept |
| --- | --- | --- | --- |
| Atlas Flex | The database | Daily | the last 8 ([Atlas](https://www.mongodb.com/docs/atlas/backup/cloud-backup/flex-cluster-backup/)) |
| Atlas M10, once several companies pay | The database, to any minute | All the time | 7 days |
| ~~Our own copy, encrypted, in another account~~ (replaced, 29 December 2026) | ~~The database~~ | ~~Nightly~~ | ~~35 days~~ |
| ~~Our own copy~~ (replaced, 29 December 2026) | ~~New files~~ | ~~Nightly~~ | ~~While the file exists; erased when it is erased~~ |
| **Our own copy, encrypted, at Backblaze B2** (29 December 2026) | The database and the files | Nightly | 35 days |

**A restore is carried out and timed** on an empty server: restore, apply the removal list (E2), check every balance against the ledger, sign in, open a receipt. **Pass: under 2 hours, and at most 24 hours of work lost on Flex.** That loss is a business choice. M10 brings it to minutes for about $30–50 a month more (question 4).

## L4. Alerts when something breaks

- **Sentry, EU region** (Frankfurt; chosen when the account is made and can't be changed later, [Sentry](https://docs.sentry.io/organization/data-storage-location/)). Free for one person and 5,000 errors a month; Team is $26–29. **Plus an outside check** of the web page and the API's health every minute.
- **What reaches you:** an email and a phone notification within 5 minutes, saying which part, how many times, and the request's id.
- **Buyers' data is kept out by sending only a fixed list:** the error's kind, our own code's lines, the route's shape (`/buyers/:id`), the version, the request's id. Never a body, a question typed in search, a cookie, an address or a name. A test throws errors full of made-up names and checks what would be sent.

## L4a. To prove again behind the real host (owner, 1 January 2027)

- **Brotli.** The speed figures of doc 10 §8.19 depend on the proxy sending the built files with brotli. The host may put its own proxy in front of ours, and that one may unpack them or pack them another way. Check on staging that a script arrives with `content-encoding: br`, then measure again.
- **The visitor's address.** `trust proxy 1` is right for one proxy only. With the host's in front of ours there are two, and every visitor would then have the host's address and share one sign-in limit. Count the proxies on staging, set the number on both servers, and run the two checks of correction 8 again: two visitors don't share a limit, and a made-up header changes nothing.
- **The check that stored files are private must repeat until it has run** (owner, 1 January 2027). Today it is tried once, when the API starts (`src/storage/s3.ts`). On 1 January 2027 the local store took more than 10 seconds, so the API ran without the check until its next start. In 8.3:
  - it tries again, further apart each time, until it has an answer;
  - if files turn out to be public, the owner is alerted;
  - if the check hasn't run after a set time, the owner is alerted too.

## L5. The load test

On staging only, ~~on the same Atlas tier that we launch on (correction 13)~~ **on Atlas's free tier** (replaced, 29 December 2026, L0). Set now, before the test:

| | |
| --- | --- |
| Who | 50 companies, 250 people signed in, 100 of them busy at the same moment (a Monday morning) |
| Doing | Opening Today, buyers, a buyer and a sale; searching; logging calls; recording and confirming payments; receipt photos; reports; **ten of the largest statement files at once, every minute** |
| How long | 30 minutes steady, then 5 minutes at three times that |
| **Pass** | Reads: 95 of 100 within 300 ms. Saves: 800 ms. Money saves: 1,500 ms. An ordinary read while ten statements are drawn: 300 ms |
| | No failed request at the steady rate; under 1 in 200 at three times, each with a clear message |
| | Every balance equals its ledger afterwards, and no payment is saved twice |
| | Memory flat from minute 5 to minute 30 |

## L6. GitHub Actions

Read 29 December 2026 ([GitHub](https://docs.github.com/en/billing/concepts/product-billing/github-actions)): free for public repositories. For private ones, $0.006 a minute on Linux, with $12 of it included each month on the Free plan ($18 on Pro), about 2,000 and 3,000 minutes.

**Your repositories are public today, so it costs nothing.** If you make them private: one full run took 28 minutes on this Mac today (backend tests 6.3, browser tests 21.2, the rest under 1). GitHub's small machines are slower, so count 45 to 60 minutes.

| | Minutes a month | Cost beyond the included 2,000 |
| --- | --- | --- |
| Everything on every push (200 pushes) | about 10,500 | about $51 |
| **Browser tests only on pull requests and main (40), the rest on every push** | about 3,400 | **about $8** |

The second is the plan. **Making them private is worth deciding before launch:** the code and these design documents show how the security works (question 5).

# M. What you must arrange (all of Phase 8 and Phase 9)

**Start now** means it takes days or weeks and waits on somebody else.

| | What | Cost | How long | Needed by | Start |
| --- | --- | --- | --- | --- | --- |
| 1 | **A registered company (CAC)**, if there isn't one. Meta, the bank and the lawyer all ask for it | About ₦20,000 to ₦24,000 in fees for ₦1 million share capital, without an agent (Legit.ng's 2026 guide, given by the owner; confirm with CAC) | Not checked | 9 | **Now** |
| 2 | **A domain** (.com.ng about ₦6,000–7,000 a year, .ng about ₦13,000–15,000; 2026 listings, confirm with the registrar). Decided 29 December 2026: **at Namecheap** (L0) | as shown | Same day | 8.2, 8.3, 9 | **Now** |
| 3 | **A lawyer** who knows data protection: E9's questions, the privacy notice, terms, the agreement with each company | Ask for a quote | Weeks | 8.1's E1 answer; the rest before launch | **Now** |
| 4 | **A live one-page website on the domain, with a privacy page (correction 14: before Meta).** Reviewers look for the same name, address and phone as on the company papers. Its words are written: [one-page-website.md](../launch/one-page-website.md), with your company's details left blank | Hosting only | Fill in the blanks after 1 and 2 | 9, 8.2 | **Now**: your details |
| 5 | **Meta Business account and business verification** (company papers, the domain, the website, a phone) | Free | Meta gives no time; others report up to 14 working days | 9 | When 1, 2 and 4 are ready |
| 5a | **Access verification as a Tech Provider: no longer asked for.** The owner listed it (correction 14). [Meta's page](https://developers.facebook.com/docs/development/release/access-verification), read 29 December 2026, now opens with "Access Verification is no longer required" and points to a notice of 9 October 2026. It used to take about 5 days. Read it again when Phase 9 starts | – | – | 9 | Nothing to do |
| 6 | Meta permissions (app review), after 5: WhatsApp (`whatsapp_business_messaging`, `whatsapp_business_management`) and Lead Ads (`leads_retrieval`, `ads_management`, `pages_show_list`, `pages_read_engagement`, `pages_manage_ads`, `pages_manage_metadata`). Each needs a video of the working app. For WhatsApp, [Meta asks for two](https://developers.facebook.com/documentation/business-messaging/whatsapp/solution-providers/get-started-for-tech-providers): a message sent from our app and received in WhatsApp, and a message template being created (correction 14). **Each developer adds their own payment card for WhatsApp** | Free to ask. WhatsApp is paid per message delivered | Meta gives no time | 9 | When Phase 9 works in test |
| 7 | A phone number for WhatsApp that isn't used in the WhatsApp app | A SIM | Same day | 9 | Later |
| 8 | Registering with the Data Protection Commission as an organisation of "major importance", and an audit filing if the numbers ask for it | ₦10,000 (200–1,000 people in 6 months), ₦100,000 (1,000–5,000), ₦250,000 (over 5,000) a year (GAID 2025) | Within 6 months of reaching it (the Act, s.44) | Launch | Ask the lawyer |
| 9 | ~~Hosting: an AWS account with two-factor sign-in~~ Replaced, 29 December 2026: **a Railway account** with two-factor sign-in (L0) | ~~$48 a month at launch (L1)~~ Worked out in 8.3 | Same day; a new account may wait for a check | 8.3 | At 8.3 |
| 10 | **A separate MongoDB Atlas account** for production, by the checklist in doc 12 §8 | ~~$8–30 a month (Flex), then from $57 (M10)~~ Replaced, 29 December 2026: the free tier, Flex when a developer pays, then M10 (L0) | Same day | 8.3 | At 8.3 |
| 11 | Cloudflare account and an R2 bucket, EU jurisdiction (fixed when it is made) | Free to 10 GB | Same day; asks for a card | 8.3 | At 8.3 |
| 12 | Email sending (Resend) and the domain's records | Free to 3,000 a month, 100 a day; then $20 ([Resend](https://resend.com/pricing)) | Hours after the domain | 8.3 | After 2 |
| 12a | Added 29 December 2026 (L0): a **Zoho** mailbox for the domain | Free | Same day | 8.3 | After 2 |
| 12b | Added 29 December 2026 (L0): a **Backblaze B2** account for the nightly copy | Worked out in 8.3 | Same day | 8.3 | At 8.3 |
| 13 | Sentry, EU region, and an outside uptime check | Free, then $26–29 a month | Same day | 8.3 | At 8.3 |
| 14 | Google Cloud project and consent screen (Part 8.2) | Free | Minutes, or 2–3 working days | 8.2 | After 2 and 4 |
| 15 | **A person or firm for the security review** | Ask for quotes from two or three | Weeks to book | 8.3 | Ask in 8.2 |
| 16 | GitHub settings: private or public, a paid plan or not, required checks (L6) | L6 | Same day | 8.3 | At 8.3 |
| 17 | Anthropic: the production key, a spending limit, and its data terms read by the lawyer | By use | Same day | Launch | At 8.3 |
| 18 | A real iPhone, a real Android phone, an MTN and an Airtel line, for an hour. Added 1 January 2027 (doc 19, correction 5): **Sign in with Google from the home screen**, there and back, on both phones; our tests can't prove it | – | – | 8.3 | At 8.3 |
| 19 | One real developer who will set up a company at a desk, timed | – | – | 8.2 | Ask in 8.2 |

**So start four things now: the company papers, the domain, the lawyer, and your details for the one-page website.** Meta's business verification follows as soon as the website is live. Everything else can wait for its part.

Sources: Meta [business verification](https://developers.facebook.com/docs/development/release/business-verification/), [WhatsApp prices](https://developers.facebook.com/docs/whatsapp/pricing); domain prices from [Rio Times](https://www.riotimesonline.com/nira-cheaper-ng-domain-costs-trademark-alerts-2026/) and [MokoHost](https://mokohost.com/blog/cheapest-ng-com-ng-domain-registration-nigeria), which are not the registry's own.

# N. The questions, answered by the owner (29 December 2026)

| | Question | Answer |
| --- | --- | --- |
| 1 | A buyer who paid: keep a small locked identity record (E1)? | **Yes, with correction 1:** refused in production until a lawyer has answered |
| 2 | Replace axios and tailwind-merge (A3)? | **Yes, with corrections 6 and 7.** The goal stays 6.0 s |
| 3 | Read private files through the API, with no links (F2)? | **Yes, with correction 9** |
| 4 | Atlas Flex for the first companies, M10 before several are paying (L3)? | ~~**Yes, for the plan.** Confirmed again in 8.3, after the load test~~ Replaced the same day, 29 December 2026: **the free tier first**, Flex when a developer pays, then M10 (L0) |
| 5 | Make both repositories private before launch (L6)? | **Yes, in 8.3.** No GitHub setting changes now: the reviewer's access is set up first |

# O. What the build changed in this design

**Approved by the owner on 1 January 2027. Not proved, and not holding the approval:**
- files kept in a real Cloudflare R2 account;
- a lawyer's answer about the locked record, so a buyer who paid still can't be removed in production;
- the cause of the connection that dropped once at step 81.3;
- "A buyer" is at 6,039 ms on slow 3G, against a goal of 6,000.

Written while building; each with its reason.

| Slice | What is different | Why |
| --- | --- | --- |
| 2 | `npm run test:storage` runs apart from `npm test` | It needs the local cloud store in Docker; `npm test` needs nothing but the code |
| 3 | An import given up erases its file at once, and an import that failed gets a last day too | A failed import's rows had no last day at all |
| 4 | The names on payments, receipts, visits and import rows are overwritten in the first transaction, not by the worker (E2, steps 1 and 2) | A read that finds nothing can't show it. Fewer reads need a guard, so fewer can be forgotten |
| 4 | `buyerremovals` has one date, `dueAt`, in place of a state and a heartbeat (H) | It says when the worker may take a removal next: now, in five minutes if the worker stops, or the day a shared file goes. One index instead of two |
| 4 | Recording or matching a payment, a sale, an inspection and a group day "hold" the buyer: the read is also a small write | A payment is a new document. A removal at the same moment didn't see it, and both were saved (the test failed first). Now the second one starts again and sees the first. Money saves take no extra round trip; adding buyers to a group day takes one |
| 4 | Money kept on a cancelled sale doesn't stop a removal; it is shown before confirming | The company may keep it under the contract. Money paid too much, or held on no sale, does stop it |
| 4 | Only a chat being saved or read stops a removal | One that waits for a person's review goes with the buyer |
| 4 | A payment can still be recorded for a removed buyer on a sale they already have | A bank takes a payment back, the debt is there again, and somebody pays it. The worker then goes through the buyer again, so the new sender's name goes too |
| 4 | `GET /sales?buyerId=` answers "not found" for a removed buyer | It is the buyer's own page. Each sale still opens by itself |
| 5 | The worker does the words in the database before the files, and the outside list doesn't hold up the rest | A store that is down then keeps back only the files. The removal still isn't finished until both are done |
| 5 | The outside list holds ids and dates only; what must be kept is worked out again when it is applied | The restored payments say it, so the list needs no more |
| 5 | Stored files' names that hold the buyer's name are cleaned, on every file, import and import reference they are in | A file is often called "receipt-amaka.jpg". All the words of the name must match, so another buyer's file isn't touched |
| 5 | A sale's and a payment's import reference (file, sheet and row) stays | It is part of the money record. The file's name in it is cleaned when it holds the buyer's name |
| 5 | Kept answers of the last 48 hours are found by what was asked too, not only by the answer | The answer to a note holds the note and no id of the buyer. The test found it |
| 5 | A removal that a later payment starts again goes through every step again | See "a payment can still be recorded" above |
| 6 | One more index: `buyers {organizationId, deletedAt}`, hidden buyers only | "Removed buyers" lists those hidden earlier. Without it, that page would read every buyer |
| 6 | A locked record's photos open for 15 minutes, only for the person who gave the reason | A photo has its own address. The opening in the activity log is what allows it |
| 6 | The answer that holds a locked record is never kept for a save sent twice | It would keep the name for 48 hours outside the lock |
| 6 | Cancelling a removed buyer's only sale doesn't ask where the buyer goes | There is nobody to follow up |
| 6 | `GET /buyer-removals/gone` tells a phone which of its buyers are gone; asked only when the phone holds a name | No extra request for anyone else |
| 8 | The stage form stays in the page (A3, step 2) | It is 1.1 KB. A person would pay a tap's wait for it |
| 8 | Reading a receipt stays; only its words are its own file | Its scripts were 1.1 KB, its words 3 |
| 8 | The search field stays; its results come at the first letter (A3, step 4) | A field that isn't there yet can't be typed in |
| 8 | A shared part's own look that a screen may change (a button's height, an icon's size) is in the style sheet's components layer, not in its class list | Then the screen's class wins without merging, in every browser. The class test reads every joined list and found 238 clashes first |
| 8 | Caddy serves the built scripts itself, from an image built with the web app; everything else goes to the web server | Brotli at its strongest is slow, so it is done once, at build time |
| 8 | The proxy closes a quiet connection to a server after 3 seconds | Node closes its side after 5. A save sent just then would fail, and a save is never sent twice |
| 9 | "The scripts are asked for at the tap" is done by fetching the menu's screens ahead, More's too, once the connection is free (two at a time since slice 11, below) | Next.js has no list of a screen's scripts that a page could ask for. The chat screens aren't in the menu, but their data now comes with their page (C) |
| 9 | A phone set to save data fetches ahead only what is on the screen; Settings' pages are never fetched ahead | Its owner pays for every KB, and Settings is opened seldom |
| 11 | A file is fingerprinted once, outside the main thread; an upload goes into one buffer as it arrives; a private file is sent in pieces, with no ETag (F2, correction 9) | Measured in the built image: ten 20 MB chats saved at once held ordinary requests for 451 ms (95 of 100). The main thread was working out the same fingerprint three times and copying whole files. The file is still read whole from the store first, so a store that stops halfway gets "try again", never half a photo |
| 11 | The stack starts the API with `exec`, and a server that is stopping asks each visitor to close the connection | The new check of correction 10 failed: the shell kept the stop signal to itself, and then a visitor who kept asking held the server open until it was killed. Both faults are older than Phase 8 |
| 11 | The proxy removes its own `Via` line where it answers, not where it passes on | Caddy writes it afterwards; the check of correction 8 found it |
| 11 | The menu's screens are fetched ahead two at a time: Home and Buyers, Payments and Collections, then More's (B) | Slice 9 asked for the bar's four at once. Measured, a tap right after opening waited behind about 40 KB of their scripts: Home 1.58 s, against 1.30 before Phase 8. A fault was under it too: the wait kept listening after it had fired, so 1 screen, then 2, then 4 left together. One at a time was as fast at once, but left the last of the bar cold for about ten seconds |
| 11 | The wait between two fetches follows the connection: two and a half of its round trips, at most 1 second | On a good line one second each time would only be waiting |
