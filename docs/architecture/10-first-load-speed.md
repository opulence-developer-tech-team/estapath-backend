**File:** `estapath-backend/docs/architecture/10-first-load-speed.md`

# 10. First-visit speed on phones

14 December 2026. This is a design and measurement note for Part C of the 5b prompt.

**These numbers are not the production proof.** They were measured on a laptop:
- production build (the Docker `--profile production` stack);
- the local test database (RUNBOOK, "The local test database");
- Chromium's phone profile with slow 3G throttling (`PERF_LABEL`).

Real phones on real networks will differ. Real production timings come in Phase 8 on staging.

## 1. What a first visit costs

On slow 3G a first visit is mostly three things:
1. downloading about 210–250 KB of gzipped JavaScript;
2. the round trips (about 2 s each under the throttle);
3. the session check (`/auth/me`) and the page's own data request, which used to start only after the JavaScript had run.

The server answers in milliseconds on the local database, so server time is not the problem.

The largest shared pieces, all needed on every signed-in page:

| Piece | Raw | Gzipped |
| --- | --- | --- |
| react-dom | 224 KB | 69 KB |
| Next runtime | 161 KB | 44 KB |
| axios | 66 KB | 24 KB |
| libphonenumber (now lazy) | 115 KB | 27 KB |

## 2. What was done

1. **The session request starts early.**
   - The signed-in layout calls `preloadApi(AUTH_API.ME)` (`src/lib/preloadApi.ts`, using react-dom's `preload` with `as: "fetch"` and credentials).
   - The browser fetches `/auth/me` while the JavaScript downloads. axios's request is then served from that preload, so there is still only one request (checked in a scratch test).
2. **The phone library loads only when it is needed.**
   - `PhoneText` imports `@/utils/phone` lazily. Until it loads, it shows the stored E.164 number.
   - The buyers list, a buyer's page and the dashboard no longer carry it.
3. **Already in place (checked, nothing to change):**
   - Next splits the code by route.
   - The font is self-hosted and preloaded (`next/font`).
   - `/_next/static` files are served gzipped with `Cache-Control: public, max-age=31536000, immutable`.
   - API responses are compressed (`compression` in `app.ts`).
   - Pages themselves are `no-store`, which is right for signed-in money data.

## 3. What was tried and rejected

- **Preloading each page's own data request** (dashboard, collections) from the page:
  - Next runs a page's preload whenever it *prefetches* that page from a link.
  - So the dashboard caused a collections request that nobody used, and the browser warned about an unused preload.
  - Reverted. Only the layout's session preload is safe.
- **Replacing axios with `fetch`:**
  - It would save about 24 KB gzipped.
  - But it means rewriting `useHttp`, its idempotency keys, its retries and its error handling.
  - Not a "safe gain" for this part. It is noted for a later phase.
- **Caching data that doesn't change** (organisation settings, estates):
  - It is small and comes in the same round trip as other data.
  - A cache would risk showing stale money or permission data.
  - Not done.

## 4. JavaScript per route (gzipped, from the build manifests)

Turbopack's build prints no sizes. These figures add up each route's `entryJSFiles` plus the root main files.

| Route | Before | After |
| --- | --- | --- |
| Dashboard | 239 KB | 211 KB |
| Buyers | 239 KB | 211 KB |
| A buyer (`/buyers/[id]`) | 253 KB | 225 KB |
| A sale (`/sales/[id]`) | 213 KB | 213 KB |
| Payments | 211 KB | 211 KB |
| Record a payment | 214 KB | 214 KB |
| Collections | 208 KB | 208 KB |
| Sign in | 212 KB | 212 KB |

## 5. First-visit times (phone, slow 3G, production build, local database)

The time runs from navigation until the page's main content is visible.

| Screen | Before (`c-before`) | After (`c-after`) | Change |
| --- | --- | --- | --- |
| Dashboard | 8,215 ms | 7,676 ms | −539 ms |
| Buyers list | 8,671 ms | 7,666 ms | −1,005 ms |
| A buyer | 9,661 ms | 8,647 ms | −1,014 ms |
| A sale | 7,890 ms | 7,391 ms | −499 ms |
| Payments | 8,157 ms | 7,674 ms | −483 ms |
| Collections | 7,726 ms | 7,174 ms | −552 ms |
| Public estate page | 560 ms | 534 ms | about the same |

Return visits (files already cached) take about 1.5–2.2 s.

## 6. Known small issue

After sign-in, a client navigation into the signed-in layout can send one extra `/auth/me` preload. It is harmless (one small request), and noted here so nobody mistakes it for a loop.

## 7. Later, not in this part

- Replace axios with a small `fetch` wrapper inside `useHttp` (about 24 KB gzipped).
- Measure again on staging with real phones (Phase 8).
