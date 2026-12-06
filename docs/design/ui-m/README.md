**File: `docs/design/ui-m/README.md`**

# UI-M: a Material-inspired layout pass

UI-M changes how Estapath is laid out and how it behaves on screen. It does not change what the app does:

- no API, permission, money rule or audit entry changed;
- the brand is kept: the colour tokens and rules in [../p3-ui/README.md](../p3-ui/README.md), Inter, the logo, and violet only for AI;
- no Google logo, Google colour set or Roboto. The sign-in page is the Estapath sign-in, unchanged apart from spacing.

**Status:** this is waiting for the owner's approval of the design. Until then it covers only five screens: sign-in, dashboard, the buyers list, a buyer's page and a payment's page. Those screens are marked `data-ui-m` in the code, and their UI-M styles use the `uim:` Tailwind variant.

The one exception is navigation. The bar, the rail and More belong to the shell around every signed-in page, so they show on all of them.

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

The FAB never covers the content under it:
- A spacer at the end of the page keeps the last list item clear.
- While the FAB would cover a form field or form button, or while someone is typing, it fades out and leaves the tab order.

On a buyer's page the Sales card no longer repeats "Record a sale". The Stage card keeps its own "Record a sale" next to Move.

## Snackbars and Undo

Snackbars replace the inline success notices on these screens:
- the password-changed notice on sign-in;
- the payment page's notices.

There is one snackbar container, a `role="status"` live region, so screen readers announce each message. A snackbar:
- shows for 4 s, or 8 s when it has an action;
- stays while hovered or focused;
- closes with Escape;
- sits above the navigation bar and the FAB.

**Undo appears in one place only: after a buyer's stage move.** Undo moves the buyer back to the previous stage through the normal stage endpoint. That makes a new timeline event and a new audit entry; nothing is deleted.

When the previous stage was Lost, the reason and note are sent again. If the earlier Lost entry had no reason, Undo is not offered.

There is no Undo on any payment, sale, refund, reversal or verification.

## Skeletons

These screens show grey placeholders in the shape of the page instead of "Loading…":
- dashboard;
- buyers list;
- a buyer's page;
- a payment's page.

Each placeholder is a `role="status"`, `aria-busy` region with a hidden "Loading" label. The pulse only runs when the user allows motion.

"Service temporarily unavailable" with Try again is unchanged. So is the activity-log rule that only the answer for the current filter and page is shown.

## Sizes

- **Spacing:** layout spacing is on the 8 px grid: 16 px phone page margins and 24 px card padding on desktop, with gaps of 16 or 24 px. Inside a component, 4 px steps are allowed, for example icon to label.
- **Touch targets:** on phones every link, button, select, text field and summary on these screens is at least 48 px high. Buttons are also at least 48 px wide. The header logo and account menu are 48 px.
- **Navigation sizes:** bar 80 px, rail 80 px, FAB 56 px, active pill 56×32.

### Type scale (Inter)

These are Material 3 roles set in Inter, defined as `text-*` tokens in `src/app/globals.css` and known to `cn()` (tailwind-merge), so a size never drops a colour.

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

## Checks

- **axe-core, all WCAG 2.1 A and AA rules:** 0 violations on every after shot, phone and desktop: the five screens, the More sheet, the rail, the tablet sheet and the snackbar. See `after/*/axe.json`. The before screens also had 0 violations.
- **Touch targets:** no control under 48 px on the phone. See `after/phone/touch-targets*.json`; every list is empty.
- **Undo:** the snackbar run clicks Undo. It then checks "Moved back to Enquiry." and that the timeline shows both moves.
