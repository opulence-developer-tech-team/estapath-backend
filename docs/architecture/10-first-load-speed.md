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
  - Not a "safe gain" for this part. It is noted for a later phase (done in Phase 8.1, 18 §A3).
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

- Show each main screen's content before the JavaScript finishes: the design is §8 (not built).
- Replace axios with a small `fetch` wrapper inside `useHttp` (about 24 KB gzipped). **Done in Phase 8.1** (18 §A3).
- Measure again on staging with real phones (Phase 8).

## 8. Content on screen before the JavaScript finishes (design C approved 14 December 2026; built 24 December 2026)

The screens covered: dashboard, buyers, a buyer, a sale, payments and collections.

### 8.1 Why §2 is not enough

- Today a signed-in screen shows nothing useful until all of these happen in the browser:
  1. its JavaScript downloads (210–225 KB gzipped, §4);
  2. `/auth/me` answers;
  3. the screen's own requests answer.
- §2 overlapped step 2 with step 1. Step 1 still takes most of the 7.2–8.6 s (§5).
- The return-visit times show this: with the scripts cached, the same screens reach content in 1.5–2.1 s.
- The public estate page is already rendered on the web server with its data (`src/lib/estatePage.ts`). On the same phone profile it shows its content in 534 ms.

### 8.2 What the web server can see

- **The access cookie reaches the web server.**
  - It is set with path `/` and `COOKIE_DOMAIN` (`src/utils/auth.ts`).
  - In production the app and the API are `app.` and `api.` under one domain (RUNBOOK troubleshooting). Locally both are `localhost`.
  - So the browser sends it with every page request, and the web server can call the API as the user.
  - The web server already has the API's internal address (`API_INTERNAL_URL`, used by the public page).
- **The refresh cookie does not reach it.** Its path is `/api/v1/auth` on the API.
- **The access cookie lasts 15 minutes.**
  - After a longer idle, the page request carries no valid access token.
  - The web server must not refresh the session itself. Refresh tokens rotate, and a reuse is treated as theft (`SessionReuseDetected`). A web-server refresh racing the browser's own refresh could revoke the user's session.
  - So a page opened after 15 idle minutes falls back to today's path (§8.6).

### 8.3 Approaches

| Approach | What the phone sees first | Verdict |
| --- | --- | --- |
| A. Render the whole page on the server and wait for the data before sending anything | Nothing until every API call answers | Rejected. A slow API means a blank screen. Today the menu and skeleton at least show. |
| B. Prerendered static shell (Partial Prerendering) plus streamed data | The shell from the build, at once | Rejected. Next's CSP guide says a prerendered shell can't carry the per-request nonce (`content-security-policy.md`, "PPR is incompatible with nonce-based CSP"). We would have to move to hash-based CSP, which is experimental, for a gain of a few milliseconds of server time. |
| C. **A frame rendered per request, with the data streamed into the same response** | The menu, heading and skeleton, then the content as each part's data arrives | **Recommended** |
| D. `use cache: private` so links prefetch each user's data | Content already in the browser on a tap | Rejected for money screens. The browser keeps the result (five minutes by default), so a balance could be stale after a payment is recorded. On a shared phone the cache must also be cleared at sign-out. |
| E. More client-side preloads | Unchanged: content still waits for the JavaScript | Tried in §3. A page's preload runs when another page prefetches it, and the JavaScript still sets the floor. |

### 8.4 The recommended design (C)

1. **The proxy stays as it is.**
   - It redirects visitors without the hint cookie to sign in.
   - It puts a fresh nonce on every page, so pages are still rendered per request.
2. **The frame streams first.**
   - The signed-in layout renders the app frame (menu, page heading, skeleton) without waiting on anything.
   - The menu's role-dependent items and the user's name sit inside their own `<Suspense>`, fed by the server's `/auth/me`.
   - Following Next's guide (`authentication-with-cache-components.md`, step 2), the layout itself never awaits the session at its top level.
3. **Each screen's data is read inside a `<Suspense>` boundary** by a small server component. The component:
   - reads only the access cookie (`cookies()`);
   - calls the API at `API_INTERNAL_URL` with `cache: "no-store"`, `redirect: "manual"` and a short timeout;
   - for a screen with several requests (a buyer has 6, a sale 3), sends them in parallel.
4. **The existing client components stay and get `initialData`.**
   - With `initialData` they skip their first request.
   - Without it they work exactly as today.
   - `SessionGate` likewise takes the server's session when there is one.
5. **The layout's `/auth/me` preload (§2) moves into the fallback.**
   - When the server already has the session, the browser doesn't fetch it again.
   - When it has none, the preload still helps.
6. **After the first paint nothing changes.**
   - Every write still goes through `useHttp` with its idempotency key.
   - After a write, the screen still refreshes from the API in the browser.
   - Server data is used only for the first paint.

### 8.5 Security

- **Session cookies.**
  - Only the access cookie is forwarded. It goes only to `API_INTERNAL_URL`, which comes from config and never from the request, and redirects are not followed.
  - The web server never sees the refresh cookie and never refreshes.
  - Cookies and the `Cookie` header are never logged. Web-server errors log the path and status only.
  - The hint cookie stays a hint: it is never trusted for anything.
- **Organisation and role scope.**
  - The web server adds no scope of its own.
  - The API decides organisation and role from the token, exactly as it does for the browser today. An id from the address of another organisation's record still gets the API's 404.
  - Role-dependent buttons are hidden from the server's `/auth/me`, as the browser hides them today. That is a convenience; the API is the check.
- **No data cached across users, or kept after the request.**
  - No `use cache` of any kind (plain, remote or private) on signed-in data.
  - Every API call is `no-store`. React's `cache()` is allowed only to share one call within one request.
  - Pages stay `no-store` (§2).
  - Tests check that:
    - two users signed in one after the other each see only their own data;
    - a built page holds no seeded names or amounts outside a request.
- **Money only as saved.**
  - The server passes the API's integer minor units through unchanged to the same components and the same money formatter.
  - The web server adds, converts and rounds nothing.
  - Dates are formatted with the organisation's time zone, as now (`zonedTime`).
  - Anything relative to "now" ("2 days late", the greeting) is worked out once, when the data is read, and passed with it, so the server's clock and the phone's never disagree on screen (§8.11, "Values relative to now").
- **CSP.** The streamed parts are inline scripts from Next and carry the per-request nonce like the rest of the page. No CSP change.

### 8.6 Slow or failing API

The rule is simple: **a screen gets all of its server data or none of it.** With none, it behaves exactly as today. There are no new error screens.

| Case | What the phone shows |
| --- | --- |
| API slow | The frame and skeleton are already on screen. The content streams in when the data arrives. |
| API slower than the timeout (proposed 3 s) | The server stops waiting. The client component loads the data itself once the JavaScript runs, with today's retry and error handling. |
| 401 (access cookie expired or revoked) | The same fallback. `useHttp` refreshes the session in the browser as today. |
| 403, 404, 5xx, network error | The same fallback, so the user sees today's messages. |
| One of a buyer's 6 calls fails | That screen's server data is dropped; the whole screen uses the fallback. A screen never mixes server and browser data for money. |

- The fallback costs one internal call that failed: a few milliseconds when the API is up.
- A web-server log line ("server data used" or "fallback", with the reason) shows in Phase 8 how often each case happens, especially the 15-minute expiry case.

### 8.7 How it fits Next 16 with `cacheComponents`

- **`cookies()` inside a boundary.** With `cacheComponents`, reading `cookies()` outside a `<Suspense>` boundary is a build error. The design reads it only inside the boundaries of step 3.
- **The `instant = false` opt-outs.**
  - Today's layout and pages say `instant = false` (rendered after the session loads in the browser).
  - The opt-out is removed one screen at a time, once that screen reads the session only inside its boundaries. Next's guide recommends that same migration route by route.
  - The layout's opt-out goes last.
- **Prefetching.**
  - With `partialPrefetching` on, a link prefetch carries only the parts that don't depend on the request.
  - So a menu link no longer causes a data request nobody uses, which was the problem in §3.
  - The streamed parts are fetched only when the screen is opened.
- **Nonces and per-request rendering.** Because of the nonce, the frame is rendered per request, not prerendered (§8.3 B). It still streams first, because nothing in it waits.

### 8.8 Effort per screen

Rough working days for one developer, including tests:

| Work | Requests on the server | Effort |
| --- | --- | --- |
| Shared base: the server API helper (cookie forwarding, timeout, fallback), the server session for `SessionGate` and the menu, the layout split, the preload move, unit tests, e2e tests (two users, expired cookie, API down, no data in the built page) | `/auth/me` | 2–3 days |
| Dashboard (built with the base) | 1 | 0.5 day |
| Collections | 1 | 0.5–1 day |
| Buyers list (first page; search and filters stay in the browser) | 1 | 1 day |
| Payments (first page and the market; receipt images stay in the browser) | 2 | 1 day |
| A sale | 3 | 1.5 days |
| A buyer (several panels, each with its own boundary) | 6 | 2 days |
| Measure again (`npm run perf:pages`), walkthrough passes, design shots | – | 1 day |
| **Total** | | **about 9.5–11 days** |

Suggested order: the base with the dashboard, then collections, buyers, payments, a sale and a buyer. Each is one slice, committed when its walkthrough scenarios pass.

### 8.9 Expected first-visit time (phone, slow 3G)

**Estimated before building; the measured figures (24 December 2026, `dc-slice6`) are beside them in the table and in full in §8.12.**

How they were estimated:
1. **Start from the public estate page: 534 ms (§5).**
   - It goes through the same proxy, nonce, font and CSS.
   - On the same profile (400 kbps, 400 ms latency) it shows server-rendered content.
   - So it is the measured cost of "one HTML response with content" on this throttle.
2. **Add the web server's time to call the API.**
   - `/auth/me` and the screen's requests run in parallel.
   - Locally that is a few milliseconds. In production the web server and the API are in the same region (doc 12 §8 hosting plan), well under the 300 ms p95 read budget (RUNBOOK §14).
   - Allowance: 100–300 ms.
3. **Add the extra bytes at slow 3G's 50 KB/s.**
   - The frame's markup is about 5–10 KB gzipped.
   - Each screen's data goes into the page twice: once as HTML, once as the data React needs to take over the page. That is about 5–30 KB gzipped depending on the screen. These sizes are estimates too.
   - So 10–40 KB, or 0.2–0.8 s.

| Screen | Today (§5) | Expected content on screen | **Measured content on screen** | Expected usable (buttons and forms work) | **Measured usable** |
| --- | --- | --- | --- | --- | --- |
| Dashboard | 7.7 s | about 0.9–1.2 s | **2.3 s** | about 7.5 s, when the JavaScript has run | **8.0 s** |
| Collections | 7.2 s | about 0.9–1.3 s | **2.3 s** | about 7 s | **8.0 s** |
| Buyers list | 7.7 s | about 1.0–1.4 s | **2.3 s** | about 7.5 s | **7.0 s** |
| Payments | 7.7 s | about 1.0–1.4 s | **2.4 s** | about 7.5 s | **8.2 s** |
| A sale | 7.4 s | about 1.1–1.5 s | **2.4 s** | about 7.2 s | **8.2 s** |
| A buyer | 8.6 s | about 1.2–1.7 s | **2.3 s** | about 8.4 s | **8.4 s** |

Content came out about 1 s slower than estimated, and "usable" about 1 s later than before on the screens that show ₦ amounts. Both are explained in §8.12.

What these numbers mean:
- **Content shows in about a second.** The time until the screen can be used stays about where it is.
  - Before the JavaScript runs, links still work as plain links.
  - Buttons that need the JavaScript are shown disabled until it runs.
- **They hold only while the access cookie is valid:** a reload, a link opened from a message, or the app reopened within 15 minutes of use.
  - After a longer idle the screen falls back to today's path (§8.6).
  - Keeping access tokens longer would widen that window, but it is a security trade-off. Not recommended; it is the owner's decision.
- **Return visits are expected to drop** from 1.5–2.1 s to about the same 1 s, since the browser no longer waits for `/auth/me` and then the data, one after the other.

### 8.10 Recommendation

Build **C: a frame rendered per request, with each screen's data streamed into the same response.**
- **It keeps the security model.** The API stays the only place that checks the session, organisation and role.
- **No caching.** Nothing is cached, and the CSP is unchanged.
- **Fallback.** Any failure falls back to today's tested browser path.
- **Speed.** It brings content on screen from about 7–9 s to about 1–1.7 s on a slow-3G phone, while the session is fresh.
- **Pacing.** It can ship one screen at a time, starting with the dashboard.

### 8.11 Four requirements added before building (owner, 14 December 2026)

The owner approved design C with four more requirements. They are recorded here before any code, with how each will be met.

#### A. Rate limiting

- **The problem.** The API limits requests per address: 500 a minute, with `trust proxy 1`, so the address is the last `X-Forwarded-For` entry. A call the web server makes arrives from the web server. Without more, every visitor's server-side calls would share one bucket: one busy visitor could use up everyone's limit. The public estate page (`loadEstatePage`) already has this problem.
- **The rule.**
  - The web server passes on the visitor's address in `X-Forwarded-For`.
  - It passes only one value: the rightmost entry of the `X-Forwarded-For` it received. That is the entry the trusted proxy in front of it added. It never passes on the whole header, because the browser can write the rest.
  - Signed-in server calls and the public estate page both do this.
- **The tests**, written to fail first:
  - Two visitors through the web server have separate limits: when one has used up its limit, the other still gets server data.
  - With a proxy in front, a browser that sends a made-up `X-Forwarded-For` list still counts against its own address.
- **What is not protected without a proxy in front (local runs).**
  - `next start` fills in `X-Forwarded-For` from the connection only when the request has none (Next's `base-server`).
  - So with no proxy, a browser that sends its own header picks the address the API counts its server-side calls against.
  - The API itself (`trust proxy 1`) already trusts that header from anyone who can reach it directly. Locally nothing else is exposed.
  - In staging and production a proxy must stand in front of both the web server and the API.
- **Phase 8 note.** Confirm the proxy hops on staging for both the web server and the API. Each must see the visitor in the last `X-Forwarded-For` entry. If the web server's calls reach the API through a proxy too, the API must count one more hop, or every visitor shares the web server's bucket again.

#### B. No stale data

- **Server data is for the first paint only, used once.** Returning to a screen (the menu, a link, Back) reads again, as it does today.
- **How.**
  - Each server read carries a one-time token.
  - The screen uses the server's data only if that token has not been used in this tab before. Otherwise it reads in the browser, as today.
  - That covers Back to a screen whose server answer Next kept, and a screen Next kept mounted but hidden (`Activity`, `cacheComponents`).
  - A kept-but-hidden screen also drops its data when it is hidden. Coming back shows the skeleton until the new read arrives, so an old money figure is never shown as current.
- **The test, for each of the six screens:** change something, leave, come back, and see the new figure.

#### C. One data request per screen view

- **On a first load and on an in-app tap, either the web server or the browser reads, never both.**
  - The screen's client component gets the server's data and skips its own first request.
  - When the server falls back, the browser makes the request instead.
- **A link prefetch makes no data call.**
  - Every server read awaits `connection()` first. During any prerender, including the per-session prefetch partial prefetching makes of a route that reads cookies, `connection()` never resolves (Next's `connection.js`), so the read never starts.
- **Proof comes from the API's request log, not only from the browser.** Server calls never show in the browser. `npm run perf:pages` and the walkthrough bracket each screen view with two marker requests and count every call the API logged in between.
- **In-app taps must not get slower than today.** The in-app figures are measured before and after each slice.

#### D. Sign-out and shared phones

- After sign-out, Back shows nothing of the old user.
- A second user signing in in the same browser sees only their own data. The test signs in as another company, then as a rep.
- A server answer kept by Next carries a token that is already used, so it is never shown again (B). The account itself comes from the server's `/auth/me` for that request only.

#### How these are tested where the API can't be made to fail on purpose

- Several existing tests hold back or fail the browser's first read: the buyers-list race test, the loading-shape design shot and others. With server data, the browser no longer makes that read, so those tests would stop testing anything.
- The API's test-support routes get a fault switch. It exists only where the test outbox does (`ENABLE_TEST_OUTBOX`, refused in production), and it applies only to the web server's calls (their `User-Agent` is `estapath-web`).
- With it, a test makes the web server's read fail, slow or drop. The screen falls back, and the test's own browser fault then applies as before. The same switch drives the fallback tests of §8.6.

#### Values relative to "now"

- The greeting ("Good morning") and relative times ("2 days late") are worked out once, at the moment the data was read: on the server for server data, in the browser for browser data.
- They are passed with the data and never worked out again while the page starts in the browser.
- So the server's HTML and the browser's first render are the same, and the phone never shows one value and then another.
- This makes §8.5's last money point concrete. The greeting must be in the server's HTML, because it is the dashboard's heading.

### 8.12 What was built and measured (24 December 2026)

**Built**, one slice per screen, in this order: dashboard (with the shared base), collections, buyers list, payments, a sale, a buyer. Each screen's page reads on the web server (`readOnServer`: the access cookie only, to `API_INTERNAL_URL` only, redirects not followed, 3 s, all or none), streams the screen in with the HTML, and hands the answer to the screen once (a one-time token). Anything that fails falls back to the browser's read, as before. The buyer page reads in two steps (its estates and campaign only if it has them) inside the same 3 s (`readInTwo`).

**Measured** with `npm run perf:pages` (phone profile, slow 3G, production build, local database). "Content" is the screen's main content visible. "Usable" is the scripts having run and a button responding. They are different moments and are never reported as one.

| Screen | Content, first visit (before → after) | Usable (before → after) | Return visit, content | In-app tap | First visit with an expired access cookie |
| --- | --- | --- | --- | --- | --- |
| Dashboard | 7,643 → 2,372 ms | 6,738 → 8,022 ms | 1,575 → 939 ms | 2,371 → 941 ms | 8,186 → 8,479 ms |
| Collections | 7,664 → 2,365 ms | 6,537 → 8,030 ms | 1,485 → 980 ms | 806 → 814 ms | 8,179 → 8,236 ms |
| Buyers list | 7,671 → 2,358 ms | 6,766 → 6,993 ms | 1,469 → 890 ms | 810 → 815 ms | 8,168 → 8,700 ms |
| Payments | 7,658 → 2,360 ms | 6,737 → 8,071 ms | 1,545 → 889 ms | 811 → 810 ms | 8,177 → 8,699 ms |
| A sale | 7,367 → 2,345 ms | 6,680 → 8,082 ms | 1,894 → 926 ms | 818 → 833 ms | 8,394 → 8,416 ms |
| A buyer | 8,710 → 2,354 ms | 7,081 → 8,450 ms | 2,063 → 893 ms | 1,628 → 832 ms | 9,692 → 9,726 ms |
| Public estate page | 557 → 560 ms | – | 546 → 542 ms | – | – |

Labels: before `dc-before`, after each slice `dc-slice1` … `dc-slice6`, and on the final build `dc-final` (the "after" column; `estapath-frontend/perf-results/`). Every slice kept the dashboard under the budget (2,312 to 2,450 ms). Single runs move by about ±0.1 s in content and in-app times and ±0.4 s with an expired cookie (`dc-slice6` against `dc-final`).

**The budget.** Content within 2.5 s on a first visit with a fresh session is enforced: `pageSpeed.spec` fails the run when a screen in `SERVER_FIRST_SCREENS` misses `CONTENT_BUDGET_MS` (2,500 ms). All six meet it on the final build, with 128 to 155 ms to spare.

**Why content takes 2.3 s, not about 1 s.** The HTML now carries the frame, the screen and the data React needs to take over (each screen's data twice). On slow 3G's 50 KB/s, that and the CSS and font files take about 2.3 s. The estate page is smaller.

**Why "usable" is later on five screens** (closed on 24 December 2026: "₦" is now drawn by the system font; measured in §8.13).
- The screens that show money now draw "₦" before the scripts arrive. "₦" (U+20A6) is in Inter's latin-ext file, not its latin file, so the browser downloads that 58 KB file in the middle of the script download. Before, it came after.
- The proof: the buyers list, which shows no amount, is only 0.2 s later (7.0 s). With that font file blocked, the dashboard's usable time was 7.2 s instead of 8.2 s (measured while building slice 1).
- The fix is a font file holding only "₦" (a few hundred bytes), or "₦" drawn in a system font. Making the subset file needs `fonttools`, which could not be installed here. It is the owner's call, since it changes how "₦" looks or needs a new tool.
- Until then the buttons work about 1.3 s later than before on a first visit, but they are shown disabled until then, so nothing is lost by tapping early.

**In-app taps** are no slower on any screen (within ±15 ms, a single run's spread), and faster on the dashboard (2.4 s → 0.9 s) and a buyer (1.6 s → 0.8 s).

**Expired access cookie** (the first visit after 15 minutes away): up to 0.5 s slower on three screens, about the same on the others. The web server sees no access cookie, logs a fallback straight away and sends the skeleton, and the browser refreshes once and reads as before. The extra time is the larger frame. The session is never revoked (tested).

**Extra reads, with their reasons** (calls the API receives per view; query budgets themselves did not change):
- Payments, a sale and a buyer read the organisation's market (number format) on the web server with the screen, in parallel. On an in-app tap the browser used to have it already. Without it the server can't render amounts in the right format, so the first paint would differ from the browser's.
- A buyer's page reads `/auth/me` on the web server to know whether the team list may be read (Owner/Admins only). On a full load it is the layout's read, shared (`cache()`). On an in-app tap it is one more small read.
- One data request per view still holds: the web server or the browser reads each screen's data, never both (proved from the API's log in `serverData.spec`, `perf:pages` and walkthrough scenarios 69–70).

**Rate limiting (A).** The web server passes on only the rightmost `X-Forwarded-For` entry, on every signed-in server read and on the public estate page. Tests: two visitors keep separate limits; a made-up `X-Forwarded-For` list sent by the browser can't pick its own address when a proxy is in front. **Not protected without a proxy in front (local runs):** `next start` fills in the header from the connection only when the request has none, so a browser that sends its own header chooses the address its server-side calls are counted against. **Phase 8:** confirm the proxy hops on staging for both web and API (§8.11 A).

**Found and fixed while verifying** (each with a test that failed first):
- **A response that never ended.** When one of a screen's server reads failed while another was still out (a rep without payments opening Payments: 403 beside the market read), stopping the other read left about 1 in 50 of the web server's responses open after their last byte. The page was drawn and worked, but never finished loading (the tab kept spinning; Playwright's `goto` timed out). A failure no longer stops the other reads; they end within the same 3 s anyway. Measured 0 in 300 afterwards, against 3 to 5 in 150 before (`serverData.spec`, "a screen whose read fails part-way still finishes every response", and a unit test).
- **The header's search field took typing before the scripts ran**, which would then be lost. It is disabled until they run, like every other control (design shots: `enabledBeforeScripts` is 0 on all six screens).
- **The buyers list's stage chips, disabled before the scripts, left their scrolling row with nothing to focus** (axe `scrollable-region-focusable`). The row takes focus until the scripts run.
- **"Read a receipt" looked live while disabled** (a label for a file field). It is drawn grey while its field is disabled, at 5.4:1.
- **A menu opened before the session arrived closed by itself.** The signed-in layout shows a placeholder frame while the web server reads the session, then swaps in the real one, and anything opened in the placeholder (More, the search, the account menu) went with it. Found by walkthrough step 6.13 (More, then "Support access", on a phone). The placeholder frame's buttons and fields are now disabled until the real frame arrives; its links still work (`serverData.spec`, "a menu opened while the signed-in frame is still arriving stays open").
- **Not design C, found by a full run:** a rejected AI suggestion could come back when rejecting quickly (a late list read). Fixed separately.

**Verification (24 December 2026, final build: frontend bbc275c, backend unchanged since 35b79b9).** Four full walkthrough passes on the local database from the reset, zero failed steps counted from the results JSON: production phone 590/590, production desktop 593/593, development phone 590/590, development desktop 593/593 (phase 5 includes scenarios 69–73 for design C). The Atlas check (production, phone, `DB_PRIVILEGE_CHECK=true`) passed 118 of 120 steps; the other two (70.7 and 73.1, "one read per view") were the web server's read of a sale's payments taking over 3 s on the distant test database, so it fell back to the browser as §8.6 intends (its log: `fallback - reason: [timeout] - screen: [sale] - path: [/api/v1/sales/:id/payments]`). Accepted under rule B; no figure was wrong. That read takes 2.1–3.0 s on Atlas from here, so production must keep the API next to the database (§8.6), or the sale page will often fall back.

**Where the walkthrough can't reach.** The Docker stacks have no fault switch (`ENABLE_TEST_OUTBOX` is off there), so the walkthrough covers the expired cookie, a revoked session, a 403 and a 404. The slow (over 3 s), down, 5xx, dropped-connection and one-of-several-failing cases are covered by `serverData.spec` against the real API with the fault switch.

### 8.13 "₦" in the system font (24 December 2026)

**The change** (frontend 6c8f3b0). In `src/app/globals.css`, the four `Inter-latin-ext` faces (Regular, Medium, SemiBold, Bold) no longer cover U+20A6: `U+20A0-20AB` became `U+20A0-20A5, U+20A7-20AB`. No face covers "₦", so the browser draws it with the system font next in each `--font-inter-*` stack. The rest of the range is unchanged, so ṣ, ǹ and the other letters of names still use Inter. No `@font-face` with `src: local(...)` was added: when the named font isn't on the device, Chromium falls back to the other matching face and downloads latin-ext after all (the owner's instructions record this trial in Chromium: the range change alone stopped the download, the `local()` version did not).

**Tests, each failing first:**
- `tests/unit/fonts.test.ts`: no `@font-face` range covers U+20A6, and every latin-ext face still covers U+1E63 (ṣ) and the other currency signs. It failed on the old CSS: all four latin-ext faces covered "₦".
- `e2e/fonts.spec.ts`: a seeded sale (amounts in "₦", no accented letters, checked on the page) must not request `Inter-latin-ext.woff2`. It failed on the old CSS (requested `Inter-latin.woff2` and `Inter-latin-ext.woff2`). A QA buyer named "QA Aṣake Font …" must still request it, and does, before and after.

**Measured** with `npm run perf:pages` (production build, local database, phone on slow 3G), three runs on the code before the change (`naira-before-1` to `-3`) and three after (`naira-after-1` to `-3`), the same machine, one after another, nothing else using the stack. `perf:pages` now also records the font files each view requested, their bytes, and the characters on screen that a latin-ext face covers (frontend a778669).

| Screen | Usable before design C (`dc-before`, target) | `dc-final` | Before the fix: runs 1, 2, 3 (median) | After the fix: runs 1, 2, 3 (median) | After − target | Result |
| --- | --- | --- | --- | --- | --- | --- |
| Dashboard | 6,738 ms | 8,022 ms | 8,200, 8,136, 8,120 (8,136) | 6,936, 6,968, 6,987 (6,968) | +230 ms | **MISS** |
| Collections | 6,537 ms | 8,030 ms | 8,079, 8,101, 8,066 (8,079) | 7,076, 6,943, 6,957 (6,957) | +420 ms | **MISS** |
| Buyers list | 6,766 ms | 6,993 ms | 7,017, 6,944, 7,018 (7,017) | 7,074, 6,967, 6,928 (6,967) | +201 ms | **MISS** |
| Payments | 6,737 ms | 8,071 ms | 8,178, 8,072, 8,086 (8,086) | 7,092, 6,967, 6,990 (6,990) | +253 ms | **MISS** |
| A sale | 6,680 ms | 8,082 ms | 8,201, 8,187, 8,091 (8,187) | 6,946, 6,943, 6,958 (6,946) | +266 ms | **MISS** |
| A buyer | 7,081 ms | 8,450 ms | 8,368, 8,400, 8,468 (8,400) | 7,292, 7,377, 7,248 (7,292) | +211 ms | **MISS** |

| Screen | Content, first visit: before → after (median ms) | Return visit | In-app tap | latin-ext requested (before → after, 3 runs each) | Font bytes downloaded (before → after) |
| --- | --- | --- | --- | --- | --- |
| Dashboard | 2,350 → 2,357 | 909 → 928 | 1,009 → 975 | YYY → NNN | 93.1 KB → 35.2 KB |
| Collections | 2,355 → 2,360 | 934 → 929 | 807 → 806 | YYY → NNN | 93.1 KB → 35.2 KB |
| Buyers list | 2,341 → 2,347 | 919 → 982 | 814 → 820 | NNN → NNN | 35.2 KB → 35.2 KB |
| Payments | 2,338 → 2,354 | 938 → 931 | 808 → 809 | YYY → NNN | 93.1 KB → 35.2 KB |
| A sale | 2,340 → 2,359 | 934 → 925 | 824 → 817 | YYY → NNN | 93.1 KB → 35.2 KB |
| A buyer | 2,364 → 2,353 | 936 → 933 | 840 → 827 | YYY → NNN | 93.1 KB → 35.2 KB |

All runs, every visit kind (content / usable ms):
- before 1 (`naira-before-1`): Dashboard 2,350/8,200, return 895, tap 1,048, expired 8,185; Collections 2,355/8,079, return 975, tap 806, expired 8,186; Buyers list 2,341/7,017, return 906, tap 808, expired 8,715; Payments 2,090/8,178, return 938, tap 808, expired 8,320; A sale 2,340/8,201, return 1,044, tap 821, expired 8,416; A buyer 2,352/8,368, return 897, tap 840, expired 9,686
- before 2 (`naira-before-2`): Dashboard 2,334/8,136, return 937, tap 965, expired 8,663; Collections 2,347/8,101, return 934, tap 807, expired 8,104; Buyers list 2,331/6,944, return 919, tap 814, expired 8,659; Payments 2,338/8,072, return 903, tap 807, expired 8,688; A sale 2,330/8,187, return 932, tap 824, expired 8,403; A buyer 2,380/8,400, return 943, tap 825, expired 9,223
- before 3 (`naira-before-3`): Dashboard 2,376/8,120, return 909, tap 1,009, expired 8,669; Collections 2,362/8,066, return 903, tap 849, expired 8,122; Buyers list 2,353/7,018, return 964, tap 822, expired 8,676; Payments 2,349/8,086, return 989, tap 834, expired 8,676; A sale 2,349/8,091, return 934, tap 874, expired 8,383; A buyer 2,364/8,468, return 936, tap 845, expired 9,199
- after 1 (`naira-after-1`): Dashboard 2,359/6,936, return 922, tap 946, expired 8,694; Collections 2,360/7,076, return 939, tap 804, expired 8,401; Buyers list 2,347/7,074, return 1,191, tap 832, expired 8,671; Payments 2,395/7,092, return 945, tap 809, expired 8,685; A sale 2,358/6,946, return 953, tap 817, expired 8,450; A buyer 2,350/7,292, return 938, tap 831, expired 9,241
- after 2 (`naira-after-2`): Dashboard 2,346/6,968, return 928, tap 975, expired 8,183; Collections 2,346/6,943, return 929, tap 807, expired 8,073; Buyers list 2,392/6,967, return 934, tap 820, expired 8,670; Payments 2,343/6,967, return 931, tap 812, expired 8,685; A sale 2,359/6,943, return 903, tap 822, expired 8,408; A buyer 2,353/7,377, return 933, tap 827, expired 9,260
- after 3 (`naira-after-3`): Dashboard 2,357/6,987, return 935, tap 1,312, expired 8,689; Collections 2,379/6,957, return 908, tap 806, expired 8,110; Buyers list 2,341/6,928, return 982, tap 811, expired 8,672; Payments 2,354/6,990, return 923, tap 805, expired 8,735; A sale 2,387/6,958, return 925, tap 813, expired 8,395; A buyer 2,395/7,248, return 914, tap 826, expired 9,186

- **latin-ext is no longer requested on any of the six screens.** None of the seeded screens shows a character that needs it (the "latin-ext chars" list is empty on every first visit after the change). A screen showing a name with ṣ, ǹ or similar still requests it, as it should.
- **Content within 2.5 s:** all six, 2,341–2,395 ms in every run (the budget is enforced by `pageSpeed.spec`).
- **Return visits and in-app taps** are unchanged within a run's spread (in-app taps ±40 ms; one return visit of the buyers list took 1,191 ms in run 1 and 934 and 982 ms in the others).
- **"Usable" moved 1.0–1.2 s earlier on the five "₦" screens**, but **all six are still 201–420 ms later than before design C**, so each is reported as a **MISS** against that target.

**Why the remaining 0.2–0.4 s: the larger HTML.** A trace of one first load per screen (the DevTools network log, phone, slow 3G), once with a fresh session and once without the access cookie (the web server then sends the skeleton without data, close to the page before design C):

| Screen | HTML (compressed), with data / skeleton | JavaScript | Last script finished, with data / skeleton | Usable, with data / skeleton |
| --- | --- | --- | --- | --- |
| Dashboard | 19.0 / 5.5 KB | 218.4 KB | 6,712 / 6,453 ms | 7,048 / 7,581 ms |
| Collections | 16.6 / 5.5 KB | 215.1 KB | 6,598 / 6,389 ms | 6,787 / 7,520 ms |
| Buyers list | 20.4 / 5.5 KB | 218.1 KB | 6,682 / 6,454 ms | 7,014 / 7,655 ms |
| Payments | 17.9 / 7.2 KB | 218.5 KB | 6,653 / 6,481 ms | 6,944 / 7,729 ms |
| A sale | 17.8 / 5.6 KB | 220.0 KB | 6,687 / 6,536 ms | 7,017 / 7,704 ms |
| A buyer | 19.3 / 7.4 KB | 233.0 KB | 6,950 / 6,774 ms | 7,188 / 7,936 ms |

- The page now carries 11–15 KB more HTML: the screen and the data React needs to take over (each screen's data twice, §8.12). Slow 3G here is 400 kbit/s (50 KB/s), so that is about 0.22–0.30 s more before the scripts can finish, and the last script does finish 0.15–0.26 s later than without the data.
- Without the data the scripts finish sooner, but the screen then reads its data in the browser, so "usable" (a button responding once the screen is drawn) comes later still (the right-hand column).
- The JavaScript is the same size as or smaller than before design C (dashboard 239 → 246 KB, buyers list 267 → 241 KB, a buyer 254 → 263 KB, from `dc-before` and `naira-after-2`), so it is not the cause.
- Collections' gap (+420 ms) is larger than its extra HTML explains (about 0.22 s). Its target, `dc-before`, is a single run, and the lowest of the six (6,537 ms); the rest of that gap is not explained by the trace.

No other speed work was started; the owner decides at the Stage 1 review.

**The owner's decision (24 December 2026).** The remaining 201–420 ms is accepted as the cost of design C showing the content about 5 seconds sooner. The MISS stays recorded as above, and no other speed work is done in 5d. So that it can't slip further, `pageSpeed.spec` fails when first-visit "usable" on the phone profile goes over **7,300 ms** (dashboard, collections, buyers list, payments, a sale) or **7,600 ms** (a buyer). **These are limits against getting worse, not the goal:** the slowest runs after the fix were 7,092 and 7,377 ms. The goal is still the time before design C; the way there is to cut the JavaScript sent on a first visit (about 215–233 KB compressed, the largest part of the time to usable), measured on staging in Phase 8 (PROJECT_SPEC §13, Phase 8 notes).

**How it looks** (design shots, `DESIGN_SET=design-c DESIGN_SHOTS=naira` and `DESIGN_SET=naira`, in `docs/design/design-c/naira` and `docs/design/naira/after`):
- On this machine (macOS, Chromium) "₦" is drawn by **.SF NS Regular**, Apple's system font, **at every weight**: Chromium names `.SFNS-Regular` for the sign at 400, 500, 600 and 700 (`CSS.getPlatformFontsForNode`), while the digits are Inter Regular, Medium, SemiBold and Bold. Each weight's Inter is its own font family, so the system font behind it is asked for at its normal weight. Phones use their own system font: Roboto or the maker's font on Android, SF on iPhone. (Corrected 24 December 2026: this paragraph and the next first said the sign's weight follows the digits'. It doesn't.)
- In the close-up of "₦79,000,000" at weights 400, 500, 600 and 700 and at every money size (12, 14, 16, 18, 20, 24 and 30 px): a real glyph at every size and weight (no box), on the digits' baseline. **Its weight does not follow the digits':** at 30 px the sign is drawn identically at 400, 500, 600 and 700, so beside bold digits it looks lighter than they are; beside regular digits it matches. Inter's own "₦" was wider with heavier bars, so amounts are a few pixels narrower. No amount wraps or is cut off (checked by code: 0 of 28 per size). The fix stays as it is; checking "₦" on a real Android phone and a real iPhone is a Phase 8 item (PROJECT_SPEC §13).
- The six screens, skeleton, before the scripts and streamed, on phone, tablet and desktop: 0 axe violations, 0 small touch targets, 0 missing "e.g." examples, 0 clipped figures, nothing under the FAB, 0 controls enabled before the scripts.
- **Layout shift** after a first load: 0 on five screens. Payments shows 0.0017–0.0116 (a card moving about 0.2 s in), and the same figure with the old CSS put back (rerun with the served CSS rewritten to the old range: 0.0038 on a phone and 0.009–0.012 on a tablet, both ways), so it is not from this change. It is well under 0.1, the usual "good" mark.
- The shots looked right, so preloading latin-ext was not tried.

**A build that kept the old CSS.** One `next build` (in the e2e run straight after the edit) served the old range, though it ran after the change; the next build had the new range. Its cause wasn't found; the Turbopack cache in `.next/cache` is the likely place. The Docker image builds without `.next` (`.dockerignore`), and the stack measured here served the new range (checked before measuring).


### 8.14 How a speed check is judged: three phone runs, the median (owner, 25 December 2026)

**The rule.** A speed check is **three phone runs**. Each screen's **median** "usable" time, over the three runs, is held to its limit: 7,300 ms (dashboard, collections, buyers list, payments, a sale), 7,600 ms (a buyer), 7,500 ms (the daily list, since 27 December 2026, §8.16), 7,500 ms (each of the seven Phase 7 screens, since 28 December 2026, §8.17) and 7,500 ms (each of the four Phase 7b screens, since 29 December 2026, §8.18). **On 30 December 2026 every limit was lowered, to between 5,900 and 6,400 ms (§8.19).** **These are limits against getting worse, not the goal.** Every run is reported, not only the median. Content within 2.5 s on a first visit is still checked **on every run**: one run over it fails the check.

**Why.** On this machine a single run moves by about ±0.2 s in "usable". In the closing-fix runs (25 December 2026) each of three runs had one or two screens just over a limit, a different screen each time, while no screen's median was over. One run judged alone fails on noise and says nothing about the code. The median of three is not moved by one slow run, but a screen that really got slower moves it.

**How.** `npm run perf:phone` in the frontend runs the phone project three times (`PHONE_RUNS` in `e2e/perf/limits.ts`; Playwright's `repeatEach`), writing `<label>-1-phone.json` to `<label>-3-phone.json`, then the `phone-median` project (`medians.spec.ts`), which runs even when one of the runs failed. It prints every run and the medians, writes `<label>-medians-phone.json`, and fails when a median is over its limit or when there are not exactly three runs. A single run over a usable limit is logged, not failed. The unit test `tests/unit/perfLimits.test.ts` checks the median, the refusal of any number of runs other than three, and that the closing-fix runs pass under this rule while their single runs did not. The desktop check stays one run (`npm run perf:pages -- --project=desktop`).

**When a check fails (owner, 26 December 2026).**
- **Once more, in full.** A failed check may be run again once, and both are reported: `PERF_RECHECK_OF=<first label> PERF_LABEL=<new label> npm run perf:phone`. If the second fails too, or the same screen misses the content limit again, it is a real miss: find the cause. The command refuses a third check, a second check of one that passed, and a label used before.
- **What the machine was doing.** Each run records the load average, the number of cores and the free memory before every screen (`machine` in the results JSON), so "the machine was slow" can be shown and not guessed. On a Mac, "available" also counts the memory macOS can hand back at once, because "free" alone is always near nothing.
- **What is kept of a slow visit.** Two files for any first visit over 2.5 s, in `perf-results/traces/`, which is never committed: they hold the test session's cookies. The `.zip` has the actions (Playwright's trace) and the `.har` has every request with its start, wait and length, without the answers' bodies (a browser's network panel opens it). Screenshots and page snapshots are left out, because taking them would slow the visit being timed.
  - **Corrected 27 December 2026.** Until then only the `.zip` was kept, and this page said it held the requests. It didn't: Playwright records requests in a trace only when it also takes page snapshots. Found by proving it on the live stack (Phase 6, item 2.5). `npm run perf:pages -- --project=kept-visit` checks it.
- **Return visits and in-app taps** are reported as the median of the three runs (`<label>-revisits-phone.json`). If a median is over 1.5 s, or any single one is over 3 s, the report names the cause or says it is not known. This is a report, not a pass or fail limit.
- **The result** of each check is in `<label>-check-phone.json`: the screens over the content limit with their run, the medians over, and which check it runs again.

On the two checks of 25–26 December (`final`, then `final-b`) these rules give: "final failed and final-b passed: report both". They also flag return visits nobody had named: "A sale" once at 6,680 ms, "Imported messages" once at 3,077 ms, and "Chat review" with a median of 1,951 ms and then 1,928 ms. Their causes are not known.

**"A buyer" is the first screen to fix in Phase 8.** Its usable time on a phone's first visit has moved from 7,292 ms (5d Stage 1) to 7,469 ms (Stage 2 median) to 7,513 ms (the median of the six closing-fix runs), against its 7,600 ms limit (PROJECT_SPEC §13, Phase 8 notes).

### 8.15 A 4G profile, report only (owner, 26 December 2026)

Slow 3G is the hard case the limits are set against. Beside it, `PERF_LABEL=<label> npm run perf:4g` runs the same phone screen and the same screens three times on Chrome DevTools' own **Fast 4G** preset and reports each screen's median content and usable time.

| Value | Chrome's source | As set |
| --- | --- | --- |
| Download | `9 * 1000 * 1000 / 8 * .9` | 1,012,500 bytes a second |
| Upload | `1.5 * 1000 * 1000 / 8 * .9` | 168,750 bytes a second |
| Delay | `60 * 2.75` | 165 ms |

Source: `Fast4GConditions` in [`front_end/core/sdk/NetworkManager.ts`](https://raw.githubusercontent.com/ChromeDevTools/devtools-frontend/main/front_end/core/sdk/NetworkManager.ts), main branch, read 26 December 2026.

- **No pass or fail limit.** It is for judging what most buyers' and reps' phones see.
- **Its files are apart:** `perf-results/4g/<label>-<n>-phone-4g.json` and `<label>-medians-phone-4g.json`. A slow-3G check never reads that folder, and the command refuses a label used before.
- **It slows the network only, not the processor.** A cheap phone runs the page's scripts more slowly than this Mac, so its usable times will be longer than these.

### 8.16 Phase 6: the message box loads when it is asked for (27 December 2026)

**What went wrong.** Phase 6 put "Send a message" on the buyer's page. Its message box (13.8 KB compressed) came with every visit, though most visits never open it. "A buyer", already the slowest screen, then failed its limit twice: 7,607 ms (`p6-final-b`) and 7,612 ms (`p6-final-c`, its one recheck), against 7,600 ms.

**The fix.** The page has only the card and its button. The message box loads on the first tap, or at once when an earlier message still waits for "Did you send it?". With no connection, the tap says so and the button stays. The e2e test "the buyer's page leaves the message box's scripts until it is asked for" failed first (expected 0 scripts before the tap, received 1).

**Every phone check of Phase 6** (production, slow 3G, first visit, usable in ms; the median of three runs):

| Check | Dashboard | Collections | Buyers list | Payments | A sale | A buyer | Result |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Limit | 7,300 | 7,300 | 7,300 | 7,300 | 7,300 | 7,600 | |
| `p6-final` (before the fix) | 6,932 | 6,839 | 6,919 | 6,824 | 6,865 | 7,497 | passed |
| `p6-final-b` (before the fix) | 6,991 | 6,766 | 6,906 | 6,816 | 6,837 | **7,607** | **failed** |
| `p6-final-c` (recheck of `-b`) | 6,992 | 6,845 | 7,084 | 6,901 | 6,848 | **7,612** | **failed** |
| `p6-fixed` | 7,035 | 6,822 | 6,933 | 6,843 | 6,897 | 7,471 | passed |
| `p6-end` (final code) | **7,476** | 6,827 | 7,009 | 6,859 | 7,010 | 7,442 | **failed** |
| `p6-end-b` (recheck of `p6-end`) | 7,013 | 6,827 | 6,925 | 6,808 | 6,867 | 7,486 | passed |

**`p6-end`, the failure on the final code.** The dashboard's three runs were 7,476, 6,994 and 7,788 ms, and its content came at 2,554, 1,863 and 2,580 ms (the limit is 2,500 on every run). What the kept requests show for the two slow runs:
- the server answered in 417 and 439 ms, of which 400 is the set delay;
- the scripts had all arrived by about 6.7 and 6.8 s, and the page was usable 0.8 to 1.0 s later;
- the good run between them downloaded the same number of script bytes as `p6-fixed` (258,057), so the page had not grown.

The extra time was therefore in the browser, on this Mac. **What kept it busy is not known.** The full recheck passed on every screen and every run.

**The daily list's limit is 7,500 ms** (owner, 27 December 2026; `USABLE_LIMIT_MS` in `e2e/perf/limits.ts`). Its medians were 7,166 (`p6-final`), 7,173 (`p6-fixed`) and 7,170 ms (`p6-end`), before it had one. **This is a limit against getting worse, not the goal:** Phase 8 cuts the first visit's JavaScript.

**Slow return visits and taps, and their causes** (`p6-end` medians):
- Chat review and Imported messages, coming back: 1,926 and 1,912 ms. These two screens are not built the design C way, so the browser reads their data after the scripts have started.
- The first tap to Chat review: about 2.1 s, because it downloads 26 KB of the screen's scripts. Later taps take 0.8 s.
- The first tap to the daily list: 1.7 s, for the same reason. Later taps take 0.8 s.

**For Phase 8.** The largest script a buyer's page still loads without needing it is the receipt-reading card (22 KB, Phase 5c). Loading it on the first tap, as here, is the next step for that screen.

### 8.17 Phase 7's speed checks (27–28 December 2026)

Production, phone, slow 3G, first visit, in ms: three runs' content, and the median "usable". Content is held to 2,500 in every run.

| Screen | `p7-a` content | usable | `p7-b` content | usable | `p7-c` content | usable | Usable limit |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Dashboard | 2,324 · 2,352 · 2,406 | 6,901 | 2,406 · 2,323 · 2,339 | 7,217 | 2,324 · 2,333 · 2,433 | 7,000 | 7,300 |
| Collections | 1,862 · 2,518 · 2,002 | 6,961 | 2,383 · 2,334 · 2,355 | 6,829 | 2,327 · 2,035 · 2,337 | 6,753 | 7,300 |
| Buyers list | 2,345 · 2,338 · 2,060 | 6,970 | 1,880 · 2,040 · 2,333 | 7,003 | 2,337 · 2,329 · 2,346 | 6,942 | 7,300 |
| Payments | 2,351 · 2,354 · 2,428 | 7,298 | 2,347 · 2,345 · 2,331 | 6,843 | 2,335 · 2,343 · 2,367 | 6,779 | 7,300 |
| A sale | 2,347 · 2,340 · 2,362 | 6,859 | 2,405 · 2,339 · 2,351 | 6,942 | 2,333 · 2,380 · 2,432 | 6,921 | 7,300 |
| A buyer | 1,894 · 1,890 · 2,356 | 7,502 | 2,364 · 2,384 · 2,320 | 7,451 | 2,460 · 1,904 · 1,879 | 7,456 | 7,600 |
| Daily list | 2,347 · 1,973 · 2,360 | 7,183 | 2,335 · 1,767 · 2,340 | 7,249 | 2,345 · 2,307 · 2,358 | 7,154 | 7,500 |
| Performance | 2,340 · 3,484 · 2,345 | 7,115 | 2,663 · 2,340 · 2,348 | 7,154 | 2,318 · 2,345 · 2,344 | 7,163 | 7,500 * |
| Performance: Collections | 2,372 · 1,844 · 1,838 | 7,182 | 2,357 · 2,347 · 2,336 | 7,143 | 2,331 · 2,320 · 2,319 | 7,097 | 7,500 * |
| Performance: Reps | 2,295 · 1,900 · 1,835 | 7,085 | 2,338 · 2,333 · 2,334 | 7,043 | 2,336 · 2,324 · 1,832 | 7,042 | 7,500 * |
| Performance: Sources | 2,358 · 2,334 · 2,415 | 7,214 | 2,374 · 2,324 · 2,340 | 7,116 | 2,319 · 2,412 · 2,327 | 7,084 | 7,500 * |
| Performance: AI | 2,333 · 2,430 · 2,495 | 7,123 | 2,348 · 2,058 · 2,348 | 7,068 | 2,338 · 2,354 · 1,848 | 7,013 | 7,500 * |
| Behind a figure | 2,366 · 2,355 · 1,878 | 7,071 | 2,457 · 1,938 · 1,987 | 7,012 | 2,368 · 2,335 · 2,341 | 6,910 | 7,500 * |
| My figures | 1,893 · 2,369 · 1,935 | 7,144 | 2,364 · 2,347 · 2,378 | 7,172 | 2,336 · 1,826 · 2,319 | 7,130 | 7,500 * |

- **`p7-a` failed** (before the change of whose an enquiry is, 16 §7.3): content, Performance 3,484 and Collections 2,518, both in run 2. Its power mode wasn't recorded.
- **`p7-b` failed** (final code): content, Performance 2,663 in run 1. The Mac was in Low Power Mode when it started and out of it when the phone runs ended. Desktop passed.
- **`p7-c` passed**, the one full recheck of `p7-b`, on the same code with Low Power Mode off. Desktop passed.

**Measured again on 28 December,** because the daily list's code changed after `p7-c` (frontend `e6dd883`):

| Screen | `p7-e` content | usable | `p7-f` content | usable | Usable limit |
| --- | --- | --- | --- | --- | --- |
| Dashboard | 2,352 · 2,330 · 2,296 | 6,978 | 2,333 · 2,363 · 1,856 | 6,979 | 7,300 |
| Collections | 2,345 · 2,361 · 2,473 | 6,876 | 2,314 · 2,363 · 2,342 | 6,808 | 7,300 |
| Buyers list | 1,838 · 2,352 · 2,320 | 7,037 | 1,824 · 2,335 · 2,337 | 7,030 | 7,300 |
| Payments | 2,346 · 1,854 · 2,439 | 6,904 | 2,322 · 2,368 · 2,339 | 6,794 | 7,300 |
| A sale | 2,327 · 2,314 · **2,573** | 6,937 | 2,309 · 2,337 · 2,340 | 6,957 | 7,300 |
| A buyer | 2,370 · **2,748** · 2,341 | **7,616** | 2,338 · 2,317 · 2,356 | 7,447 | 7,600 |
| Daily list | 1,818 · 2,305 · 2,369 | 7,081 | 2,321 · 1,828 · 2,336 | 7,146 | 7,500 |
| Performance | 2,351 · 2,337 · 1,794 | 7,137 | 2,344 · 2,338 · 2,344 | 7,132 | 7,500 * |
| Performance: Collections | 1,917 · 2,336 · 1,806 | 7,096 | 2,349 · 2,357 · 2,344 | 6,990 | 7,500 * |
| Performance: Reps | 2,129 · 2,328 · 2,337 | 7,135 | 2,334 · 2,346 · 2,331 | 7,105 | 7,500 * |
| Performance: Sources | 2,360 · 2,333 · 2,382 | 7,084 | 2,335 · 2,366 · 2,351 | 7,142 | 7,500 * |
| Performance: AI | 2,338 · 2,331 · 2,311 | 7,015 | 2,344 · 2,355 · 2,330 | 7,054 | 7,500 * |
| Behind a figure | 2,375 · 1,821 · 2,346 | 6,935 | 2,350 · 2,331 · 2,350 | 6,822 | 7,500 * |
| My figures | 2,434 · 2,306 · 1,858 | 7,076 | 2,361 · 2,361 · 2,331 | 7,010 | 7,500 * |

- **`p7-e` failed:** the three figures in bold. The Mac's load was 9.4 and 10.0 at the two content misses, against about 2 to 5 in most runs. Another project's database on the same Mac became very busy a minute before the sale's miss. When the buyer's happened it was at its usual level, so **the cause of that one is not proved**. The scripts weighed the same as in `p7-c` (269 KB for a buyer, 217 KB for a sale).
- **`p7-f` passed**, the one full recheck, started after three quiet minutes; the load was 1.9 to 4.3 throughout.
- **Desktop passed** (`p7-try-e`).
- `p7-d` measured nothing: it was started without `WALKTHROUGH_MODE=production`.
- Still slow, causes not looked into: coming back to Chat review (1,902 ms) and Imported messages (1,892 ms); the first in-app tap on Chat review (about 2,100 ms), My figures (about 2,150 ms) and the daily list (about 1,770 ms). The second tap takes about 800 ms.

**Performance missed twice, so the cause was looked for** (RUNBOOK §14).
- The kept visits show that the browser asked for the style sheet at 1,842 ms (`p7-a`) and 1,085 ms (`p7-b`). Nothing is drawn before it arrives.
- In 12 ordinary visits each to Performance, Reps, Collections and the Dashboard, it was asked for between 456 and 521 ms, and the first text was drawn between 1,628 and 1,960 ms (missing for two visits of the 48). Performance was no later than the others, and none of the 48 went over 2,500.
- In both of Performance's misses the API was slower at the same second for unrelated reads too: `GET /auth/me` took 59 and 56 ms, against 4 to 9 usually. So the whole Mac was slow for a moment, and the page was not the cause. **What else was running then is not proved.**
- Collections' one miss (`p7-a`, 2,518) is different: its style sheet was asked for at the usual time (520 ms). Its cause is not proved.

**The figure is higher than what a person sees.** The check looks at the page at growing intervals, so "content" was up to about 0.6 s after the first text was drawn in those visits. That leaves little room under 2,500 for a stall. The way of measuring and the limit are unchanged.

**\* The seven new screens' usable limit is 7,500 ms each** (owner, 28 December 2026, with the approval of Phase 7): Performance, Performance: Collections, Performance: Reps, Performance: Sources, Performance: AI, Behind a figure, and My figures. It was set after these checks, whose medians were 6,822 to 7,214 ms, so all five are inside it. It is a limit against getting worse, not the goal: Phase 8 cuts the first visit's JavaScript.

**"A buyer" has no room left.** Its medians in the five checks were 7,447 to 7,616 ms against 7,600. The limit is not raised; it is the first screen to fix in Phase 8 (PROJECT_SPEC §15, "Cut the JavaScript of a first visit").

### 8.18 Phase 7b's speed check (28 December 2026)

**`p7b-a` passed at the first try.** Production, phone, first visit, in ms, on frontend `022c8f4` (only test files changed after it) and backend `0e0a163`, 18:29 to 19:18 WAT. Low Power Mode was off and nothing else was started; the Mac's load was 1.3 to 3.0 before every screen. Another project's database was open and idle.

| Screen | Slow 3G: content, three runs | usable, median | Usable limit | 4G: content / usable | Desktop: content / usable |
| --- | --- | --- | --- | --- | --- |
| Dashboard | 2,379 · 2,315 · 2,320 | 6,979 | 7,300 | 564 / 1,350 | 134 / 402 |
| Buyers list | 2,329 · 2,360 · 2,338 | 6,864 | 7,300 | 569 / 1,037 | 152 / 404 |
| A buyer | 2,337 · 2,345 · 2,359 | 7,317 | 7,600 | 552 / 1,336 | 342 / 373 |
| A sale | 2,332 · 2,326 · 2,340 | 6,802 | 7,300 | 562 / 1,048 | 145 / 411 |
| Payments | 2,332 · 2,336 · 2,335 | 6,737 | 7,300 | 557 / 994 | 132 / 374 |
| Collections | 2,322 · 2,347 · 2,317 | 6,691 | 7,300 | 554 / 987 | 212 / 361 |
| Daily list | 2,318 · 2,343 · 2,352 | 7,150 | 7,500 | 556 / 1,343 | 117 / 399 |
| Performance | 2,340 · 2,346 · 2,351 | 6,981 | 7,500 | 543 / 1,368 | 427 / 675 |
| Performance: Collections | 2,344 · 2,341 · 2,355 | 6,959 | 7,500 | 558 / 1,354 | 119 / 382 |
| Performance: Reps | 2,342 · 2,328 · 2,346 | 7,078 | 7,500 | 558 / 1,363 | 237 / 371 |
| Performance: Sources | 2,344 · 1,852 · 2,347 | 7,108 | 7,500 | 554 / 1,336 | 128 / 366 |
| Performance: AI | 2,383 · 2,352 · 2,347 | 7,001 | 7,500 | 555 / 1,327 | 121 / 387 |
| Behind a figure | 2,354 · 2,342 · 2,345 | 6,755 | 7,500 | 557 / 979 | 417 / 529 |
| My figures | 2,376 · 2,348 · 2,324 | 6,986 | 7,500 | 546 / 1,342 | 237 / 379 |
| Receipt for the buyer | 2,379 · 2,341 · 2,342 | 6,976 | 7,500 † | 550 / 1,355 | 128 / 388 |
| A statement | 2,147 · 2,341 · 2,343 | 7,043 | 7,500 † | 555 / 1,371 | 154 / 408 |
| Group days | 2,337 · 2,334 · 2,358 | 6,804 | 7,500 † | 565 / 998 | 114 / 383 |
| A group day | 2,348 · 2,339 · 2,346 | 7,029 | 7,500 † | 564 / 1,333 | 130 / 407 |
| Chat review | 7,423 · 7,436 · 7,426 | 6,821 | – | 1,569 / 1,008 | 223 / 387 |
| Imported messages | 7,433 · 7,439 · 7,398 | 6,875 | – | 1,568 / 986 | 921 / 724 |
| Estate page (public) | 547 · 541 · 545 | – | – | 284 / – | 174 / – |

- **Content:** under 2,500 on every server-first screen, on every run; the slowest was 2,383.
- **Usable:** every median inside its limit. "A buyer" is at 7,317, against 7,447 in `p7-f`.
- **Today** makes one database trip more than in Phase 7 (17 §C3): content 2,318 · 2,343 · 2,352, against 2,321 · 1,828 · 2,336 in `p7-f`; usable 7,150, against 7,146.
- **† The four new screens' usable limit is 7,500 ms each** (owner, 29 December 2026, with the approval of Phase 7b): Receipt for the buyer, A statement, Group days, A group day. It was set after this check, whose medians were 6,804 to 7,043 ms. It is a limit against getting worse, not the goal: Phase 8 cuts the first visit's JavaScript.
- **JavaScript** (`p7b-js-11`, each page's first visit against the end of Stage 1, frontend `46b5e38`): no existing screen grew. A buyer is the same at 279.6 KB; the others are 0.5 to 4.1 KB lighter. New: a receipt 262.9 KB, a statement 263.2, group days 252.1, a group day 260.1.
- **4G and desktop** are for information; 4G is the median of three runs, desktop one run.
- **Still slow, as in Phase 7, causes not looked into:** coming back to Chat review (1,922 ms) and Imported messages (1,899 ms), and the first in-app tap on Chat review (about 2,000 ms), My figures (about 2,250 ms) and the daily list (about 1,830 ms). The second tap takes about 820 ms.

**A file ready to be shared,** slow 3G, three of each (`p7b-ready-2`):

| | From the Share part showing | From the tap that makes it | At most |
| --- | --- | --- | --- |
| A receipt | 802 · 802 · 802 ms | 2,227 · 2,144 · 2,139 ms | 3,000 ms |
| The largest statement (60 instalments, 100 payments) | 1,308 · 1,310 · 1,307 ms | 2,165 · 2,160 · 2,144 ms | 4,000 ms |

**The first measure failed** (`p7b-ready-1`): the largest statement took 7,363 ms. Its file was 347 KB, because nothing in it was compressed. A statement is now compressed; a receipt isn't, so that it is the same file years later (17 §C9).

**The API's own time,** local database, from the request log (`p7b-api-4`, `p7b-a-api`):

| Request | Median | 95th percentile | At most |
| --- | --- | --- | --- |
| A receipt's file | 56 ms | 83 ms | 300 ms |
| The largest statement | 21 ms | 36 ms | 300 ms |
| The largest statement's file | 140 ms | 291 ms | 300 ms |
| A day of 200 people | 9 ms | 21 ms | 300 ms |
| Adding 50 people (8 times) | 38 ms | 88 ms | 800 ms |
| Moving 200 people | 45 ms | 52 ms | 1,500 ms |
| Today, 60 rows | 27 ms | 41 ms | 300 ms |
| Today, 200 rows | 31 ms | 38 ms | – |

The largest statement's file has little room left: 201, 244 and 291 ms at the 95th percentile in three checks (the first two before it was compressed).

### 8.19 Phase 8.1's speed, in three steps (29 and 30 December 2026)

Production mode, phone 390×844, slow 3G, first visit, "usable" in ms, the median of three runs, through the proxy where there is one. **Before** is `p7b-a` (§8.18). **Proxy alone** is `p81-proxy`: Phase 7b's web app behind Caddy with brotli. **Everything** is `p81-final`: frontend `dd0e2f0`, backend `eec6a4d`.

| Screen | Usable, slow 3G: before | Proxy alone | **Everything** | New limit | Content, three runs | 4G usable: before → now |
| --- | --- | --- | --- | --- | --- | --- |
| Dashboard | 6,979 | 6,365 | **5,847** | 6,200 | 1,874 · 2,353 · 2,372 | 1,350 → 1,347 |
| Buyers list | 6,864 | 6,377 | **5,708** | 6,100 | 2,347 · 1,845 · 2,328 | 1,037 → 1,336 |
| A buyer | 7,317 | 6,786 | **6,039** | 6,400 | 2,336 · 2,343 · 1,851 | 1,336 → 1,333 |
| A sale | 6,802 | 6,337 | **5,648** | 6,000 | 2,342 · 2,332 · 2,303 | 1,048 → 1,323 |
| Payments | 6,737 | 6,263 | **5,751** | 6,100 | 2,325 · 2,311 · 2,345 | 994 → 1,320 |
| Collections | 6,691 | 6,172 | **5,640** | 6,000 | 2,346 · 1,811 · 2,329 | 987 → 1,375 |
| Daily list | 7,150 | 6,451 | **5,979** | 6,300 | 2,328 · 2,326 · 2,335 | 1,343 → 1,362 |
| Performance | 6,981 | 6,430 | **5,802** | 6,200 | 2,330 · 2,327 · 2,332 | 1,368 → 1,330 |
| Performance: Collections | 6,959 | 6,359 | **5,789** | 6,100 | 1,840 · 2,328 · 2,332 | 1,354 → 1,315 |
| Performance: Reps | 7,078 | 6,412 | **5,922** | 6,300 | 1,834 · 2,331 · 1,928 | 1,363 → 1,335 |
| Performance: Sources | 7,108 | 6,444 | **5,785** | 6,100 | 2,314 · 2,313 · 1,808 | 1,336 → 1,359 |
| Performance: AI | 7,001 | 6,357 | **5,845** | 6,200 | 2,365 · 2,321 · 2,316 | 1,327 → 1,344 |
| Behind a figure | 6,755 | 6,143 | **5,617** | 6,000 | 2,339 · 2,328 · 2,324 | 979 → 1,349 |
| My figures | 6,986 | 6,317 | **5,788** | 6,100 | 2,358 · 1,807 · 2,309 | 1,342 → 1,302 |
| Receipt for the buyer | 6,976 | 6,348 | **5,833** | 6,200 | 2,328 · 1,804 · 1,835 | 1,355 → 1,264 |
| A statement | 7,043 | 6,364 | **5,850** | 6,200 | 2,330 · 2,326 · 2,316 | 1,371 → 1,322 |
| Group days | 6,804 | 6,163 | **5,510** | 5,900 | 2,329 · 2,330 · 2,335 | 998 → 1,324 |
| A group day | 7,029 | 6,373 | **5,698** | 6,000 | 2,351 · 1,831 · 2,328 | 1,333 → 1,324 |
| Chat review | 6,821 | 6,302 | **5,696** | 6,000 | 2,305 · 2,334 · 2,333 | 1,008 → 1,331 |
| Imported messages | 6,875 | 6,187 | **5,536** | 5,900 | 2,338 · 1,822 · 2,339 | 986 → 1,316 |
| Estate page (public) | – | – | **–** | – | 575 · 547 · 538 | – → – |

**The goal was 6,000 ms or less (18 §A4). It is reached on 19 of the 20 screens with a goal, not on 20: "A buyer" misses it.** Its median was 5,979 in one check (`p81-all`: 6,050 · 5,979 · 5,969) and 6,039 in the last (5,921 · 6,039 · 6,161), against 7,317 before.
- **What is left on "A buyer":** 172 KB of scripts, against 241 before. React and Next are most of it and can't be cut (18 §A2). Its own part is spread over pieces of about 1 KB that it shows at once: the timeline, the stage, the sales, the inspections. All seven steps of 18 §A3 are done. Splitting its words further would save about 1 KB, 20 ms. Nothing a person uses was removed, and the goal wasn't changed (correction 8).
- **Content** is under 2,500 on every screen and every run; the slowest was 2,372. Chat review and Imported messages took 7,400 before; they now come with their page and are held to 2,500 too.
- **Why so many say about 2,330:** React holds a streamed part that is ready between 2.0 and 2.3 s until 2.3 s, to show it once with whatever else arrives. It is in React's own code, not ours.

**The limits were lowered** to each screen's new median plus 300 ms, rounded up to 100 (`e2e/perf/limits.ts`). A unit test fails if one goes up.

**4G: the goal of 1,250 ms isn't met as the check measures it** (1,264 to 1,375; before, 979 to 1,371). The owner accepted this on 1 January 2027; the goal and the way it is measured stay. The check taps More, waits 400 ms for its sheet, then tries again, so its figures fall in steps. The page's own clock, on four screens (`p81-4g-old`, `p81-4g-new`, three rounds):

| Screen, 4G | The menu works: before → now | The screen's own controls work: before → now |
| --- | --- | --- |
| A buyer | 909 → 822 | 1,242 → 1,136 |
| A sale | 899 → 816 | 932 → 1,134 |
| Collections | 905 → 805 | 905 → 805 |
| Daily list | 902 → 815 | 902 → 815 |

The menu works about 90 ms sooner. "A sale" is 200 ms later in its own controls. Nothing is being downloaded then: React shows a waiting part 300 ms after the last one at the earliest, and whether a screen falls into that wait depends on when its scripts land. On slow 3G the same controls are 570 ms sooner (6,143 → 5,577).

**A tap on another screen, slow 3G,** the frame it shows in, three rounds each, starting from Estates:

| First tap | At once: before → now | After 3 s: before → now | After 6 s: before → now |
| --- | --- | --- | --- |
| Home | 1,456 → 1,250 | 545 → 552 | 532 → 558 |
| Today | 1,567 → 1,410 | 510 → 522 | 512 → 505 |
| Payments | 1,541 → 1,179 | 558 → **1,198** | 544 → 546 |
| Collections | 1,660 → 1,080 | 664 → **1,091** | 643 → 630 |
| A buyer | 2,551 → 1,464 | 1,632 → 1,655 | 1,631 → 1,602 |
| My figures | 2,027 → 1,347 | 1,307 → 1,351 | 1,293 → 1,353 |

- **A tap right after opening** no longer waits behind what was being fetched ahead.
- **One thing is slower, a known cost the owner accepted on 1 January 2027, because a tap at once is faster:** Payments and Collections tapped about 3 s after opening, by 0.4 to 0.6 s, because the menu's screens now come two at a time. By 6 s they are as before (18 §O, slice 11).
- **Coming back** to Chat review and Imported messages: 1,450 and 1,511 → about 870 and 890, the frame itself.

**The API**, production, on the final code (`p81-last`, 30 December), 95th percentile:

| What | ms | Limit |
| --- | --- | --- |
| A receipt's file | 43 | 300 |
| The largest statement | 97 | 300 |
| The largest statement's file | 188 | 300 |
| Adding 50 people to a group day | 94 | 800 |
| A day of 200 people | 32 | 300 |
| Moving 200 people | 80 | 1,500 |
| The daily list, 500 buyers, 200 rows | 46 | – |
| An ordinary request while ten statement files are made | 11 (one of 947 took 304) | 300; before Part 8.1, 1,368 |

**Desktop, first visit, in ms.** Phase 7b's build and the new one by turns, three runs each, both behind the proxy, on the computer's own network (`p81-desk-old-1..3`, `p81-desk-new-1..3`); medians:

| Screen | Content: before → now | Usable: before → now |
| --- | --- | --- |
| Dashboard | 481 → 477 | 721 → 731 |
| Buyers list | 235 → 258 | 487 → 495 |
| A buyer | 320 → 327 | 476 → 609 |
| A sale | 219 → 487 | 440 → 662 |
| Payments | 195 → 214 | 434 → 444 |
| Collections | 436 → 497 | 624 → 750 |
| Daily list | 461 → 308 | 684 → 469 |
| Performance | 411 → 316 | 458 → 476 |
| Performance: Collections | 162 → 213 | 460 → 433 |
| Performance: Reps | 350 → 388 | 538 → 483 |
| Performance: Sources | 496 → 317 | 774 → 446 |
| Performance: AI | 139 → 142 | 474 → 435 |
| Behind a figure | 427 → 213 | 616 → 449 |
| My figures | 405 → 312 | 497 → 412 |
| Receipt for the buyer | 229 → 318 | 481 → 475 |
| A statement | 480 → 199 | 648 → 414 |
| Group days | 213 → 228 | 501 → 429 |
| A group day | 446 → 188 | 689 → 426 |
| Chat review | 647 → 200 | 784 → 453 |
| Imported messages | 297 → 319 | 446 → 528 |
| Estate page (public) | 148 → 130 | – → – |

- One run says little here: the same screen on the same build took from 122 to 611 ms. Another project was being built on the computer at the time.
- "A sale" and Collections were slower on the new build in all three runs, so three screens were measured again, 12 first visits on each build, by the page's own clock (`p81-desk2-old`, `p81-desk2-new`; `--project=desktop-time-split`). **There is no difference:**

| Screen, 12 visits, median | Content: before → now | The menu works: before → now | Usable: before → now |
| --- | --- | --- | --- |
| Buyers list | 159 → 182 | 186 → 185 | 417 → 422 |
| A sale | 206 → 186 | 191 → 168 | 402 → 385 |
| Collections | 144 → 152 | 173 → 172 | 392 → 396 |

### 8.20 Part 8.2's speed (2 January 2027)

Production mode through the proxy, local database. Phone 390×844 on slow 3G, first visit, three runs (`p82-final-phone`); desktop, one run (`p82-final-desktop`). The Mac's load was 1.4 to 4.9. All in ms. Measured on frontend `b58b6b0`; the one app change after it is Google's G, on the signed-out pages only.

| Screen | Phone: content, slowest run | Phone: usable, median | Limit | Desktop: content | Desktop: usable |
| --- | --- | --- | --- | --- | --- |
| Dashboard | 2,369 | 5,872 | 6,200 | 150 | 427 |
| Buyers list | 2,381 | 5,899 | 6,100 | 189 | 392 |
| A buyer | 2,346 | 5,996 | 6,400 | 367 | 429 |
| A sale | 2,351 | 5,838 | 6,000 | 150 | 430 |
| Payments | 2,341 | 5,786 | 6,100 | 135 | 394 |
| Collections | 2,348 | 5,661 | 6,000 | 169 | 408 |
| Daily list | 2,338 | 5,954 | 6,300 | 120 | 401 |
| Performance | 2,325 | 5,825 | 6,200 | 148 | 414 |
| Performance: Collections | 2,341 | 5,795 | 6,100 | 173 | 427 |
| Performance: Reps | 2,328 | 5,843 | 6,300 | 394 | 432 |
| Performance: Sources | 2,339 | 5,854 | 6,100 | 226 | 417 |
| Performance: AI | 2,350 | 5,815 | 6,200 | 160 | 423 |
| Behind a figure | 2,344 | 5,820 | 6,000 | 140 | 401 |
| My figures | 2,338 | 5,788 | 6,100 | 323 | 418 |
| Receipt for the buyer | 2,360 | 5,826 | 6,200 | 121 | 391 |
| A statement | 2,347 | 5,803 | 6,200 | 199 | 424 |
| Group days | 2,340 | 5,654 | 5,900 | 122 | 360 |
| A group day | 2,342 | 5,695 | 6,000 | 161 | 440 |
| Chat review | 2,340 | 5,885 | 6,000 | 125 | 374 |
| Imported messages | 2,347 | 5,702 | 5,900 | 138 | 404 |
| Estate page (public) | 547 | – | – | 131 | – |
| **Setup** (first step) | 2,326 | 5,730 | 6,200 | 165 | 453 |
| **Home with the checklist** | 2,345 | 5,935 | 6,200 | 119 | 390 |
| **Finishing with Google** | 533 | 6,184 | 6,200 | 100 | 125 |
| **Today under the tour** | 2,356 | 5,825 | 6,200 | 106 | 113 |
| **Sign in** | 545 | 5,349 | 5,500 | – | 135 |
| **Sign up** | 2,361 | 5,866 | 6,000 | – | 143 |

- **No limit was raised.** Sign in and sign up were lowered, from 5,800 and 6,200.
- **Some old screens are later than in §8.19, by up to about 190 ms** (Buyers list 5,708 → 5,899, Chat review 5,696 → 5,885); others are the same or earlier. Each sends 1 to 5 KB more script, which explains about 20 to 100 ms. The rest isn't explained; the two days' loads differ.
- **On 4G,** content took 537 to 574 ms and usable 1,302 to 1,366.
- **A tap from another screen:** "A buyer" took 1,609 ms, marked slow. It was 1,655 in §8.19, so it isn't new. The cause isn't known.
- **The first signed-out check failed** (6,023 and 6,398 against 5,800 and 6,200). Cause and fix: 19 §G3.

**The API.** From the request log of the two production passes (10,049 reads and 2,665 writes, health checks left out), 95th percentile in ms, phone pass and desktop pass:

| What | Phone pass | Desktop pass |
| --- | --- | --- |
| All reads | 47 | 83 |
| All writes | 336 | 372 |
| `GET /setup` | 36 | 41 |
| `PATCH /setup` | 22 | 21 |
| `POST /units/many` | 123 (2 requests) | 89 (4 requests) |
| `PATCH /units/prices` | 29 (1 request) | 60 (1 request) |
| `GET /metrics/collections` | 131 | **370** |
| `GET /auth/google/return` | 92 | 104 |
| `POST /auth/google/finish` | 295 | 279 |
| `POST /auth/login` | 310 | 372 |
| `POST /auth/verify-email` | 418 | 414 |
| `POST /auth/sign-up` | **1,017** | **1,020** |

- **Collections was over its 300 on the desktop pass,** with the walkthrough's browser working on the same Mac. Alone it took 157 to 324 in the check below.
- **Sign-up is over the 1 second for writes, on purpose:** its smallest answer time is 1 second, so its time tells nobody who has an account (19 §D9). `verify-email`, a new code and the two reset routes wait 0.4 seconds for the same reason.

**The large-company check (`npm run test:speed`) failed three times on 2 January, so it isn't proved for this part.** Limit 300 ms at the 95th percentile, 100 requests to each route:

| Run | Routes at 300 ms or more (median) |
| --- | --- |
| First, 08:23 | Reps, a year: 305 (229) |
| The recheck, 08:44, started with about 9 GB of disk free, against the 10 GB rule | Sales, a year: 496 (204). Collections, a year: 324 (202). Reps, a year: 446 (254). A rep's Collections, a year: 300 (212) |
| Once more, 09:00, on a calmer Mac | A rep's Collections, a year: 336 (229) |

- **Every route was under 300 in at least one run, but no run had them all under.** A different route was over each time.
- **Part 8.2 didn't make them slower.** It changed no code of theirs, and Reps for a year was timed by turns on the code of today and of before this part (`e6cf127`), 95th percentile:

| Order | Before this part | Today's |
| --- | --- | --- |
| Old code first | 329, 291 | 312, 341 |
| Today's first | 257, 291, 303 | 248, 278, 278 |

- **The code of 27 December (`2dd4461`), which measured 246 that day, took 326 and 383 today** (today's beside it: 380 and 714). So the Mac explains it: 8 GB of memory with 5 to 6.5 GB moved to disk, and on battery.
- **Still to do:** one run after restarting the Mac, on its charger, with nothing else open. If it fails then, these routes need work.
