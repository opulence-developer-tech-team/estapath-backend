**File: `docs/design/logo/README.md`**

# The Estapath logo

The owner's new drawing (`estapath-logo-pack-v2.zip`) replaced the first one on 26 December 2026. Its master already has the brand colours and a tight viewBox, so the script only rounds the box.

The logo is a house, a path and a sun (the symbol) beside the word "Estapath" (the wordmark).

The owner's master is `estapath-frontend/src/assets/logo/estapath-logo-horizontal.svg`. Every other file is generated from it:

```bash
# in estapath-frontend
node scripts/build-icons.mjs
```

Run it again whenever the master changes. On a master that is already clean it changes nothing.

## What the script does to the master

The master is cleaned in place, and the shapes are not redrawn:

- The `<metadata>` (C2PA) block is removed.
- The colours are set exactly to the brand ([p3-ui/README.md](../p3-ui/README.md)):

  | Use | First master | Brand |
  | --- | --- | --- |
  | Green: house and path | `#1D5645` | `#1a5c48` |
  | Amber: sun | `#E49836` | `#f3a64b` |
  | Text: wordmark | `#141E2A` | `#0f172a` |

  Any other colour stops the script with an error.
- The viewBox is cropped to the artwork: `0 4 3691.5 936` (ratio 3.9439; the symbol alone 1092 × 936, ratio 1.1667). The browser measures each shape, and the box is rounded outward to a hundredth.

`src/assets/logo/estapath-logo-horizontal.png` is the owner's raster export of the same drawing (3692 × 936). Use the generated files below instead.

## Which file to use where

### Logo files

The logo files are in `estapath-frontend/public/assets/brand/`.

| File | What | Use it for |
| --- | --- | --- |
| `estapath-logo.svg` | Horizontal logo, full colour | White or slate backgrounds: app header, auth pages on a phone, documents on screen |
| `estapath-logo-white.svg` | Horizontal logo, all white | Dark slate or brand green backgrounds: auth brand panel, platform console header |
| `estapath-logo-dark.svg` | Horizontal logo, one colour (`#0f172a`) | Receipts, printed or exported documents, faxes, one-colour printing |
| `estapath-symbol.svg` | Symbol only, full colour | Where the word doesn't fit: the phone header under 400 px |
| `estapath-symbol-white.svg` | Symbol only, all white | The symbol on dark or green backgrounds |
| `estapath-symbol-dark.svg` | Symbol only, one colour | One-colour documents where the symbol stands alone |
| `estapath-logo-email.png` | Horizontal logo, 320 × 81 PNG | The header of every email, shown at 160 × 41. Many mail apps block SVG. Its alt text is "Estapath". |
| `estapath-social-640.png` | Symbol on white, 640 × 640 | Social and WhatsApp profile pictures. The symbol sits inside the circle those apps cut out. |

### Icons

The icons are drawn from the symbol. For the browser and phone icons, a white house and path and the amber sun sit on a brand-green tile, so they read on light and dark tabs alike.

| File | Size | Use |
| --- | --- | --- |
| `src/app/favicon.ico` | 16, 32, 48 | Browser tabs and bookmarks. At 16 px the symbol takes more of the tile, so the house still reads. |
| `src/app/icon.svg` | any | Browsers that use an SVG icon. The tile has rounded corners (22 %). |
| `src/app/apple-icon.png` | 180 | iPhone and iPad home screen. A full square, because iOS rounds the corners itself. |
| `public/assets/icons/icon-192.png`, `icon-512.png` | 192, 512 | Web app manifest (`src/app/manifest.ts`) |
| `public/assets/icons/icon-maskable-512.png` | 512 | Manifest, `purpose: "maskable"`. Full bleed, with the symbol inside the middle 80 % so a launcher's circle or squircle never cuts it. |

### In code

In the app, use `AppLogo` (`src/components/shared/AppLogo.tsx`). It picks the file and gives it its exact size from `src/constants/logo.ts`, which the script also generates.

`AppLogo` is used in:
- the app header;
- the auth pages (the brand panel uses the white version; phones use the full-colour version above the form);
- the platform console header;
- the 404 page, which uses the app or auth layout.

The email header is in estapath-backend, in `src/utils/template.ts`.

## Checks

The shots are in [shots/](shots/), drawn by `DESIGN_SET=logo npx playwright test -c e2e/design/design.config.ts --project=desktop`.

- `favicon-16-32.png`: the favicon's 16 and 32 px images, enlarged pixel for pixel, and at real size on a light and a dark browser tab. At 16 px the roof and the sun still read; the road softens, as expected at that size.
- `logo-backgrounds.png`: the logo and the symbol on white, on the slate page (`#f8fafc`) and on brand green (white version).
- `logo-mono-and-icons.png`: the one-colour logo, the app icon, the maskable icon cut to a circle, and the social square cut to a circle.
