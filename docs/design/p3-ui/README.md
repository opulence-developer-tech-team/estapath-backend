**File: `docs/design/p3-ui/README.md`**

# P3-UI: corporate polish of colour and layout

This pass changes how Estapath looks, not what it does.

Screenshots are taken at phone size (390×844) and desktop size (1280×800):

- `before/phone/`, `before/desktop/`: every screen up to Phase 3, in the earlier green-grey design. They were taken after `npm run walkthrough:reset`.
- `after/phone/`, `after/desktop/`: the same screens in the slate design, plus the new home dashboard.

They are taken by `DESIGN_SHOTS=before|after npm run design:shots` in estapath-frontend (`e2e/design/`). The same run checks WCAG AA text contrast on every screen with axe-core, and since P4-S5 every WCAG 2.1 A and AA rule on the Phase 4 screens (40–48). All the after screens have 0 violations.

## Style direction

- **Proportions:** about 85% white and slate, 10% primary green, 5% status and accent colours.
- **Primary green:** `#1a5c48` (hover `#134636`) is used for buttons, links and the active menu item only.
- **Amber:** `#a24b0b` / `#f3a64b` is used only for the logo path and rare highlights; it was removed everywhere else.
- **Cards:** white, 12 px radius (`rounded-c12`), 1 px `#e2e8f0` border, a very light slate shadow (`shadow-card`), generous padding (16–24 px).
- **Page:** `#f8fafc` background. Dividers and hover fill are `#f1f5f9`.
- **Menu:**
  - Desktop: a simple sidebar with an icon for each item. The active item has a green tint with green text and a green icon. The other icons are slate.
  - Phone: the existing tab row under the header, words only.
- **Status badges:** a pill with a tint and a darker text of the same hue, an icon and a word. Colour never carries meaning alone. This applies to every buyer stage, inspection status, campaign status, platform status and overdue next action.
- **Not used:** gradients, glass effects, dark mode, stock building photos, and charts with invented data. The dashboard shows only real counts.

## Colour tokens: old → new

The tokens are named after their hex value, so each colour was renamed and every use was updated across 70 files. A grep for the old names in `src/` and `e2e/` finds nothing.

The ratios below come from the WCAG 2 relative-luminance formula:
- Text must reach at least 4.5:1.
- Borders and focus rings must reach at least 3:1.
- "Page" means `#f8fafc` and "hover" means `#f1f5f9`.

| Use | Old | Old ratio | New | New ratio |
| --- | --- | --- | --- | --- |
| Headings, main text | `#13201b` | 16.8 white | `#0f172a` | 17.85 white · 17.06 page · 16.3 hover |
| Body text | `#33413b` | 10.71 white | `#334155` | 10.35 white · 9.9 page · 9.45 hover |
| Neutral badge text | `#3a4842` | 9.61 white | `#334155` (merged with body text) | 9.45 on `#f1f5f9` |
| Secondary text | `#55625c` | 6.39 white · 5.88 page | `#5b6b80` | 5.44 white · 5.20 page · 4.97 hover |
| Secondary text on dark panels | `#b9cdc4` | 10.07 on `#13201b` | `#cbd5e1` | 12.02 on `#0f172a` |
| Input borders | `#7b8882` | 3.69 white | `#7c8ba1` | 3.46 white · 3.31 page |
| Card borders | `#d5ddd9` | 1.38 (decorative) | `#e2e8f0` | 1.23 (decorative; input borders carry the 3:1) |
| Dividers, hover fill | `#e7ece9` | (fill) | `#f1f5f9` | (fill) |
| Neutral badge / quiet fill | `#edf1ef` | (fill) | `#f1f5f9` (merged) | (fill) |
| Page background | `#f4f6f5` | (fill) | `#f8fafc` | (fill) |
| Paid, active, success text | `#17643a` | 6.29 on tint · 7.19 white | `#047857` | 5.21 on tint · 5.48 white |
| Paid, active, success tint | `#e3f4e8` | — | `#ecfdf5` | — |
| Overdue text | `#9a3b0c` | 6.06 on tint | `#be123c` | 5.72 on tint · 6.3 white |
| Overdue tint | `#fdecdc` | — | `#fff1f2` | — |
| Amber tint | `#fdf1e6` | — | removed (no use left) | — |

Unchanged tokens:

| Use | Token | Ratio |
| --- | --- | --- |
| Primary | `#1a5c48` | 7.87 white · 6.76 on `#e6f0ec` |
| Primary hover | `#134636` | 10.73 with white text |
| Primary tint (active menu item, focus halo) | `#e6f0ec` | — |
| Focus ring | `#2f7d63` | 4.96 white · 4.74 page · 4.53 hover |
| Pending | `#1d4b99` on `#e4edfb` | 7.07 |
| Rejected | `#a81e1e` on `#fbe6e6` | 6.12 |
| Errors, danger actions | `#b42318` on `#fdeceb` | 5.75 |
| Warnings | `#7a4a04` on `#fff6df` | 6.94 |
| Logo path (light / dark) | `#a24b0b` / `#f3a64b` | 5.9 white |

Two choices need explaining:

- **The new success green is emerald `#047857`**, which is bluer and brighter than the primary `#1a5c48`. A "Paid" badge no longer reads as a button.
- **Secondary text is `#5b6b80`, not `#64748b`.** `#64748b` gives 4.34:1 on the hover fill, which is below 4.5.

### Reserved: AI

| Use | Token | Ratio |
| --- | --- | --- |
| AI-drafted content (text on tint) | `#5b21b6` on `#f5f3ff` | 8.19 |

This pair is reserved for AI-drafted content from Phase 5 and is not used anywhere yet. It is violet, not blue, because pending is blue.

## Home dashboard

The dashboard uses only data that exists in Phases 1–3. The backend counts everything in one request, `GET /api/v1/dashboard`.

| Part | What it shows | Where it links |
| --- | --- | --- |
| Greeting | "Good morning / afternoon / evening, first name", using the time of day in the organisation's time zone. One summary line. | — |
| Key numbers | Buyers added this month (by first enquiry). Inspections this week (Monday to Sunday, not cancelled). Buyers by stage (compact list). | `/buyers?enquiredFrom=…`, `/inspections`, `/buyers?stage=…` |
| Needs attention | Overdue next actions. Inspections today. Unassigned buyers (Owner/Admin only). Each list shows up to 5 items and a count. | Each item links to the buyer |
| Recent buyers | The 8 newest buyers with stage badges: a table on desktop, the compact list on phones. | Each row links to the buyer |
| Empty state | For a new organisation with no buyers: a short welcome and the first steps. | Add buyer, Estates, Team |

A sales rep sees only the buyers assigned to them, and only those buyers' inspections. Another organisation sees nothing.

## Layout fixes made after looking at the shots

- **Key numbers on phones:** the stage card was too tall when stacked. It now uses a 2-column grid, and the stage card spans both columns with a two-column stage list.
- **Buyers list (desktop):** column headings were added (`BuyerListHeader`, shared with Recent buyers), and the stage chips wrap instead of scrolling.
- **Inspections list (phone):** the status badge was hidden on phones, so the status was not shown at all. It now sits beside the date, with its icon and word.
- **Buyers by stage:** "Inspection scheduled" and "Inspection completed" were both cut to "Inspection…". The names now wrap instead of being cut. On desktop the stage card is two columns wide (the key-number row has 4 columns).
- **Badge capitals:** CSS raised every word ("Inspection Completed"), unlike the rest of the app. Badges now raise only the first letter, so they read "Inspection completed".

## Phase 4 screens (P4-S5)

Shots 40–48: Collections, a sale that is overdue, a sale "as of" a past day, the record-a-sale form, the To verify and Unmatched lists, record a payment, a payment with its receipt, and the refund form. They use the seeded money (RUNBOOK §5); forms are opened and left without saving.

- **Key numbers on desktop:** five columns beside the sidebar left each card about 150 px, so "₦198,375,000" broke as "₦19 / 8,37 / 5,00 / 0" and "Inspections this week" ran under its icon. The cards are now three to a row from tablet width up, with the stage card on its own row. The icon sits beside the label and the figure has the card's full width. A money figure never wraps. The small cards still keep their own height (P3-UI fix a).
- **Sale and payment figures:** six (sale) and five (payment) columns let a figure such as "₦1,079,166.66" run past its card. Both are now three to a row at most.
- **Account menu:** the round button shows the person's initials, and its name now includes them ("Account menu, AO").
- The run checks P3-UI fix (b) (the stage badge shows once on the buyer page), fix (a), and that no money figure on the dashboard, a sale or a confirmed payment is wider than its card or on two lines.

