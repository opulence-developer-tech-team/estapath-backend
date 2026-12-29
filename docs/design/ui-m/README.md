**File: `docs/design/ui-m/README.md`**

# UI-M: a Material-inspired layout pass

UI-M changes how Estapath is laid out and how it behaves on screen. It does not change what the app does:

- no API, permission, money rule or audit entry changed;
- the brand is kept: the colour tokens and rules in [../p3-ui/README.md](../p3-ui/README.md), Inter, the logo, and violet only for AI;
- no Google logo, Google colour set or Roboto. The sign-in page is the Estapath sign-in, unchanged apart from spacing.

**Status:** Part 1 (five screens) was approved on 6 December 2026. Part 2 is built and checked, waiting for review. It rolls UI-M out to every screen: the signed-in shell, the staff console and the auth pages all carry `data-ui-m`, and the `uim:` Tailwind variant styles shared components inside them. Part 2 also adds card descriptions, placeholders, the split-screen auth pages, the new logo ([../logo/README.md](../logo/README.md)), global search and step-by-step sign-in (all below).

## Sources

These are the official Material 3 guidelines on m3.material.io that were read for this pass. Only the measurements and behaviour were taken from them, not Google's look.

- Navigation bar:
  - 80 px high, 3–5 destinations, labels always shown;
  - a 56×32 pill marks the active destination, with 24 px icons.
- Navigation rail: 80 px wide, for medium windows.
- FAB / extended FAB:
  - 56 px high, 16 px from the screen edge, large (16 px) corners;
  - one per screen, for the main action.
- Snackbar:
  - one at a time, on an inverse surface, with at most one action;
  - shown above the navigation bar and the FAB;
  - read out politely by screen readers.
- Bottom sheet: extra-large (28 px) top corners, a scrim behind it, closed with Escape or the scrim.
- Layout: window size classes, an 8 dp grid, and touch targets of 48 dp.
- Type scale (sizes and line heights): the Material 3 type roles.
- Motion: easing and duration tokens.

## Navigation per width

| Width | Navigation |
| --- | --- |
| Phone, under 640 px | A bar fixed at the bottom with four pages and More. Labels are always shown. The safe-area inset is added below it. The old tab row under the header is removed. The account menu in the header stays. |
| 640–1023 px | The same destinations in an 80 px rail on the left. More opens a side sheet next to the rail. |
| 1024 px and up | The full sidebar, unchanged. The header keeps Sign out. |

More opens a sheet with every other page, a Settings group and Sign out. It is a native `<dialog>`, so it traps focus and closes on Escape, on the scrim or on Close. It also closes when a page is chosen.

## Navigation per role

| Role | Bar / rail | Under More |
| --- | --- | --- |
| Owner/Admin | Home, Buyers, Payments, Collections, More | Inspections, Estates, Campaigns; Settings: Team, Company, Activity log, Support access, Security; Sign out |
| Sales rep | Home, Buyers, Inspections, Collections, More | Estates; Settings: Security; Sign out |
| Sales rep who may record payments | Home, Buyers, **Payments**, Collections, More | Inspections, Estates; Settings: Security; Sign out |
| Sales rep who may only verify payments | Home, Buyers, Inspections, Collections, More | Payments, Estates; Settings: Security; Sign out |

Every page of the full menu is either in the bar or under More, exactly once. `tests/unit/navigation.test.ts` in estapath-frontend checks this.

## FAB per screen (phones)

On phones each screen has at most one FAB. From 640 px up, the same action is a button in the page header.

| Screen | FAB |
| --- | --- |
| Sign-in | None |
| Dashboard | Add buyer |
| Buyers list | Add buyer |
| A buyer's page | Record a sale, only for an Owner/Admin and only when the buyer has no active sale (the buyer is not in a sale stage) |
| A payment's page | None: its actions are money actions, and they stay in the page |
| Payments | Record a payment (people who may record payments) |
| Estates | Add estate (Owner/Admin) |
| Campaigns | Add campaign |
| Every other screen | None: no single main action (settings, a sale, Collections, inspections, the activity log, the staff console), or the action is a form on the page |

Material 3 behaviour: the FAB is extended (icon and label) at the top of the page, collapses to its icon while the page scrolls down and extends again on scroll up or at the top. Its accessible name is the label either way.
The FAB never covers the content under it:
- A spacer at the end of the page keeps the last list item clear.
- While the FAB would cover a form field or form button, or while someone is typing, it fades out and leaves the tab order.

A buyer's page has one "Record a sale": the FAB on a phone, the header button from 640 px. Neither the Stage card nor the Sales card repeats it (Part 2).

The design shots check, on every phone screen scrolled to its end, that no text sits under the FAB (`after/phone/underFab.json`).

## Snackbars and Undo

Snackbars replace every inline success notice:
- the password-changed notice on sign-in and the "new code sent" notice on the code page;
- the payment page's and the payment queues' notices;
- money applied on a sale;
- the company settings, the verification setting, an invitation sent, support access granted;
- a company created in the staff console.

There is one snackbar container, a `role="status"` live region, so screen readers announce each message. A snackbar:
- shows for 4 s, or 8 s when it has an action;
- stays while hovered or focused;
- closes with Escape;
- sits above the navigation bar and the FAB.

**Undo appears in one place only: after a buyer's stage move.** Undo moves the buyer back to the previous stage through the normal stage endpoint. That makes a new timeline event and a new audit entry; nothing is deleted.

When the previous stage was Lost, the reason and note are sent again. If the earlier Lost entry had no reason, Undo is not offered.

There is no Undo on any payment, sale, refund, reversal or verification.

## Skeletons

Every list, detail and form page shows grey placeholders in the shape of the page instead of a spinner. The dashboard, the buyers list, a buyer's page and a payment's page have their own shapes. Every other page uses `LoadingState` with one of four shapes (`LoadingShape`): a list, a detail page, a form or a card.

Each placeholder is a `role="status"`, `aria-busy` region with a hidden "Loading" label. The pulse only runs when the user allows motion.

"Service temporarily unavailable" with Try again is unchanged. So is the activity-log rule that only the answer for the current filter and page is shown.

## Sizes

- **Spacing:** layout spacing is on the 8 px grid: 16 px phone page margins and 24 px card padding on desktop, with gaps of 16 or 24 px. Inside a component, 4 px steps are allowed, for example icon to label.
- **Touch targets:** on phones every link, button, select, text field and summary on these screens is at least 48 px high. Buttons are also at least 48 px wide. The header logo and account menu are 48 px.
- **Navigation sizes:** bar 80 px, rail 80 px, FAB 56 px, active pill 56×32.

### Type scale (Inter)

These are Material 3 roles set in Inter, defined as `text-*` tokens in `src/app/globals.css`. `cn()` joins classes and nothing else (Phase 8.1), so a size never drops a colour.

- "Medium" roles use Inter 600 so they show clearly on low-end phone screens.
- Body small and label small use 12 px, not M3's 11 px. 12 px is the app's existing floor.

| Role | Token | Size / line | Tracking | Inter weight | Same step as |
| --- | --- | --- | --- | --- | --- |
| Display small | `text-display-s` | 36 / 44 | −0.02em | 700 | — |
| Headline medium | `text-headline-m` | 28 / 36 | −0.015em | 700 | — (`text-c30`, 30/38, is the nearest) |
| Headline small | `text-headline-s` | 24 / 32 | −0.01em | 700 | `text-c24` |
| Title large | `text-title-l` | 22 / 28 | −0.01em | 600 | — (`text-c20`, 20/28, is the nearest) |
| Title medium | `text-title-m` | 16 / 24 | 0 | 600 | `text-c16` |
| Title small | `text-title-s` | 14 / 20 | 0 | 600 | `text-c14` |
| Body large | `text-body-l` | 16 / 24 | 0 | 400 | `text-c16` |
| Body medium | `text-body-m` | 14 / 20 | 0 | 400 | `text-c14` |
| Body small | `text-body-s` | 12 / 16 | 0 | 400 | `text-c12` |
| Label large | `text-label-l` | 14 / 20 | 0 | 600 | `text-c14` |
| Label medium | `text-label-m` | 12 / 16 | 0 | 600 | `text-c12` |
| Label small | `text-label-s` | 12 / 16 | 0.01em | 600 | `text-c12` |

Where they are used now:
- The new UI-M parts use the role tokens: header, navigation bar and rail (label medium), FAB and buttons (label large), snackbar, and the More sheet.
- On the five screens, almost every size (12, 14, 16 and 24 px) is already on one of these steps.
- Three sizes are not:
  - `text-c30`, the desktop page title, would become headline medium;
  - `text-c20` would become title large;
  - `text-c18` would become title medium.

  They come from shared components such as the page header. Changing them would change every screen, so that waits for the rollout after approval.

### Motion

These are short and subtle. With reduced motion, every animation and transition is cut to 0.01 ms.

| Token | Curve | Used for |
| --- | --- | --- |
| `ease-standard` | cubic-bezier(0.2, 0, 0, 1) | FAB fade (150 ms), snackbar entering (150 ms), active pill colour (200 ms), sheet scrim (250 ms) |
| `ease-emphasized-decelerate` | cubic-bezier(0.05, 0.7, 0.1, 1) | More sheet entering (250 ms) |
| `ease-emphasized-accelerate` | cubic-bezier(0.3, 0, 0.8, 0.15) | Defined for elements leaving; not used yet (leaving is instant) |

## Card descriptions (Part 2)

Every card whose figure isn't obvious from its title has one plain line under it that says exactly what is counted. The texts are in `estapath-frontend/src/resources/cards.ts` and match how the API counts. "Your" texts are what a sales rep sees: their figures cover only their assigned buyers.

| Screen | Card | Description |
| --- | --- | --- |
| Dashboard | New buyers this month | Buyers whose first enquiry was on or after {1st of the month}, whatever their stage now. (Rep: "Your buyers whose…") |
| Dashboard | Inspections this week | Visits booked {Monday} to {Sunday}, done or still to come; cancelled ones aren't counted. (Rep: "Visits for your buyers…") |
| Dashboard | Collected this month | Confirmed payments paid on or after {1st of the month}, less anything reversed. |
| Dashboard | Buyers by stage | Every buyer in the company, by the stage they're at now. (Rep: "Your assigned buyers, by the stage they're at now.") |
| Dashboard, Needs attention | Overdue next actions | Buyers whose next action was due before now. Lost buyers aren't counted. |
| Dashboard, Needs attention | Overdue instalments | Sales with an instalment past its due date and unpaid, unless a payment waiting to be verified covers it. |
| Dashboard, Needs attention | Inspections today | Visits booked for today that are still to happen. |
| Dashboard, Needs attention | Unassigned buyers | Buyers with no sales rep. Lost buyers aren't counted. |
| Collections | Collected this month | Confirmed payments paid on or after {1st of the month}, less anything reversed. |
| Collections | Overdue | Unpaid instalments past their due date on active sales, except where a payment waiting to be verified covers them. |
| Collections | Due in the next 7 days | Unpaid instalments falling due from today to {today + 6}. |
| Collections | Due in the next 30 days | Unpaid instalments falling due from today to {today + 29}, including the next 7 days. |
| Collections | Overdue buyers | Active sales with an unpaid instalment past its due date, most overdue first. Open one to see the sale and record a payment. |
| A sale | Paid | Confirmed money on this sale's deposit and instalments. |
| A sale | Balance | The price less what is paid. |
| A sale | Where it stood on a day (the "as of" view) | The sale's figures at the end of a past day: as the books said then, or with the corrections made since. |
| A buyer's page | Money held on the buyer | Confirmed money from this buyer that isn't on any sale yet. Payments waiting to be verified aren't counted. |
| A payment's page | Status (under the badge) | One line per status, for example "Not counted in any balance until someone allowed to verify payments confirms it." (waiting) or "The money never arrived: it was taken back off the sale and no longer counts." (reversed). All seven are in `PAYMENT_STATUS_DESCRIPTIONS`. |
| A payment's page | Where the money is | Where this payment's confirmed money went: instalments, credit on the sale, held on the buyer, or returned. |

No description on self-explanatory cards: a sale's price, overdue and next due (which carry their date), a buyer's details, stage, next action and timeline, a receipt, the schedule, settings forms.

Collections' four figures sit two to a row until four fit (2xl), and a money figure never wraps: at 1280 px beside the sidebar, four to a row broke "₦875,000" across two lines.

## Placeholders (Part 2)

Every text, number, email, phone, URL and search field, and every text area, shows an example starting "e.g.". The label stays visible above the field; the example never replaces it. Password, date and read-only fields have none. The examples are in `estapath-frontend/src/resources/placeholders.ts`.

- **Colour:** `c5b6b80` on white is 5.6:1, and 5.3:1 on the search field's `cf8fafc` (WCAG asks 4.5:1).
- **Phone examples** come from the organisation's market file: `phoneExample` in `config/markets/NG.json` is "0803 555 0100", returned with the organisation. A test checks every market's example is a valid number there.
- **Examples:** Full name "e.g. Amaka Okafor"; Phone number "e.g. 0803 555 0100"; Email "e.g. name@company.com"; Amount (NGN) "e.g. 500,000"; Reference "e.g. TRF-2291-0045"; Plot or unit number "e.g. A-12"; Why is the money being moved? "e.g. Recorded on the wrong plot"; Search "e.g. Amaka, A-12 or TRF-2291".
- Hints that only repeated the example ("For example: Call to book an inspection.") were removed.
- **Check:** the design shots check every field on every screen for an "e.g." placeholder, a visible label and 4.5:1 placeholder contrast (`after/*/placeholders.json`).

## Auth pages (Part 2)

Every auth screen uses one split layout (`AuthFrame`): sign-in (both steps), sign-up, verify email, forgot password, reset password, accept invitation, and the staff sign-in with its own heading ("Estapath staff console").

- **From 1024 px:** a brand-green panel on the left (5 of 12 columns) with the white logo, the headline, three value points with icons (find more buyers, close more sales, collect every instalment) and an empty quote slot, marked in the code (`authPanelContent.quote`, null until there is a real customer quote).
- **640–1023 px:** a green band above the form with the three points side by side (used). The narrower side panel is kept for comparison (`data-auth-tablet="panel"`); both are in the shots.
- **Phones:** the logo above the form, nothing else.

## Global search (Part 2)

One search box in the header; on phones a search icon opens a full-screen search.

- `GET /api/v1/search?q=` finds buyers (name, phone), sales (unit label, buyer name) and payments (reference, amount as typed, sender name), at most 5 of each.
- Scoped like each list: a rep finds only their assigned buyers and those buyers' sales, and payments only with a payment permission (then their buyers' payments and the unmatched ones they recorded). Another organisation finds nothing.
- Joi takes only `q` (2–100 characters); unknown keys, arrays and operator objects are refused; regex characters are searched for literally.
- The box waits 250 ms after typing stops and shows only the latest request's answer.
- Keyboard: Down arrow moves into the results, Up and Down between them, Escape back to the field (or closes the phone search).

## Step-by-step sign-in (Part 2)

Sign-in asks for the email first, then the password, with "Use another email". The staff sign-in works the same way.

- **Privacy:** the email step sends nothing to the API, so it can't reveal whether an account exists. An unknown email reaches the password step like any other, and a wrong password says "Email or password is incorrect." either way.
- **Unchanged:** the sign-in request, lockout (10 failures in 15 minutes lock the email for 15 minutes), timing, throttling and redirects.
- "Sign in with Google" for Owner/Admins is recorded in PROJECT_SPEC.md as a Phase 8 item and is not built.

## Shots

`DESIGN_SET=ui-m DESIGN_SHOTS=before|after npx playwright test -c e2e/design/design.config.ts` in estapath-frontend takes these against the Docker production stack. Phone shots are the screen as seen. The `-full` shots show the whole page, with the fixed bar and FAB hidden so they don't repeat down the page.

Only QA records are changed: the snackbar shot adds a "QA UI-M …" buyer, and `npm run walkthrough:reset` removes it. No seeded sale or payment is touched.

| Screen | Before | After |
| --- | --- | --- |
| Sign-in | `before/{phone,desktop}/1-sign-in.png` | `after/{phone,desktop}/1-sign-in.png` |
| Dashboard | `before/{phone,desktop}/2-dashboard.png` | `after/{phone,desktop}/2-dashboard.png` |
| Buyers list | `before/{phone,desktop}/3-buyers.png` | `after/{phone,desktop}/3-buyers.png` |
| A buyer's page | `before/{phone,desktop}/4-buyer-page.png` | `after/{phone,desktop}/4-buyer-page.png` |
| A payment's page | `before/{phone,desktop}/5-payment-page.png` | `after/{phone,desktop}/5-payment-page.png` |

The patterns themselves are in after only:
- `after/phone/6-more-sheet.png`: the More sheet;
- `after/desktop/6-tablet-rail.png` and `7-tablet-more-sheet.png`: the rail at 800 px;
- `after/{phone,desktop}/8-buyers-loading.png`: skeletons;
- `after/{phone,desktop}/9-snackbar-undo.png`: a stage move with Undo.

### Part 2 shots

- **Every screen (48 of them, Phases 1–4):** `rollout/before/{phone,tablet,desktop}/` and `rollout/after/{phone,tablet,desktop}/`, from `DESIGN_SET=ui-m/rollout DESIGN_SHOTS=before|after npx playwright test -c e2e/design/design.config.ts e2e/design/screens.spec.ts`. Tablet is 800 px, desktop 1280 px. On the phone, `N-name.png` is the screen as seen and `N-name-full.png` the whole page.
- **Auth pages:** `auth/after/{phone,tablet,desktop}/`, from `DESIGN_SET=ui-m/auth npx playwright test -c e2e/design/design.config.ts`: the email step, the password step, sign-up and the staff sign-in, plus the tablet side panel kept for comparison (`tablet/3-sign-in-tablet-panel.png`).
- **Logo:** see [../logo/README.md](../logo/README.md).

The runs change only QA records: a "QA design review …" support grant and a `qa+design-…` invitation, both revoked at the end, and "QA Keys …" buyers.

## Checks

- **axe-core, all WCAG 2.1 A and AA rules:** 0 violations on every after shot, phone and desktop: the five screens, the More sheet, the rail, the tablet sheet and the snackbar. See `after/*/axe.json`. The before screens also had 0 violations.
- **Touch targets:** no control under 48 px on the phone. See `after/phone/touch-targets*.json`; every list is empty.
- **Undo:** the snackbar run clicks Undo. It then checks "Moved back to Enquiry." and that the timeline shows both moves.

### Part 2 checks

Every after shot of every screen, on phone, tablet and desktop, is checked, and the run fails on any finding:

| Check | Where | Result |
| --- | --- | --- |
| axe-core, all WCAG 2.1 A and AA rules | `rollout/after/*/axe.json`, `auth/after/*/axe.json` | 0 on every screen, all three sizes |
| "e.g." placeholder, visible label, placeholder contrast ≥4.5:1, placeholder not uppercased or letter-spaced | `rollout/after/*/placeholders.json` | 0 |
| No amount or area cut short ("₦15,000," instead of "₦15,000,000") | `rollout/after/*/clipped.json` | 0 |
| Every control at least 48 px (phone) | `rollout/after/phone/touchTargets.json` | 0 |
| Nothing left under the FAB at the end of the page (phone) | `rollout/after/phone/underFab.json` | 0 |

Found by looking at the shots and fixed, each with a test that failed first:

- At 800 and 1024 px the units table cut prices to "₦15,000,". The table now starts at 1280 px; below that the compact rows are used (`e2e/estates.spec.ts`, 800/1024/1280 px).
- The campaign and buyer reference-code fields showed their example as "E.G. TK-01", and the 6-digit code fields spread "e.g. 123456" out. Placeholders now keep their own case and spacing.
- The sign-up and company currency fields had no placeholder.
- On the collections cards, large amounts wrapped at 1280 px: two columns until 1536 px, and amounts never wrap.
- The seeded receipt is a 1×1 test image, so it shows as a dot on the payment pages. That is the seed data, not the layout; a real photo fills the space.
