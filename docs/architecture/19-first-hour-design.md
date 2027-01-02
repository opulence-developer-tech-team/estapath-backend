**File:** `estapath-backend/docs/architecture/19-first-hour-design.md`

# 19. A new company's first hour (Phase 8.2)

Written 1 January 2027, before the build. **Approved by the owner on 1 January 2027 (`APPROVED: BUILD PHASE 8.2`), with answers to the three questions (G7) and eleven corrections, marked "correction 1" to "correction 11" where they apply.**

It takes the place of the outline in [18](18-ready-for-real-companies-design.md) (K). Spec: §13 row 8.2, §15 items 1, 8, 13 and 14, §2b. Drawings: [docs/design/8.2/](../design/8.2/README.md).

## 0. In fifteen lines

1. **Today a new company needs 4 min 34 s from sign-up to its first recorded payment** on a phone on slow 3G, with only 5 plots, by a script that never hesitates. Each plot is its own form, 12.5 s: 40 plots make it about 12 minutes, and 300 plots over an hour.
2. So the biggest change is small: **many plots at once**, as a range ("A-1 to A-30") or pasted from Excel. In setup, and on the normal Units screen. The price of many plots can be changed at once too (correction 7).
3. **Setup is four steps:** company (done by signing up), first estate, its plots, one payment plan. Each is saved when it is finished.
4. There is no second way of saving. Setup shows the normal forms and calls the normal routes.
5. A new Owner lands in setup, and can leave it at any time. Home then shows one tap back.
6. **A company that exists today never sees setup or the checklist.** Nothing is guessed: only a company made after the release has the mark.
7. **The checklist on Home** is worked out from real records, with one next step. **It stays first on Home until the first payment exists** (correction 9), then it is one line under the day's work.
8. The dashboard's own request and its budget of 14 stay as they are. The checklist is its own small read, and only new companies make it.
9. **A rep** gets up to four short cards, once, on any device. Only what they may do.
10. **Sign in with Google** goes through our server. No Google script on any page. We keep Google's id for the person, never match by email alone.
11. An Owner with a password joins Google by signing in with the password once.
12. **A stranger's unfinished sign-up is removed, never taken over.** Its password dies with it. A code alone no longer opens an account (correction 2), and no public page tells whether an email has one (correction 1).
13. The tagline goes on sign-in, sign-up, the title, and a link's preview with a picture.
14. **Your side:** one change to the Atlas role (one new collection) and four indexes, when I say; a Google project with two addresses.
15. The time is measured by the walkthrough at a person's typing speed. **The real proof is one real person at a desk.**

---

# A. Setting up a company

## A1. Today's first hour, counted

Measured on 1 January 2027 on the app of Part 8.1 (frontend `63e1bc0`), before any change: a brand-new company, a phone of 390 × 844, slow 3G (400 ms, 400 kb/s, as in our speed checks), typing at a person's speed (F1). In-memory API, built web app. Pictures of every screen: [today/](../design/8.2/today/).

| Step | Screens | Fields shown | Filled in | Time |
| --- | --- | --- | --- | --- |
| Sign up | 1 | 9 | 6 | 52.7 s |
| Type the emailed code (15 s of it to open the email) | 2 | 1 | 1 | 30.3 s |
| Add the estate | 3 | 7 | 3 | 36.3 s |
| Add 5 plots, one at a time | – | 5 each | 3 each | 63.2 s |
| Add a payment plan | 1 | 5 | 2 | 17.0 s |
| Add a buyer | 3 | 8 | 3 | 31.1 s |
| Record the sale | 3 | 6 | 1 | 23.3 s |
| Record the payment | 2 | 9 | 2 | 19.3 s |
| **Together** | **15** | | **33** | **274 s (4 min 34 s)** |

- **"Shown" is the fields on the screen; "filled in" is what the person had to touch.** The estate form shows 7 and insists only on the name; the script also gave the state and town.
- **Plots: 12.5 seconds each.** The form closes after every plot, so each one starts with "Add unit" again. **40 plots: about 8 minutes** (12.5 × 40; calculated from the 5, not done by hand).
- **The whole way with 40 plots: about 12 minutes. With 300: about 66 minutes, over the hour on typing alone.** Both are calculated.
- **Read these times with care.** The script knows where everything is. It never searches, doubts, reads a hint or makes a mistake. A real person does, and the dead ends below are where they lose the time. So the hour isn't in danger from typing an ordinary estate; it is in danger from **not knowing what comes next**, and from large estates.

**Dead ends and wrong turns found:**

| | What happens today | Picture |
| --- | --- | --- |
| 1 | **Home offers "Add a buyer" first,** then an estate. Somebody who follows it can't record a sale: there is no plot | `03-empty-dashboard` |
| 2 | **"Record a sale" without a plot** says "Add units, or mark one available, first." No button, no link | `dead-sale-without-estate` |
| 3 | **"Import" without an estate** is one red line, "Add an estate first". No title, no button | `dead-imports-new` |
| 4 | **"Record a payment" before any sale** works, but the money goes to "unmatched". A new person doesn't know why | `dead-payment-first` |
| 5 | **Estates are under More.** A new person is not told that is where to start | `03-empty-dashboard` |
| 6 | A new estate's first words are **"AI not active: 14 items missing"**, beside "Archive". Nothing says plots come next | `06-estate-page` |
| 7 | Home's three links vanish with the first buyer, even if there is still no estate | – |
| 8 | After the payment: "Waiting to be verified". Right, but the Owner isn't told they can confirm it there | `19-payment-recorded` |
| 9 | Nothing keeps words typed in a form if the phone closes the page | – |

**What the design does with them:** 1, 5 and 7 by setup and the checklist (A2, B). 2 and 3 get a button to the step that is missing. 4 gets one line: "Sold a plot? Record the sale first, then its payment", with a link. 6: with no plots yet, the estate page's first thing is "Add plots". 8 gets "You can confirm it now". 9 by A3.

## A2. The steps

Setup has its own address, `/setup`. The menu stays in place, and marks **Home** on a phone and on a desktop alike (correction 11): setup is the start of Home, and a phone has no Estates button to mark.

| Step | Why (shown in one line) | Asked | Left out, and where it went |
| --- | --- | --- | --- |
| 1. The company | – | **Nothing.** Signing up already asked: name, country, currency, time zone. Shown as done | Phone, address and registration number belong to receipts (recommended step) |
| 2. The first estate | "Plots, prices and buyers all belong to an estate." | Name; state; city | Area, address, map link and description fold behind "Add an address, map or description (optional)", here **and** on the normal form |
| 3. Its plots or houses | "A sale needs a plot with a price. Plots with the same size and price go in together." | Numbers, type, size, price | House details: afterwards, on each house |
| 4. One payment plan | "A sale uses it to work out what is due, and when." | One of two: a deposit then monthly, or everything at once | A fixed monthly amount stays behind "More choices" |

**Where the outline was wrong.** Its step 1 asked for the company's name, phone, address and time zone. Three of the four are asked at sign-up or not needed for a sale. Asking again would break your own rule.

After step 4: "Palm Grove Estate is ready", and the way to the first payment: **Add a buyer**, or **I have a sheet of buyers** (import).

**A step counts as done when it really exists:** an estate that isn't archived; a plot in it that isn't removed, whatever its status; an offered plan on it.

## A3. Saved after every step

- Each step's button saves through the normal route. Setup then **reads what exists and shows the first step that is missing.** Nothing says "you are at step 3"; so a closed app, a lost network, another phone or another browser all carry on at the right place.
- **Words typed in an unfinished step** are kept on that phone only, in the browser's storage, by person, company and step. They are cleared when the step is saved, on signing out, and after 7 days. They are an estate's name, plot numbers and prices: no buyer's details. On another phone that one step is empty: one unfinished step is the most that can be lost.
- **Network lost while saving:** as everywhere, "It may have gone through: tap the same button again." **Changed while building (slice 3):** the key isn't kept with the words. It isn't needed: an estate's name, a plot's number and a plan's name can each exist once, so a second save is refused by the database. Setup then reads the records again, says "This step is already saved", and shows the next one. The same path serves the other Owner who saved first.

## A4. No second way of saving

| Step | Form (one component, both places) | Route |
| --- | --- | --- |
| Estate | `EstateForm` | `POST /estates` |
| Plots | `ManyUnitsForm` (new), also behind "Add many" on the Units screen | `POST /units/many` (new) |
| Plan | `PaymentPlanForm`, with its two ready choices in both places | `POST /payment-plans` |

A test opens both places and compares the fields, so neither can gain one alone.

**Many plots at once** is new: 40 plots one at a time is eight minutes of the same three fields, and 300 breaks the hour. One group is: numbers, type, size, price. "Add plots at another price" adds a group.
- **Numbers** are read as a person writes them: `A-1 to A-30`, `1-20`, `A-31, A-35, B-2`. Before saving the screen says what it understood: "30 plots: A-1 to A-30, 500 m², ₦15,000,000 each".
- **Correction 8, the exact rules:**
  - Zeros are kept as typed: `A-01 to A-30` gives A-01, A-02 … A-30. The length of the first number decides.
  - Refused, each with its own sentence: a range across two letters (`A-1 to B-30`), one that runs backwards (`A-30 to A-1`), and a number that is in the list twice, in any letter case. The API refuses the last one too.
  - **`1-20` can be one plot (block 1, plot 20) or twenty.** We take it as twenty and say so: "Read as 20 plots, 1 to 20. **It is one plot called 1-20**", and the second sentence is a button. Pressed, it says the other way round, with the way back. `1 to 20` is never in doubt.
- **Paste from Excel:** rows of number, size and price, copied from any sheet. Each row is shown before saving, and a row that can't be read says why.
- **At most 500 in one save**, all or none, in one transaction. If a number is taken, nothing is saved and the answer names which ones.
- Each plot gets its own "added" line in the activity log, as today. The log's existing words don't change.

**The price of many plots (correction 7),** on the Units screen, behind "Change prices". Once 300 plots go in with one tap, one wrong zero would mean 300 edits.
- **Choose** all that can change, one group of the same price, or plots by hand. Type one new price. The screen says "30 plots: ₦15,000,000 becomes ₦16,500,000", one line for each old price. Save.
- **At most 500, all or none,** in one transaction. Which plots may change is the rule of the single edit: never a sold or allocated one.
- The browser sends each plot with the version it was looking at. If one was sold or changed by somebody else since, nothing is saved and the answer names it.
- Each plot gets its usual "changed" line in the log, with the old and the new price.
- **Nothing already agreed changes.** A sale keeps its own price. Tested: every balance, schedule and receipt is the same before and after.
- Only the price: no percentages, no planned dates, no other field.

## A5. Real companies differ

| The person… | What they see |
| --- | --- |
| **sells only outright** | Step 4's second choice, "Everything at once". It makes the plan "Outright": 100%, no instalments. One tap and save |
| **has an estate of 300 plots** | One or a few groups, or a paste. The same step, not a longer one |
| **has several estates** | Setup does one. Its last screen offers "Add another estate", which is the normal screen. We don't ask "how many estates?": the answer would change nothing |
| **keeps everything in Excel** | Step 3 has "Paste from Excel" for the plot list. After step 4, "I have a sheet of buyers" opens the import |
| **doesn't know a price yet** | The step says "Use the price you'd quote today. You can change it until the plot is sold." They can add only the plots they have prices for, or leave the step and look around. **A plot without a price stays impossible:** a sale, the AI's answers and the estate page all rely on it |

**Importing as a quicker way through a step: no.** The design said yes for step 3. **That was wrong, found while building slice 3:** the import refuses a plot the estate doesn't have yet when there is no plot to copy its type and size from ("Add one unit to the estate first"). Offering it in step 3 would have been a new dead end. So step 3 is typing or pasting, and the import is offered right after step 4 and beside the first payment.
- It brings each sale's own terms but makes no plan to offer a new buyer. So step 4 is still asked. It takes half a minute.
- It is the same import, with the same review. Nothing is saved without it.

## A6. Who is asked

| Who | What happens |
| --- | --- |
| **A company that exists at the release** | Never setup, never the checklist. It has no `setup` field, and nothing adds one |
| **A new company that has the four things** (a second Owner) | Until the first payment, `/setup` is the last screen, with the way to that payment. After it, `/setup` goes to Home |
| **A company the platform console makes** | The same as signing up: its Owner lands in setup after accepting |
| **The Owner who signs up** | Lands in setup. "Look around first" goes to Home, where the checklist's next step is one tap back. Every page works. **Guided back, never locked in, as you said.** Setup doesn't open by itself again |
| **A second Owner/Admin, before it is finished** | The same setup, at the same step: it belongs to the company. Signing in takes them to Home, with the checklist |
| **Two Owners in the same step at once** | The same estate name, plot number or plan name: the database lets one through, and the other sees "This is already saved" and the next step. Different names: two estates, and both are kept. Setup goes on with the older one. Nothing is lost, and nothing is doubled by a repeated tap |
| **A rep who joins before setup is finished** | Never setup. Today and the tour. Estates says "Your Owner is still setting up the estates" instead of an empty list |

## A7. Recommended steps

Offered in the checklist, in B's order. Each has "Skip for now". A skip is the company's, not one person's. A skipped step stays in the list, greyed, and is never offered as "next" again. **It sends no message and shows no badge.**

| Step | Reason shown | Done when |
| --- | --- | --- |
| First payment | "Collections and receipts start from it." | A payment exists, recorded or imported |
| Import buyers and payments | "Bring your sheet in, instead of typing it." | An import was saved |
| Invite sales reps | "Each rep gets their own sign-in and their own list." | A second person, or an invitation waiting |
| Property information for the AI | "The AI can't answer about this estate until it's done." | An active estate whose approved information has nothing missing (changed in slice 3: an approved version can still lack things, and then the AI can't be turned on, so "done" would be untrue) |
| Turn on the sales AI | "It drafts the follow-ups; your reps send them." **Shown only when the information is complete** (§15 item 13) | On for one estate |
| First campaign | "See which advert brings buyers who pay." **Suggested only after the sales AI** (item 14) | A campaign exists |
| Receipt details | "Your address, number and logo, on every receipt." | Address and registration number are filled in |
| Set a password | "So you can get in without Google." Only for a person who came by Google (D6) | That person has one |

**WhatsApp isn't shown,** anywhere, until Phase 9. That makes 11 steps with the required four, or 12 for a person who came by Google.

---

# B. The checklist on Home

- **What it shows:** how many are done, one "Next" with a button, the next three steps, and "Show all".
- **The first payment's button follows the records (correction 9).** No buyer: "Add a buyer". A buyer without a sale: "Record the sale", on that buyer. A sale without a payment: "Record the payment", on that sale. No sale can exist without a buyer, so there is always exactly one.
- **The order of "Next":** the four required steps; first payment; invite sales reps; property information; turn on the sales AI; first campaign; receipt details; set a password; importing. Importing is offered beside "first payment", so it comes as its own "next" only at the very end: otherwise a company that typed everything could never finish the list.
  - **Why payment first:** it is the aim of the hour, and until there is one, Collections, receipts and reminders are empty.
  - **Why the AI before campaigns:** §15 item 14.
- **Never ticked by hand.** Each read looks at the records.
- **Where it stands (correction 9).** Until the first payment exists, recorded or imported, it is the first thing on Home, in place of today's three links. **After that it is one line of 56 px, under "Needs attention",** so the day's work never moves. Open it with a tap. ~~Until the first sale:~~ that was just before the step the hour is about.
- **When it goes away.** When every step is done or skipped and the required four are done, it says "You're all set" once, with "Close". It also goes by itself 30 days after the sign-up, if the required four were done.
- **Opening a page never writes (correction 10).** `GET /setup` only works things out:
  - **"Close"** is a tap, so it may write: it saves `setup.finishedAt`, and the company never asks again.
  - **The 30 days are counted, not saved.** After them the checklist is finished when an estate, a plot and a plan **have each existed at some time**, archived and removed ones included: we never delete those records, so the answer can't turn back, and nothing has to be remembered.
  - If one of the three has never existed after 30 days, the checklist stays: that company still can't sell.
- **Hiding it** is each person's own. More (and the sidebar on a desktop) then shows "Setup checklist", which opens it on Home, with "Keep it on Home". After the 30 days the menu item may still be there, because only a read of the records knows they are over: it then says "Setting up is finished." While a required step is missing it can be folded to the one line, not hidden.
- **While there is nothing else on Home** the "Add buyer" button isn't shown (slice 4): the checklist's own button does the same, and the floating one covered "Hide".
- **If something is undone** (the only estate is archived), the step is open again while the checklist is there, because that is the truth. Once it is finished it does **not** come back: an established company that archives an estate isn't a new company. Estates says what is missing, and so does "Record a sale" (A1, 2).
- **Budget.** `GET /dashboard` stays at 14 round trips and isn't touched. The checklist is `GET /setup`, at most 12 reads, each through an index and limited to one record. (10 before correction 9: the button of the first payment has to know the waiting buyer and sale.) The web server asks for both at once, so the screen doesn't wait longer. Only companies with an unfinished `setup` ask. It is measured against the same limit, 6,200 ms.

**For a new developer:** [new-developer-checklist.md](../launch/new-developer-checklist.md), a page you send before they start: what to have ready, and the steps.

---

# C. The tour for an invited sales rep

Four cards on top of Today, drawn in [tour-phone](../design/8.2/tour-phone.webp).

| Card | Words | Shown to |
| --- | --- | --- |
| Today | "The buyers to call or message, most urgent first." | Every rep |
| A buyer | "Calls, visits and messages in one place. Write down what was said." | Every rep |
| A payment | "Record it with the receipt. Someone in the office checks it against the bank." | **Only a rep who may record payments** |
| The gate | "At the gate, tick each person who comes." | Every rep: any rep may be given a gate list |

- **Once per person, on any device:** accepting an invitation marks the tour as waiting; finishing it or "Skip" clears the mark on the server. A rep who is there today doesn't get it by surprise.
- **Again:** More, "Show me around". It follows the permissions of that moment.
- **If the tour's file can't be fetched**, a rep who didn't ask for it sees nothing wrong and is offered it next time. A rep who tapped "Show me around" is told, with "Try again".
- **Settled while building:** the mark goes with `PATCH /auth/me/first-steps`, `tourSeen: true`. It can only be cleared there, never set: only accepting an invitation sets it. Opening the tour from More is the address `/today?tour=show`.
- It never mentions setting up a company. An Owner never sees it. An invited Owner/Admin gets the checklist instead.
- Its words and drawings are a separate file, fetched after Today is shown, so Today isn't slower.

---

# D. Sign in with Google

Sources, all read 1 January 2027: Google's [OpenID Connect](https://developers.google.com/identity/openid-connect/openid-connect), its [settings document](https://accounts.google.com/.well-known/openid-configuration), [button rules](https://developers.google.com/identity/branding-guidelines), [OAuth policies](https://developers.google.com/identity/protocols/oauth2/policies), [who can use a test app](https://support.google.com/cloud/answer/15549945), [branding](https://support.google.com/cloud/answer/15549049), [clients](https://support.google.com/cloud/answer/15549257), [brand check](https://developers.google.com/identity/protocols/oauth2/production-readiness/brand-verification); and the internet standard for safe sign-in, [RFC 9700](https://www.rfc-editor.org/rfc/rfc9700.txt).

## D1. How it goes

1. The button asks our API: `POST /auth/google/start`. The API makes four random values, keeps them in the database for 10 minutes, sets one cookie and answers with Google's address.
2. The browser goes to Google. We ask for `openid email profile`: the name and the email only.
3. Google sends the browser back to **the API**: `GET /auth/google/return`.
4. The API checks everything (D3), asks Google's server for the signed token, and decides (D4).
5. It sends the browser to a page of our app: where the person was going if they are signed in, or else **the finishing page, `/google`**.

**The finishing page (correction 3).** It is always the same address with nothing after it, and it asks the API what to show: `GET /auth/google/pending`.
- The answer is which of a fixed list of pages to draw and, only when that page needs it, the email, what is missing from the name, and the inviting company. It is never stored by the browser (`Cache-Control: no-store`).
- **So no email, name or reason is ever in an address, in the history or in a log.** That holds for the sign-in form with a rep's email filled in, and for every refusal of D4: they are all drawn by this one page.
- Without a valid cookie it says "Start again from this browser".

- **No page asks Google for a script, a font or a picture.** The button follows Google's rules: white with a `#747775` line, `#1f1f1f` words, "Sign in with Google" or "Sign up with Google". The strict content policy needs no new address.
- **Wrong in the design, found while building slice 5:** it said the G would be our own drawing. [Google's rules](https://developers.google.com/identity/branding-guidelines) forbid that, and ask for its own font, Google Sans. So the G is cut from Google's own button file, unchanged, and the font is Google's, under its open licence, with only the letters of the two labels (2 KB). **Our own server sends both**, and only a page with the button loads them.
- **Where it is:** on sign-up first, above the form. On sign-in below the email, with "For Owners and Admins. Sales reps sign in with their email.", because most people who sign in are reps.
- **The start is a POST, not a link.** Our policy allows forms and calls to our own API only, and a POST carries our origin check, so another site can't start one.
- **Inside another app's browser** (a link opened in Instagram or Facebook) Google refuses to work. The button is then replaced by "To use Google, open this page in Chrome or Safari." Email and password work there.

## D2. The cookie, and where the person lands

| Value | Where | Why |
| --- | --- | --- |
| A random handle, 256 bits | The cookie `estapath_google`. The database keeps only its fingerprint | Ties the return to this browser |
| `state` | Database, and sent to Google | The return belongs to this start |
| `nonce` | Database, and sent to Google | The token belongs to this start |
| PKCE secret | Database; only its fingerprint (S256) goes to Google | A stolen code is useless |

- **The cookie:** `HttpOnly`, `Secure` in production, path `/api/v1/auth/google`, 10 minutes, **`SameSite=Lax`**. The return is an ordinary page opening that comes from Google's site. `Strict` would hold the cookie back and nobody could ever come back; `None` would send it with any site's requests. `Lax` sends it exactly here.
- **A person may take longer than 10 minutes (correction 3).** On the return the start is used up, its cookie is cleared, and a **new** handle is made: its own cookie, `estapath_google_finish`, `HttpOnly`, the same path, 30 minutes, with only its fingerprint in the database. The old handle opens nothing from then on.
- **Everything is checked again in the transaction that finishes (correction 3).** Between the return and the finish the email's account may have been verified, invited, deactivated or joined to somebody else. The finish decides from what is true at that moment, never from what the return saw. In row 9 only an account that is **still** unfinished then is removed; the removal names that condition in the same database step, and so does the daily clean-up of unfinished sign-ups. When something did change, the API answers 409 and the page reads what to show again.
- **The answer to finishing is lost:** the same finish sent again signs the person in, without a second company, but only while the session it made is still live. Once they have signed out, the old cookie opens nothing. Signing in another way, and signing out, clear it too, so the next person at a shared computer never finds it (slice 6).
- **Nobody can choose where the person lands.** The page asked for is checked when the sign-in *starts* (a path of our own app, the rules we have today, now in the API too), and kept in the database. The return reads `code`, `state`, `iss` and `error`, and nothing else from its address. **Test:** every trick address of today's list, at the start and on the return, ends on Home.
- **The start carries no `Idempotency-Key`:** it saves nothing of a company, like signing in. Pressed twice, the newest start counts.
- Google's answer never reaches a page: the code stays on the API's address, which answers with a move and `Referrer-Policy: no-referrer`. The request log already drops what follows "?".

## D3. Every check on the token

The code is exchanged from our server to Google's, over HTTPS, with our secret and the PKCE secret. Then:

| Check | Refused when |
| --- | --- |
| Signature | Not RS256, or not signed by one of Google's current keys (fetched from the address in its settings document, and kept as long as Google says) |
| `iss` | Not `https://accounts.google.com` or `accounts.google.com`. The `iss` on the return is checked too, when it is there |
| `aud`, and `azp` when it is there | Not our client id |
| `exp`, `iat` | Expired, or made more than 10 minutes ago; one minute allowed for clocks |
| `nonce` | Not the one of this start |
| `sub` | Missing, or longer than 255 |
| `email_verified` | Anything but `true` or the text `"true"` (correction 4). Google's page describes it as true or false, and its own example shows the text. `"false"`, `1`, `"TRUE"` or nothing at all are refused |

**Keys that change (correction 4).** Google changes its signing keys. A token signed with a key we don't know makes us fetch the keys again once, then it is refused. At most one such fetch a minute for the whole server, so made-up tokens can't make us flood Google.

**Names (correction 4).** Google says `name`, `given_name` and `family_name` are never guaranteed. Our first and last names are required, 60 letters at most. The finishing page asks only for the one that is missing or too long. We never cut a name or split one ourselves.

Our record of the start is used up before the exchange, in one database step, so two returns at once can't both pass. We keep `sub` and the email. **We don't ask for offline access and keep no Google token.** Checked with `jsonwebtoken`, which we have: no new package.

## D4. Every meeting of accounts

`sub` is looked up first. Only when nobody has it does the email matter.

| | Who comes back | What they see | What is saved | Test |
| --- | --- | --- | --- | --- |
| 1 | **A new person** | "One thing Google can't tell us": company name, country; currency and time zone in one line with "Change" | Company, and its Owner with `sub`, a verified email, no password. Signed in, into setup | D4-1 new person: two fields, no code by email; also with no name, one name, and a very long one (correction 4) |
| 2 | **An Owner with a password** | "You already have an Estapath account. Sign in with your password once; after that, Google opens it." "Forgot your password?" works there | After the right password: `sub` joined, a line in the activity log. Wrong: nothing, and it counts as a failed password | D4-2 not signed in before the password; joined after; wrong password joins nothing |
| 3 | **An Owner already joined** | Their Home, or the page they asked for | A session | D4-3 |
| 4 | **An email Google hasn't verified** | "Google hasn't confirmed this email yet. Confirm it with Google, or use your email and password here." | Nothing. **The same words whether or not the email has an account** | D4-4 |
| 5 | **A sales rep** | "Google is for Owners and Admins. Sign in with your email and password." | Nothing | D4-5 |
| 6a | **An Owner who becomes a rep** | The next time, row 5. Their password works, and the emailed code if they never had one | Changing the role takes `sub` off in the same transaction, with a log line | D4-6a |
| 6b | **A rep who becomes Owner** | Row 2: password once | As row 2. An old join never comes back by itself | D4-6b |
| 7a | **A deactivated person** | The words the password gives today | Nothing | D4-7a |
| 7b | **A suspended company** | The words the password gives today | Nothing | D4-7b |
| 8 | **Invited, not accepted yet** | "You have an invitation to join [company]. Open the link in that email." And below: "Create my own company instead", with **"You won't be able to use the invitation after that: one email has one account."** (correction 5) | Nothing, or row 1 if they choose it. The invitation's link stays the only way to accept. Opened after they chose their own company, the link says "This email already has its own Estapath account, so the invitation can't be used. Ask [company] to invite another email." | D4-8 both ways, and the link afterwards |
| 9 | **A stranger's unfinished sign-up with this email** | Row 1. They never see the stranger's company | **The unfinished company, its person, code and password are removed**, and a new company is made, in one transaction. **Only if it is still unfinished at that moment** (correction 3); verified meanwhile, it is row 2 | D4-9 also the race; the stranger's password gets "Email or password is incorrect", and their old code nothing |
| 10a | **Their Google email has changed** | Row 3: `sub` is the same | The Google email shown in Settings. **The Estapath email doesn't change** | D4-10a |
| 10b | **This Google account is joined to somebody else** (joining from Settings) | "This Google account already opens another Estapath account." | Nothing; the database allows one person per `sub` | D4-10b, also two at once |
| 10c | **The email's account is joined to a different Google account** | Row 2's page without joining: "This account opens with another Google account. Sign in with your password, then change it in Settings." | Nothing | D4-10c |
| 11a | **They say no at Google** | Sign-in, with "You didn't finish with Google. Try again, or use your email." | The start is used up | D4-11a |
| 11b | **Google is down or slow** | After 10 seconds: "Google isn't answering. Use your email and password, or try again." | Nothing | D4-11b down, slow, and a broken answer |
| 11e | **Google's answer fails a check** of D3, other than the email (added in slice 5) | "We couldn't check Google's answer. Try again, or use your email." | Nothing. Our log names the check, never a value | D3, one test for each check |
| 11c | **The return is used twice** (Back, refresh) | Signed in already: their Home. If not: "That sign-in was already used. Try again." | Nothing more | D4-11c, also two at once |
| 11d | **It comes back in another browser**, or after 10 minutes | "Start again from this browser." | Nothing | D4-11d |

**About row 9.** Today a sign-up left unfinished is kept for up to 24 hours before another person can take the email. A Google-verified person doesn't wait: Google has proved what the stranger never did. An account whose email **was** verified is never removed: that is row 2.

**A weakness of today, found while writing row 9.** It isn't about Google. A stranger signs up with your email. The code comes to you. If you type it in, thinking it is yours, the company is verified **with the stranger's password still on it.** Shown to work on 1 January 2027, in the test API: after the code, the stranger's password signed in. Fixed in slice 6, as D9.

**About "verified".** Google says it is the authority for Gmail and Workspace addresses. For another address it was verified when the Google account was made, and may have changed hands since. That is why an email alone never opens an account that exists (row 2). It can only start a new company.

## D5. Privacy, lockout, limits

- **Who learns that an email has an account?** Only somebody Google says owns that email (rows 2, 5, 7, 8). Anyone else gets row 4's words, or none.
- **Today's email pages do say it,** in five places. All are closed in slice 6 (D9, correction 1).
- **Lockout is apart.** Ten wrong passwords lock the password for that email for 15 minutes, as today; Google still works. Failed returns from Google count for the visitor's address only, and never touch the password's count. The password asked for in row 2 is a password try like any other.
- **Limits:** start, return and finish are under the same limit per visitor as signing in.
- **"Log out everywhere", deactivating a person and suspending a company** end every session, however it began. A start waiting at that moment is checked again when it returns.
- **Platform staff can't use Google.** Their sign-in page has no button, they are another kind of account in another collection, and the return only ever makes a company session. Test: a Google account with a platform admin's email opens nothing in the console.

## D6. Never the only way in

- **A person who came by Google already has a second way:** "Forgot your password?" sends a code to their email, and they choose a password. It works today without knowing an old one, and needs only the email.
- **So setting a password is a recommended step in the checklist, as you suggested.** It costs the first hour nothing.
- **In Settings, Security, "Sign in with Google":** shows which Google account is joined.
  - **Join:** asks for the password again, then goes to Google. Somebody at an unlocked phone can't join their own.
  - **Take off:** asks for the password. Without one there is no button, but "To take it off, set a password first", with the emailed code above it. So it can't leave an Owner with no way in.
  - Both write a line in the activity log: who, and when. Never the Google id.
- **An email each time (correction 5).** Joining Google, taking it off, and setting a first password each send a short email to the account's own address: what happened, when, and what to do if it wasn't you. No Google id in it.
- **From the phone's home screen (correction 5).** Estapath can be added to a home screen. Going to Google and back from there **isn't proved by our tests**. It is on the real-phone list of Part 8.3 ([18](18-ready-for-real-companies-design.md)).

## D7. Testing without a Google account

- **A test service inside our tests plays Google's part** ("the test Google service", always named so). It has its own keys, its own settings document and its own "choose an account" page. It makes real signed tokens, and every wrong one: wrong audience, wrong nonce, expired, bad signature, not verified, wrong issuer, no answer, slow answer.
- **Settings, by name only:** `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, and for tests `GOOGLE_TEST_SERVICE_URL`.
- **Production refuses to start if `GOOGLE_TEST_SERVICE_URL` is set.** The one exception is the one we already have for the fake AI and logged emails: a production-mode run on `http://localhost`, which is our own walkthrough. Any real address is refused.
- **That exception asks for more (correction 6).** `APP_URL` falls back to `http://localhost:3000` when nobody sets it, so a real server that forgot it would have counted as local. Now, in production mode: **no start without both `APP_URL` and `API_URL`**, and "local" means **both** are on localhost. The fake AI and the logged emails are protected by the same rule. The production-mode stack on this Mac gets both from its own compose file, never from `.env`.
- **The button shows only when both Google settings are there.** One without the other refuses to start.

## D8. What you do at Google

**You were right: testing on your Mac needs no domain and no privacy page.** Google asks for them only when the app is "In production". For an app that asks only for name and email, people don't even have to be on the list of test users, and their sign-in doesn't end after 7 days ([Google](https://support.google.com/cloud/answer/15549945)).

**(1) On your Mac, about 15 minutes, after the build:**
1. [console.cloud.google.com](https://console.cloud.google.com) → new project, "Estapath test". No card is needed.
2. **Google Auth Platform** → **Branding**: app name "Estapath test", your support email, your contact email. Leave the logo and links empty.
3. **Audience**: "External". Leave it at "Testing".
4. **Data access**: `openid`, `email`, `profile`. Nothing else.
5. **Clients** → new client → "Web application". Under **Authorized redirect URIs**, exactly: `http://localhost:4000/api/v1/auth/google/return`. Leave "JavaScript origins" empty.
6. Put the id and the secret in the backend's `.env`, as `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`. Never send them to me.
7. Restart, press the button, and go through the short list I give you.

**(2) In production, in Part 8.3:** a **separate project** (Google advises it).
1. First the domain and the website with its privacy page and terms (18 §M, 2 and 4): Google requires them here, and a home page that isn't just a sign-in page.
2. Prove the domain is yours in Search Console, with the same Google account.
3. Branding: "Estapath", the logo (square, 120 × 120, under 1 MB), home page, privacy, terms, the domain.
4. Client with `https://api.[your domain]/api/v1/auth/google/return`.
5. Publish, and ask for the brand check: minutes, or 2 to 3 working days if a person looks. Until it passes, Google shows the domain instead of our name. **Press "Publish branding" within 7 days of the result.**

Your check with the real Google doesn't hold this part's approval. Until then it is listed as not proved.

## D9. Who learns what, and whose password works (corrections 1 and 2, slice 6)

**The rule.** A person who hasn't proved that the email is theirs gets the same status, the same words and the same data in every case, in about the same time. The owner of the inbox learns the truth from the email.

**Five places tell today.** The reviewer found the second, third and fourth; the fifth was found while writing this.

| Route | Today | After |
| --- | --- | --- |
| `sign-up` | 409 "An account with this email already exists" | Always 201, "Check your email. We sent a message to [email]." |
| `verify-email`, wrong code | Three different sentences | Always 400, "That code didn't work. A code lasts 10 minutes and allows 5 tries. Use the newest email, or ask for a new code." |
| `resend-otp` | 429 "Please wait 30 seconds" for an unfinished sign-up only | Always 200, "If this email is waiting for a code, a new one is on its way.", and 30 seconds on the button. Asked too soon, nothing is sent, and the answer is the same |
| `reset-password`, wrong code | Two different sentences | The sentence of `verify-email` |
| `login`, **with the password just typed at sign-up** | "Please verify your email" if the email was free, "incorrect" if it had an account. So sign-up followed by sign-in tells | The same "Please verify your email" both times (below) |

**What each person gets by email after a sign-up:**

| The email has | The email says |
| --- | --- |
| No account, or an unfinished one | The code |
| A verified account | "You already have an Estapath account." Sign in, or choose a new password. If it wasn't you, nothing has changed |
| A deactivated one | The same start, and that the account was turned off: ask the company's Owner |

All of them are under today's limits: one in 30 seconds, and ten requests in 15 minutes for one email, whatever the email has. Asking for a new code sends the same message again, but only after such a sign-up: nobody can make us write to an owner by asking for codes alone.

**Signing up with an email whose sign-up is unfinished.** Today: 409 for 24 hours. After: **the newest sign-up takes the place of the unfinished one at once.** (Several in the same moment are saved one after another, each trying again. If one still isn't after 6 tries, its answer is the same as the others': the sign-up that was saved has its code in the inbox, and whoever opens the inbox can choose the password.) The old company, person and password are removed, as row 9 does.
- It is what a person who starts again expects: what they typed last is what counts.
- If a code was sent less than 30 seconds ago, no second email goes out, and that code works for the new sign-up.
- A stranger can do this to you too, before you type your code. They gain nothing: your browser is then not the one that signed up last, so you are asked for a password, and you end with one you chose.
- **So in every order of events, whoever owns the inbox ends with a password they chose.**

**An invitation and an unfinished sign-up with the same email (added 2 January 2027, found by the owner's reviewer).** An unfinished sign-up is no account, but it blocked invitations both ways: the link answered "This email already has its own Estapath account", and an Owner couldn't invite the email at all. Both were untrue, for up to 7 days, and a stranger could start it again. Now whoever opens the inbox wins here too:

| What happens | What the rule is |
| --- | --- |
| An Owner, or our staff making a company, invites an email whose only account is an unfinished sign-up | The invitation is sent. **Inviting removes nothing** |
| The link is opened | Its page, as for anybody |
| It is accepted | The unfinished person, their company, password and code are removed, and the person is made in the inviting company, **in one transaction**, by the same guarded removal as row 9. The old password gets "Email or password is incorrect", and the old code nothing |
| The sign-up was verified a moment before | It stays, and the link says the sentence of row 8 |
| Somebody signs up with the email again in the same moment | Accepting is tried once more, and removes that one too |
| A finished account of any kind, deactivated too | 409, as before |

Tests: `inviteUnfinished.test.ts`; walkthrough scenario 114.

**Whose password works (correction 2).** The code proves the inbox. It doesn't prove who chose the password. So the email is verified only when the code comes with one of these:

| Proof | How the API knows |
| --- | --- |
| The browser that signed up last | A cookie, `estapath_sign_up`: `HttpOnly`, path `/api/v1/auth`, 7 days. Its value can't be guessed; the database has only its fingerprint. Signing in with the right password to an unfinished account gives that browser the cookie too |
| The password that was chosen | Typed with the code. A wrong one counts towards the same lockout as signing in |
| A new password | "I didn't choose one": typed with the code. The old password ends, and so does the other browser's cookie |

- **In any other browser the right code alone** doesn't verify, makes no session and isn't used up: it isn't counted as one of the five tries. The answer asks for the password and shows the company's name, because the inbox is proved by then.
- **The same after a lost answer.** The same code sent again within 10 minutes signs in only with one of the proofs. Today the code alone did.
- **The cookie's value is made from the sign-up's own `Idempotency-Key`,** mixed with the server's secret, not drawn by chance at each request. So a sign-up sent again because its answer was lost gives the browser the same proof. A chance value would turn an honest person on a bad line into a stranger.
- **The real person:** signs up on a phone, types the code on a laptop, gives their own password, and is in. Tested.

**Sign-in after a sign-up that changed nothing.** When the email has a verified account, the password typed at that sign-up is kept for 7 days, as a slow hash like any password. It never opens anything: signing in with it only gets "Please verify your email", as an unfinished account would, and the owner gets their message again. It goes when it is 7 days old, or when the password changes. It is hashed with the account's own salt, so signing in still costs one slow hash, whoever asks.

**A hole in this design, closed while building it (slice 6).** A right password starts the count of wrong ones again. If the password kept from a sign-up did that too, a stranger could sign up with your email, and then guess your real password for ever: nine guesses, their own password, nine more. So the answer "Please verify your email" never starts the count again, whoever gets it. Test: nine wrong, theirs, then locked.

**After the security review (1 January 2027, before the walkthrough passes).** It found three real faults in this section, and three small ones beside it. Each has a test in `tests/api/guesses.test.ts` that failed first.

| Found | Now |
| --- | --- |
| **Day 7 told.** An unfinished sign-up answered until the daily clean-up ran; the password kept on an account stopped at exactly 7 days. In the hours between, signing in with it told whether the email had an account | Both stop at the same moment. An unfinished sign-up 7 days old can't be signed in to, whether or not the clean-up has run |
| **Signing in to get a code wasn't counted** as a request for one. So it gave five new tries every 30 seconds without end, and could send an owner an email every 30 seconds for 7 days. Correction 1 doesn't allow that | It counts towards the ten in 15 minutes. Past that, nothing is sent and the answer stays the same |
| **New codes gave new tries for ever**, for a sign-up and for a reset (the reset since Phase 1): about 3,700 guesses a day at one account, one chance in 270 | **30 wrong codes for one email in a day lock its codes for 24 hours,** over every code sent. Counted by email, whether or not it has an account. Signing in with a password or Google isn't touched. A guesser now has 30 chances in a million a day |
| Taking Google off left everybody signed in who came by it, a stranger too | The other devices are signed out. This one stays |
| The page of an unfinished Google sign-in stayed on a shared computer after the code, an accepted invitation or "sign out everywhere" | It goes each time |
| The database's own message for a duplicate, which holds the value, could reach the log | The log names the field only |

**What the day's lock costs.** Somebody who wants to annoy can lock an email's codes for a day by sending 30 wrong ones. They could already hold "Forgot password?" shut, by asking ten times every 15 minutes. The person can still sign in. Thirty and not twenty, because an existing test sends 20 at once and then expects a new code to work, and it stays as it was.

**What the page says.** "We sent a message to [email]. Type the 6-digit code in it." and, under the box, "No code in the message? It says what to do instead." Both are true for everybody.

**The seconds are always 30.** What is left of the wait would tell too, so sign-up, sign-in and a new code all answer with the full 30.

**Still told, on purpose.** An Owner who invites an email that has an account is told so (409), because an invitation that can never be accepted helps nobody. They are signed in, and the invitation is in their company's activity log. It isn't one of the public routes of correction 1.

**Time.** Every path does one slow hash. What is left (writing a company takes longer than writing nothing) is hidden by a smallest answer time: 1 second for sign-up, 0.4 for the others, asking for a reset code and the "Please verify your email" of signing in too. Nobody waits longer for it on a phone's network than they would notice.

**Tests.** One goes through every public sign-in route with every kind of account (none, unfinished, verified, invited, deactivated, joined to Google without a password) and compares status, words, data, headers and time. It fails on today's code. Another follows sequences: sign up, then sign in; five wrong codes; twice in 30 seconds.

**Existing tests that expect the old words:**

| Test | What changes |
| --- | --- |
| `tests/api/auth.test.ts`, "rejects a second sign-up with the same email" | 201, and the account is unchanged; its owner gets the message |
| `tests/api/auth.test.ts`, the code tests (wrong, expired, five tries) | One sentence in place of three; still refused, still counted |
| `tests/api/unverified.test.ts`, lines 42 and 73 (409 before 24 hours) | 201, and the newest sign-up counts. Everything it checks about what is removed stays |
| `tests/api/writeRepeats.test.ts`, "a wrong code after verifying still says 'already verified'" | The one sentence; still signs nobody in |
| `tests/api/writeRepeats.test.ts`, "verifying the email again with the same code soon after" (not foreseen here) | The second browser now has the cookie of the one that signed up. Without it, the code alone isn't enough any more |
| `tests/api/auth.test.ts`, "limits code resends to one every 30 seconds" (this table said `throttle.test.ts`, which needed no change) | 200 in place of 429, and it counts the emails: one |
| Walkthrough Phase 1: wrong code, lockout, the taken email | The new sentences |

The final list, with what each one proved before and after, goes in the report.

---

# E. The tagline

**"The AI sales and collections assistant for property developers."** 63 characters.

| Where | Today | After |
| --- | --- | --- |
| Sign-in and sign-up | Not there | Under the logo; large on the desktop's green side |
| Page title | "Sign in \| Estapath" | The same on inside pages; the home address: "Estapath: the AI sales and collections assistant for property developers" |
| Description, and the installed app's | "The AI sales assistant for property developers." | The tagline |
| A shared link | Title and description, no picture | `og:title`, `og:description`, `og:url`, `og:image` |
| READMEs | The frontend's: not there. The backend has none | Both; the backend gets a short one |
| `PROJECT_SPEC.md` §1 | "An AI sales assistant…" | Starts with the tagline |

**A link in WhatsApp**, [before and after](../design/8.2/link-in-whatsapp.webp). [WhatsApp's rules](https://developers.facebook.com/documentation/business-messaging/whatsapp/link-previews/) (read 1 January 2027): a picture under 600 KB, at least 300 px wide, a full address; a title without the brand; about 80 characters of description. Ours is 1200 × 630 and 20 KB. The drawing is ours: what WhatsApp really shows needs a public address, so it is checked in 8.3.

**Search engines stay out:** the app keeps its "noindex". Only sign-in and sign-up get a preview. A signed-in page shared by accident shows the general one and never a name.

---

# F. "Under 1 hour", measured

## F1. The walkthrough

- It does every step by hand as a new company, from opening sign-up to "payment recorded": phone, slow 3G, **44 plots at three prices**, one plan, one buyer, one sale, one payment. Each step's time comes from the results file.
- **Typing: 400 ms a letter,** which is 30 words a minute. A study of 37,370 people measured 36 on phones ([Aalto University](https://userinterfaces.aalto.fi/typing37k/), read 1 January 2027); they were mostly young and copying easy sentences, so we go slower. **Plus** 1.35 seconds to find each field or button (the usual figure for getting ready to act), 3 seconds to look at each new screen, and 15 seconds to open the email with the code.
- **The same figures were used for A1,** so before and after can be compared.
- **Pass: under 1 hour,** set by you. I expect about 5 minutes, because the script never has to look anything up. That is why it isn't the proof.
- **Measured on 2 January 2027:** 3 min 52 s on a phone on slow 3G and 3 min 34 s on a desktop, 27 fields ([step by step](../qa/phase-8b-walkthrough.md)).

## F2. In the app

**Existing records are enough; nothing new is stored.**

| Moment | Read from |
| --- | --- |
| Signed up | The company's own date |
| Each required step | The activity log's first "estate added", "plot added", "plan added" |
| First payment | The log's first "payment recorded". Imported payments count apart |

In the platform console, a company's row opens "First hour": four times and the minutes between them. Only companies made after the release; looked for in their first 30 days, so the read stays small. **No names, no amounts:** dates only. Platform staff only.

**Settled while building:**

- **A company our staff made** starts when its owner accepts the invitation: the days an email waits aren't their first hour. Until then there is no start.
- **Opened from the company's name** in the console, by support staff too: they only look. A company from before the release has nothing to open, and the API answers 404 with a sentence.
- **Three reads of the activity log, side by side**, through its own scope rule, which allows no aggregate: the plots, the payments, and the lines there are few of. With signing in (two) and the company, 6 round trips.
- **An import that brought no payments** isn't counted as imported payments.
- What isn't there says "Not yet", or "Not in the first 30 days" once they are over.

It starts when the sign-up form is sent, so the minute or two of filling it in isn't in it. The walkthrough's time includes it.

## F3. The real proof

One real person at a desk, timed by you: [timing-one-real-person.md](../launch/timing-one-real-person.md), one page: what to give them, what not to say, what to write down.

---

# G. The rest

## G1. Data

| Where | New | Note |
| --- | --- | --- |
| `organizations` | `setup { startedAt, skipped[], finishedAt }` | Only on companies made after the release |
| `users` | `googleSub`, `googleEmail`, `googleJoinedAt`; `tourWaiting`; `checklistHiddenAt` | `googleSub` is never sent to a browser and never logged |
| `users` | `signUpBrowserHash`; `signUpAgain { passwordHash, browserHash, at }`; `accountNoticeSentAt` | Corrections 1 and 2 (D9). None is ever sent to a browser |
| `users` | `passwordHash` no longer required | A person without one gets the same "Email or password is incorrect", in the same time |
| **`googlesignins`** (new collection) | Fingerprint of the handle, `state`, `nonce`, PKCE secret, what it is for, the page asked for, `usedAt`, `expiresAt`; after the return, the proved `sub`, email and name while the person finishes. Slice 6 adds who is joining from Settings and from which session, and who a finish signed in and with which session, so a lost answer can be given again | Never an organisation's record: it exists before one is known. Gone after 10 minutes, 30 when the person is finishing |

**The corrections add fields, but no collection and no index:** the counts below stay as they were.

**Indexes, four new: 156 becomes 160.**

| Index | For |
| --- | --- |
| `users { googleSub }`, unique, only where there is one | One person per Google account |
| `googlesignins { handleHash }`, unique | The return |
| `googlesignins { expiresAt }`, expires by itself | Cleaning up |
| `invitations { email }`, waiting ones only | Row 8, without reading every invitation |

**The Atlas role: one new line.** `googlesignins`: find, insert, update. Never remove: MongoDB clears it. **46 / 46 / 33 / 8 becomes 47 / 47 / 34 / 8.** These are the design's counts; I give you the final ones read from the code.

**When: not now.** When slice 5 is pushed I give you the exact line and `npm run db:sync-indexes`. Only the Atlas check waits for them. Until both are done, leave the Google settings out there, and the button doesn't show.

**What a deploy does to existing companies: nothing.** No migration. They have no `setup`, so no setup and no checklist. Reps who are there get no tour by itself. Passwords work as before.

## G2. Safety

Every create route needs an `Idempotency-Key`. Every signed-in route is tested for another company's records and for a rep.

| Route | Who | Limits | Most round trips |
| --- | --- | --- | --- |
| `GET /setup` | Owner/Admin | Writes nothing (correction 10) | 12 (was 10, correction 9); 13 for somebody who came by Google, who may need the step "Set a password" |
| `PATCH /setup` (skip, un-skip, close) | Owner/Admin | Known steps only; a required step can't be skipped | 3 |
| `POST /units/many` | Owner/Admin | 1 to 500 plots, sent as one list (the 10 groups are only on the screen); the estate must be active | 8, for 1 or 500 (measured; the design said 9) |
| `PATCH /units/prices` (correction 7) | Owner/Admin | 1 to 500 plots of one estate; one price; each with the version seen | 8, for 1 or 500 |
| `PATCH /auth/me/first-steps` (tour seen, checklist hidden) | Yourself only | Two known switches | 2 |
| `GET /platform-admin/organizations/:id/first-hour` | Platform staff | Dates only | 6 |
| `GET /auth/google` (added in slice 5) | Anyone. Says only whether the button is offered; the web server keeps the answer a minute, so sign-in never waits for it | The general limit | 0 |
| `POST /auth/google/start` | Anyone | The sign-in limit | 1 |
| `POST /auth/google/join` (slice 6) | Signed-in Owner, with the password. Its own route: one route for a stranger and for a signed-in person was a risk for nothing | The sign-in limit; 10 wrong passwords lock | 4 |
| `GET /auth/google/return` | Anyone, with the cookie | The sign-in limit | 6 signed in, 4 to a page, 5 when joining |
| `GET /auth/google/pending` (correction 3) | The same browser | The sign-in limit; never kept by the browser | 1 |
| `POST /auth/google/finish` (new company, or password once) | The same browser | The sign-in limit; 10 wrong passwords lock | 12 a new company, 13 the password once (the design said 10: it forgot the two of the `Idempotency-Key`, and who the person is now is read before the transaction and again in it) |
| `POST /auth/google/take-off` (the design said `DELETE /auth/google`; some proxies drop what a DELETE carries, and the password would be lost) | Signed-in Owner, with the password | 10 wrong passwords lock | 7 (6 before the security review: the other devices are signed out) |
| `GET /auth/me/ways-in` (slice 6): a password or not, and which Google email | Yourself only | – | 2 |
| `POST /auth/password` (the first one, by emailed code) | Signed-in person without one | 5 tries a code, 30 wrong codes a day | 7 (6 before the security review: is the email locked by wrong codes?) |

**Changed by corrections 1 and 2:** `POST /auth/sign-up`, `verify-email`, `resend-otp`, `login` and `reset-password`. **Building them raised no budget; the security review raised one:** a new sign-up is still 9 and signing in 5, and the code from the browser that signed up went from 6 to 7 (is the email locked by wrong codes? read beside the code, so it adds no wait). Every other case has its first written budget in `tests/api/roundTrips.test.ts`, from 3 (a wrong password) to 15 (a sign-up that replaces an unfinished one).

`GET /dashboard` stays 14, `GET /dashboard (rep)` 25, `GET /auth/me` 1. No budget goes up, and no read may scan a collection.

**No token, code, `sub` or answer from Google** in a log, in the browser's storage or in a message. One test looks for all of them after every row of D4.

## G3. Speed

| Screen | Content | "Usable" limit (new) |
| --- | --- | --- |
| Each setup step; Home with the checklist; Today under the tour | Within 2.5 s on every run | **6,200 ms**, the same as Home's today |
| Sign in, sign up | Within 2.5 s on every run | The figure before, measured first in slice 1, plus 300 ms for this Mac's noise |

Setup's first step is server-first, like the other screens. **No existing limit goes up.** Sign-in is measured before and after in three phone runs; the button adds its words and the G, about 1 KB.

**As built (2 January 2027).** Times on a phone on slow 3G, by the page's own clock:

| Screen | Before Part 8.2 | First build | Now | Limit |
| --- | --- | --- | --- | --- |
| Sign in, usable | 5,183 ms | 5,441 ms | 5,349 ms | 5,500 ms |
| Sign up, usable | 5,638 ms | 5,903 ms | 5,866 ms | 6,000 ms |

- **The speed check failed, and found a real fault.** React asks for an ordinary picture before the scripts, and Google's G was 7 KB: about 260 ms on both pages. It now loads after the layout, from a lossless copy of 3.8 KB, pixel for pixel the same. What is left, about 200 ms, is the button: its picture, its font and its words, 10 KB and not the 1 KB guessed above.
- **The check itself was not exact.** Playwright looks about every half second, so the same build gave 5,390 or 5,880 ms by chance. The moment is now noted by the page. **The limits went down**, by the same rule (the time before, plus 300): from 5,800 and 6,200 to 5,500 and 6,000.
- **The other new screens**, medians of three runs, limit 6,200 ms: Setup 5,730; Home with the checklist 5,935; finishing with Google 6,184, which is close to it; Today under the tour 5,825. The tour comes after Today by design: its first button works at 6,304 ms.
- Setup is measured at its first step. The other steps are the same page.

## G4. The rules and their tests

| Rule | Proved by |
| --- | --- |
| Setup shows the first missing step, from records | API: each of the 8 mixes of estate, plots, plan. Browser: stop halfway, carry on in another browser |
| Existing companies see nothing new | API: a company without `setup`. Walkthrough: the demo company |
| Setup and the normal screens have the same fields | Browser: both opened and compared |
| Many plots: all or none, never twice | API: a taken number among 500; the same key twice; two Owners at once; a failure halfway |
| What was typed is understood | Unit: ranges, lists, pasted rows, 40 ways to write them, and nonsense |
| Two Owners at once | API: estate, plots, plan. Browser: the second sees the next step |
| The checklist is the truth | API: each step done, undone, skipped. Browser: archive the only estate |
| A busy company's work doesn't move | Browser: the top of "Needs attention" is at the same height with and without the checklist |
| The tour: once, on any device, by permission | API and browser: two browsers; with and without the payment permission |
| Every row of D4 | One test each, named as in the table; walkthrough: new, joined, refused, said no |
| Every wrong token | API, one each (D7) |
| Nobody chooses the landing page | API and browser (D2) |
| Nobody learns that an email has an account | API: every public route, every kind of account, compared (D9) |
| The code alone opens nothing | API: another browser, the same code again, a wrong password, a new one. Browser: phone, then laptop |
| The price of many plots | API: one sold or changed meanwhile, two at once, 500; balances, schedules and receipts the same before and after |
| The first payment's button | API and browser: no buyer, a buyer, a sale |
| Production needs its addresses | Unit: without `APP_URL`, without `API_URL`, one on localhost and one not (correction 6) |
| No Google script | Browser: every address asked for on sign-in is our own |
| The first hour's times | API against records made by hand |

**Existing tests that must change, and why.** All of them sign up a new company, which now lands in setup instead of Home. None is weakened: each expects the new page, then goes on as before.

| Test | What changes |
| --- | --- |
| `e2e/auth.spec.ts`, "a developer signs up…" | Lands in setup; then Home by "Look around first" |
| `e2e/activity.spec.ts`, its helper `newOwner` (3 tests) | The same |
| `e2e/slowWrites.spec.ts`, "sign-up and verification that answered late" | The same |
| `e2e/security.spec.ts`, "what people type in every text field…" | The same; setup's fields join the list it tries |
| `e2e/design/screens.spec.ts`, the empty dashboard | Shows the checklist in place of "Your dashboard fills in as buyers arrive" |
| `e2e/design/auth.spec.ts` | Only its pictures |
| Walkthrough Phase 1, sign-up; its company made in the console | Lands in setup |
| Walkthrough `office.ts`, `newCompany` (phases 7 and 7b) | One step: "Look around first" |
| `tests/api/auth.test.ts`, `unverified.test.ts`, `throttle.test.ts`, `writeRepeats.test.ts` | The list in D9 |
| `tests/api/roundTrips.test.ts` | Expected to pass unchanged |
| `tests/api/dbPrivileges.test.ts`, the schema tests | One collection more |

"A user resets a forgotten password" signs up too but never reaches Home that way: unchanged.

## G5. The slices, in build order

Each is the API with its tests, then the screen, then end to end, pushed before the next.

| | Slice | Why here |
| --- | --- | --- |
| 1 | The tagline, the link preview, both READMEs; sign-in measured before | Small, and the "before" must come first |
| 2 | Many plots at once, on the Units screen, with the number rules (correction 8); the price of many plots (correction 7); the folded estate form; the two ready plans | The biggest gain, useful by itself |
| 3 | Setup: `GET /setup`, its four steps, kept words, the dead ends of A1 | Uses slice 2's forms |
| 4 | The checklist on Home; skip, hide, finish | Uses slice 3's read |
| 5 | The production addresses (correction 6). Google: the test service, start, return, every check, rows 3 to 7 and 11; a new person and an Owner with a password see a page without its form until slice 6. **Then the role line and index command go to you** | The risky part, alone |
| 6 | Google: rows 1, 2, 8, 9, 10; Settings; the first password; then D9: nobody learns who has an account, and whose password works (corrections 1 and 2) | Uses slice 5 |
| 7 | The rep's tour | On its own |
| 8 | The first hour in the platform console | Reads what 3 and 4 make |
| 9 | The walkthrough, then the whole of 2B | |

## G6. Decisions made here

| | Decision | Reason |
| --- | --- | --- |
| 1 | The company step is already done by signing up | Never ask twice |
| 2 | Many plots at once is a new route, not the import | The import is for sold plots, and needs a review a price list doesn't |
| 3 | A plot without a price stays impossible | Sales, the AI and the estate page rely on it |
| 4 | Signing in later goes to Home, not back into setup | Guided, not locked in; Home has the way back |
| 5 | The checklist is its own read | Home's budget isn't touched, and old companies pay nothing |
| 6 | Once finished, the checklist doesn't come back | It is for a new company |
| 7 | Skips belong to the company, hiding to the person | Two Owners needn't both skip; one may want it gone |
| 8 | Starts are kept in the database, not only in a cookie | One use, even with two returns at once |
| 9 | Losing the Owner role takes Google off | Being made Owner again must not quietly open an old door |
| 10 | An invitation is accepted only by its link | One way, already tested |
| 11 | "Confirm password" stays on sign-up | Taking it away isn't needed for the hour, and would change a dozen tests |
| 12 | The sign-up form keeps showing currency and time zone | They are filled in already and cost nothing; currency can't change after the first sale |

## G7. The questions, answered by the owner (1 January 2027)

| | Question | Answer |
| --- | --- | --- |
| 1 | Should sign-up stop telling whether an email has an account? | **Yes, in slice 6, with correction 1** (D9) |
| 2 | Changing the price of many plots at once? | **Yes, in this part, kept small** (correction 7, A4) |
| 3 | Who is the real person to time? | **Somebody in a developer's office who has never seen Estapath.** The owner finds them before launch. It doesn't hold this part |

Two points of the prompt stand as this design changed them: the company step is done by signing up, and the test Google service may run in production mode on localhost only (correction 6).

## G8. The corrections, and where each is

| | About | Where |
| --- | --- | --- |
| 1 | Nobody learns that an email has an account | D9, D5 |
| 2 | A code alone opens nothing | D9 |
| 3 | The finishing page; its own handle; checked again at the end | D1, D2, D4 row 9, G2 |
| 4 | What Google may send: names, "true" as text, new keys | D3, D4 row 1 |
| 5 | The invitation that can't be used; emails; the home screen | D4 row 8, D6 |
| 6 | Production's localhost exception | D7 |
| 7 | The price of many plots | A4, G2 |
| 8 | Plot numbers | A4 |
| 9 | The checklist stays first until the first payment | B |
| 10 | Opening a page never writes | B |
| 11 | The same menu mark on both; "Plan about an hour" | A2, [new-developer-checklist.md](../launch/new-developer-checklist.md) |
