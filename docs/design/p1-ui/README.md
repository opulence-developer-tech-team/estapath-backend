**File: `docs/design/p1-ui/README.md`**

# P1-UI: new design

Screenshots at phone (390×844) and desktop (1280×800) size:

- `before/phone/`, `before/desktop/`: the Phase 1 design of the first five screens (sign-in, sign-up, dashboard, team, platform organisations).
- `after/phone/`, `after/desktop/`: the new design of every Phase 1 screen (part 1: screens 1–5; part 2: screens 3b and 6–17, listed below), and the Phase 2 screens 18–28 (estates, units, payment plans, property information; 27 and 28 from P2-FIX).

They are taken by `DESIGN_SHOTS=before|after npm run design:shots` in estapath-frontend (`e2e/design/`). The same run checks WCAG AA text contrast on every screen with axe-core. All the after screens have 0 violations. The run revokes the invitation and the support grant it creates.

## Patterns taken from achurr

Structure only. No colours, branding, secrets or `.env` were copied.

| Area | achurr | Estapath |
| --- | --- | --- |
| Layout | Sticky white header, 72 px (`h-18`), bottom border; content in a centred container about 1190 px wide, `px-4 md:px-12` | Same: sticky header 64 px on phones, 72 px from `sm`; container 1152 px (`max-w-c6xl`), `px-4 md:px-8` |
| Header | Account name over role, small text, right-aligned, beside the account menu | Company name over role (shown on phones too), then Sign out |
| Navigation | Profile pages: left sidebar list, active item dark | Desktop: left sidebar (240 px), active item green tint. Phone: scrolling tabs under the header. Platform console: tabs in a dark header |
| Forms | Label above (14 px, medium), 48 px inputs with 12 px radius, full-width 48 px primary button, fields 16 px apart | Same sizes; input borders darker (3:1) so they stay visible in sunlight |
| Cards | White, 1 px light border, 16 px radius (`rounded-2xl`), almost no shadow | Same, with a barely visible `shadow-card` |
| Tables | Desktop: table in a bordered card, muted header row, roomy rows. Phone (`md:hidden`): one card per row, label left and value right, divider, then actions | Same for organisations. Rows stay `li` elements, so test selectors keep working |
| Badges | Pill, tinted background, dark text of the same hue | Same, plus a dot; the word always names the state |
| Loading | Spinner centred in the card frame (`py-20`) | `LoadingState`: spinner and text in the card frame |
| Empty | Centred sentence in the card frame | `EmptyState`: dashed card frame, one sentence |
| Pagination | Previous / numbers / next, small square buttons | Previous / "Page N of M" / Next (cursor pages have no page count) |

## Font: Inter

achurr loads **Geist** with `@font-face` rules in `src/app/globals.css`. The files are self-hosted TTFs in `public/assets/fonts/`, with one family name per weight (`Geist-Regular`, `Geist-Medium`…) and theme tokens `--font-geist-400`… Its layout also imports `next/font/google`, apparently unused.

Geist was not kept. It has tabular figures and reads well, but it has no ẹ, ọ, ṣ (or capitals), no ǹ and no combining dot below (U+0323), so Yoruba names would mix fonts. I checked the alternatives against the same three needs:

| Font | Small-screen reading | Tabular figures | Yoruba and other accents |
| --- | --- | --- | --- |
| Geist | Good | Yes | Fails: ẹ ọ ṣ ǹ, U+0323 |
| Plus Jakarta Sans | Good | Yes | Fails: ǹ |
| Manrope | Good | Yes | Fails: ṣ, combining accents |
| **Inter** (OFL) | Best: tall x-height, made for screens | Yes (`tnum`) | Passes, combining accents placed correctly |

**How it's wired.** It uses achurr's method:
- `@font-face` rules in `src/app/globals.css`, one family per weight (`Inter-Regular`, `Inter-Medium`, `Inter-SemiBold`, `Inter-Bold`), with tokens `--font-inter-400`…`700` (used as `font-inter-600`).
- `font-display: swap`.
- The main file is preloaded with react-dom `preload()` in the root layout, as conversion-tool does.
- Tabular figures are on for every `<time>`, `<data>` and `.tabular-nums`.

**Files.** They are in `public/assets/fonts/` (achurr's and conversion-tool's folder, which gives the preload a stable address). The licence is next to them in `OFL.txt`. They are served by the app itself, so there are no requests to Google at run time, they work under the strict CSP (`font-src 'self'`) and they work in the Docker build.

Google Fonts serves Inter as one variable file per character set, not one file per weight. So the four weights come from three woff2 files, trimmed to weights 400–700 (103 KB in total, was 144 KB):

| File | Size | Holds |
| --- | --- | --- |
| `Inter-latin.woff2` | 36 KB | English and most of the UI; preloaded |
| `Inter-latin-ext.woff2` | 59 KB | ṣ, ǹ and other accented letters |
| `Inter-vietnamese.woff2` | 8 KB | ẹ, ọ and the combining accents Yoruba uses |

The third file goes beyond the "latin and latin-ext" you asked for, because Google puts ẹ, ọ and U+0300/U+0301/U+0323 in its "vietnamese" set. Without it, those letters would fall back to another font. The browser downloads latin-ext and vietnamese only when a page contains those characters.

## Theme tokens

They are in `src/app/globals.css` (`@theme`), named as in conversion-tool: colours by hex (`text-c13201b`), fonts by family and weight, shadows by use, plus a type scale (`text-c12`…`text-c30`), spacing, radius and shadows.

Calm and trustworthy: a deep green primary, one warm accent (amber, used sparingly), and neutral greys with a hint of green. Body text is 16 px.

| Pair | Contrast | WCAG |
| --- | --- | --- |
| Main text `#13201b` on white / page `#f4f6f5` | 16.8 / 15.5 | AA |
| Body text `#33413b` on white | 10.7 | AA |
| Secondary text `#55625c` on white / page | 6.4 / 5.9 | AA |
| White on primary `#1a5c48` (buttons) | 7.9 | AA |
| Primary as text / links on white | 7.9 | AA |
| Accent `#a24b0b` on white / on its tint | 5.9 / 5.3 | AA |
| Input border `#7b8882` on white | 3.7 | AA (UI, 3:1) |
| Focus ring `#2f7d63` on white | 5.0 | AA (UI, 3:1) |
| **Paid** `#17643a` on `#e3f4e8` | 6.3 | AA |
| **Pending** `#1d4b99` on `#e4edfb` | 7.1 | AA |
| **Overdue** `#9a3b0c` on `#fdecdc` | 6.1 | AA |
| **Rejected** `#a81e1e` on `#fbe6e6` | 6.1 | AA |
| Error `#b42318` on `#fdeceb` | 5.8 | AA |
| Warning `#7a4a04` on `#fff6df` | 6.9 | AA |

The four money states are four different hues (green, blue, orange, red), so they can be told apart at a glance. Each badge also says its state in words.

## Part 2

### Logo

An original mark: a house outline (roof and walls, door left open) with a path, in the amber accent, curving in from the bottom-left to the door. "Estate + path." Strokes are 3 px on a 32 px grid with round ends, so it stays clear at 24 px.

![Logo at 24, 32 and 64 px](logo.png)

| Where | Version |
| --- | --- |
| App header, sign-in panel on phones | Green house `#1a5c48`, amber path `#a24b0b`, with "Estapath" |
| Platform header, desktop sign-in panel (dark) | White house, light amber path `#f3a64b` |
| Under 400 px wide (both headers) | The mark only; the name stays for screen readers |
| Favicon, app icon, home-screen icon | White house and light amber path on a green rounded tile (`src/app/icon.svg`, `favicon.ico`, `apple-icon.png`, `public/assets/icons/icon-192.png` and `icon-512.png`, web manifest). `node scripts/build-icons.mjs` rebuilds the PNG and ICO files from `icon.svg` |

The unused Next.js template images in `public/` were removed.

### Phone header

- Under 640 px: the logo (only the mark under 400 px), then the company and role (kept), then a round button with the person's initials, labelled "Account menu".
- The menu shows the person's name and email, and Sign out. It closes on Escape (focus returns to the button), on a tap outside, and after choosing. Screens 640 px and wider keep the visible Sign out button. The platform console keeps its Sign out button: its header has room.
- Tab bar: a fade on the right edge while there are more tabs that way, and on the left once scrolled. The current tab is scrolled into view on every page change, so "Security" or "Health" is never hidden off the edge (`3-dashboard`, `14-platform-health`).

### Screens restyled in part 2

| Screen | After shot | What changed |
| --- | --- | --- |
| Account menu (phone) | `3b-account-menu` | New |
| Verify email | `6-verify-email` | Large centred code field with tabular figures; resend line under a divider; 44 px touch targets |
| Forgot password | `7-forgot-password` | Auth card |
| Reset password | `8-reset-password` | Same code field; "Back to sign in" footer added |
| Accept invitation | `9-accept-invite` | Spinner while the link is checked |
| Company | `10-company` | Titled card; country and currency side by side from 640 px |
| Security | `11-security` | Titled card |
| Support access | `12-support-access` | Titled form card; grants with badges; loading and empty states. It now shows live grants plus the latest 5 ended ones, and the latest 10 activity entries with "See all in the Activity log" (it listed everything, so the page grew without limit) |
| Activity log | `13-activity-log` | Loading and empty states, roomier rows, tabular page number |
| Platform health | `14-platform-health` | One row per service with a badge; uptime in a footer |
| Platform support access | `15-platform-support` | Grant rows with a full-size "Open team (read-only)" button |
| Support team view | `16-platform-support-team` | Initials avatars; email and role on separate lines (the role was cut off on phones); warning-coloured read-only notice |
| Platform log | `17-platform-log` | As the Activity log |

Every label and test selector is unchanged, except Sign out on phones, which is now inside the account menu (the tests open the menu first).

## Phase 2 screens

Built with the same tokens and shared components, phone first. Taken from the seeded estates (RUNBOOK §5); forms are opened, never saved, so the run changes no data. 0 contrast violations at both sizes.

| Screen | Shot | Notes |
| --- | --- | --- |
| Estates | `18-estates` | One card per estate: place line, units and available (tabular figures), active plans, property information badge (approved version, draft waiting, or none) |
| Estate: units | `19-estate-units` | Estate header with Edit and Archive; section tabs (Units, Payment plans, Property information, About) scroll like the main tabs; a search box by plot number above the status filter chips with counts. Phone (P2-FIX): one compact row per unit (number, type and size, price, status badge: available green, reserved blue, sold and allocated grey) in one bordered list, so 300 plots stay easy to scroll. Desktop: the same list as a table with a heading row and Edit, Reserve and Remove on each line |
| Add unit | `20-unit-form` | Inline form in a green-bordered card; size and size unit side by side even on phones; price typed in naira (commas allowed), stored in kobo |
| Payment plans | `21-payment-plans` | Plan cards with Deposit and Then lines; Offered or Not offered badge |
| Add plan | `22-plan-form` | Only the amount for the chosen deposit type and monthly rule is shown |
| Property information | `23-property-information` | The approved version, section by section; title and infrastructure states as badges; version history for Owner/Admins |
| Information editor | `24-information-editor` | One fieldset per section; each row a labelled group with Remove; Add buttons until the section's limit; Save and Cancel stay at the bottom of the screen on phones |
| Approve view | `25-information-review` | "Changed since version N" (or first version) in a status box, changed sections marked, the never-changes warning, then Approve |
| Add estate | `26-estate-form` | Region from the market's list, map link checked as a web link |
| Units: search and a row's actions | `27-units-search-and-actions` | P2-FIX. The search narrows the list and the filter counts; on a phone a tapped row turns light grey and shows Edit, Reserve and Remove (44 px) underneath, one row open at a time |
| Service unavailable | `28-service-unavailable` | P2-FIX. The red error message with a Try again button beside it (wraps under it on a phone); shown for a 503 or a request that timed out |

