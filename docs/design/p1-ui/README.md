**File: `docs/design/p1-ui/README.md`**

# P1-UI: new design (first five screens)

Before and after screenshots of sign-in, sign-up, dashboard, team and the platform organisations page, at phone (390×844) and desktop (1280×800) size:

- `before/phone/`, `before/desktop/`: the Phase 1 design.
- `after/phone/`, `after/desktop/`: the new design.

They are taken by `DESIGN_SHOTS=before|after npm run design:shots` in estapath-frontend (`e2e/design/`). The same run checks WCAG AA text contrast on every screen with axe-core. The after screens have 0 violations.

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
