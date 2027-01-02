**File: `PROGRESS.md`**

# PROGRESS

## Current state (2 January 2027: Part 8.1 approved; Part 8.2 built, waiting for the owner's review and the Atlas check; details below)

**Phase 1 (foundation and accounts) was approved on 4 December 2026**, including P1-FIX, P1-QA, P1-SEC, P1-QA2 and P1-UI parts 1 and 2 (last commits: backend `60e1bac`, frontend `9e140aa`).

**Phase 2 (estates, units, payment plans, property information) was approved on 4 December 2026**, with four fixes to make first (P2-FIX).

**P2-FIX was approved on 5 December 2026; Phase 2 is complete.**

**Phase 3 (buyers and pipeline, with inspections, Q37) was approved on 5 December 2026**, after P3-FIX and P3-UI. Phase 3 is complete.
- After `npm run walkthrough:reset`, the full walkthrough of phases 1–3 passes with zero failures on a phone (slow 3G) and a desktop, in development and production mode: Phase 1 127/127, Phase 2 76/76, Phase 3 113/113 in each of the four passes. Details are in [docs/qa/phase-3-walkthrough.md](docs/qa/phase-3-walkthrough.md).
- Design shots of every screen, before and after P3-UI, are in [docs/design/p3-ui/](docs/design/p3-ui/README.md).

**Phase 4 (sales, instalments and payments) started on 5 December 2026.** **P4-S1, the ledger engine (backend only), was approved on 5 December 2026**, with its 13 interpretations. P4-S2 to P4-S5 are in progress.
- The nine collections of 07 §5, the schedule generator, `ledgerService` (every money operation) and the "as of a date" reconstruction.
- Each worked example 1–9 of 04 is its own test. The hand-calculated dataset matches exactly, today and as of four past dates in both views. Rebuilding the caches from the ledger gives identical figures.
- The concurrency tests, a failure-halfway test for every operation, and the no-hard-delete tests all pass. Backend tests after P4-S1: 457 (93 new), confirmed by rerunning the suite.
- After the approval:
  - the walkthrough reset has its own database user;
  - RUNBOOK §8a covers the nine Phase 4 collections;
  - the API warns at start-up when its database user can delete history.
  
  Backend tests: 465.
- **P4-S2, sales on the buyer's page, is done:** record a sale with its schedule shown first, the sale page, plan change and cancellation, and Idempotency-Key on money POSTs. Backend 488 tests; frontend 65 e2e + 40 unit.
- **P4-S3, recording payments and verification, is done:** private receipts, the verification and unmatched queues, corrections, Q22, reverse and refund, the sale's payments and its position on a past day, and the refund step. Backend 525 tests; frontend 72 e2e + 40 unit.
- **P4-S4, collections, is done:** collected this month, overdue (less what pending payments cover), due in 7 and 30 days, the overdue buyers list, payments and sales downloads, and the dashboard's collections. Backend 544 tests; frontend 75 e2e + 40 unit.
- **P4-S5, the Phase 4 seed, walkthrough and design shots, is done:**
  - The phase-4 walkthrough passes with 0 failed steps on a phone (slow 3G) and a desktop, on the development stack against `estapath-test`.
  - The design shots pass on both sizes, with 0 axe violations.
  - It found three app bugs, all fixed: a cancelled sale showed money overdue, the account menu's name, and money breaking in narrow desktop cards.
  - Backend 549 tests; frontend 76 e2e + 40 unit.
- **6 December 2026, Part A (the rest of the money steps):**
  - Q28 now has its screen: an Owner/Admin moves money between two instalments with a reason (`POST /sales/:id/reallocate`, `/sales/[id]/move-money`). The timeline shows the move, and a plan change's old and new terms.
  - Walkthrough scenarios 44–48 were added, each on its own QA estate, buyer, sale and payments: a plan change with kept instalments and credit applied, a re-match (a rep is refused), a partial reversal then the rest, two partial refunds then one over the limit refused, and the Q28 move.
  - The phase-4 walkthrough passes 108/108 on phone and on desktop (development stack, without the reset). Every figure was checked against hand-worked values in the report.
  - Backend 553 tests; frontend 77 e2e + 40 unit.
- **6 December 2026, Part B (two small fixes, each with a test that failed first):**
  - A branded "Page not found" (HTTP 404), inside the app for signed-in visitors and in the sign-in frame for signed-out ones, with a link home. Unknown payments and sales keep their own messages.
  - The buyer page shows money held on the buyer with no sale, linked to its payments. An Owner/Admin is offered "Record a sale with this money", which applies it (Q23); a rep sees the money but not the action.
  - Backend 554 tests; frontend 81 e2e + 40 unit.
- **6 December 2026, Part C:** the owner's product decisions of 6 December 2026 are in PROJECT_SPEC.md §15: the name and tagline, the customer journey, AI cost control (amends Q7, with a dated note in 05-open-questions.md), model evaluation after the pilot, feedback to Meta in Phase 9, and phase notes. Items 6–9 (the ad studio, more acquisition features, guided onboarding, what we won't do) were added on the owner's full text, with item 6 amending §7.
- **6 December 2026, Phase 4 final verification: phases 1–4 pass with zero failures.** After `npm run walkthrough:reset`, four passes ran on the final build: development and production mode, each on a phone (slow 3G) and a desktop. Each pass gave Phase 1 127/127, Phase 2 76/76, Phase 3 113/113 and Phase 4 108/108, so 1,696 steps passed and none failed, counted from the results JSON. A read-only snapshot of the seeded money (sales, accounts, instalments, schedules, `SEED-` payments, their events and ledger entries) was byte-identical before and after. Details and the phase × mode × device table are in [docs/qa/phase-4-walkthrough.md](docs/qa/phase-4-walkthrough.md).
  - Production refuses to start if `WALKTHROUGH_RESET_MONGODB_URI` is set at all, even empty. The message names the variable, never its value (`tests/utils/config.test.ts`; RUNBOOK §8).
  - Bugs fixed on the way, each with a test that failed first: money writes (with an `Idempotency-Key`) now wait up to 30 s rather than 15 s, because a saved reversal had been reported as failed; and the activity log no longer shows the previous filter's list and Older button while a new filter loads. Walkthrough fixes: the rep menu expectation now includes Collections, and the runner keeps the Mac awake.
  - Backend 557 tests; frontend 83 e2e + 40 unit; lint 0 errors (13 earlier react-hooks warnings).

**Phase 4 was approved on 6 December 2026.** The owner's answer to question 1: the money writes are not restructured, and they keep the 30 s wait. The slowness is the distance to the test database; production runs the API and the database in the same region.
- **Follow-ups (6 December 2026):**
  - Each API request is logged when it starts and when it ends, with the same request id; a request the browser gave up on ends with "closed before the answer was sent". No query strings, bodies, cookies, tokens, passwords or connection strings are logged (`tests/api/requestLog.test.ts`, RUNBOOK §10). Backend bcdd18a.
  - The 13 react-hooks/exhaustive-deps warnings are fixed without changing behaviour: each effect already depended on its `useHttp` request function, which is now destructured so the linter sees it. Lint: 0 errors, 0 warnings. Frontend 8a48704.
- **PROJECT_SPEC.md §15 items 10–14 (6 December 2026, approved by the owner):** positioning (Attract → Convert → Close → Collect), the qualifying principle, market insights (an idea for after the pilot), property information required before the AI is switched on (amends item 8; enforced in the API), and the order of setup (amends item 8). Item 13 is marked in §13's 5a row and items 13 and 14 in the Phase 8 row, and in the phase notes.
- Backend 560 tests; frontend 83 e2e + 40 unit.

**UI-M Part 2 is built and verified, waiting for the owner's review (7 December 2026).** Part 1 (five screens) was approved on 6 December 2026. Part 2 is rolled out to every screen. Phase 5 has not started. See the UI-M section below.

**Phase 5a (the AI foundation) was approved on 10 December 2026.**

**10 December, Part 1 (estate photos, video links and the shareable estate page) is built and verified, waiting for review; Part 2 (the 5b import design) is written, waiting for decisions.** 5b is not built. See the section "Estate photos and the estate page" below, [docs/qa/phase-5-walkthrough.md](docs/qa/phase-5-walkthrough.md) and [docs/architecture/09-import-design.md](docs/architecture/09-import-design.md).

**11–14 December: house details (A), speed (B) and the 5b import (C) are built and verified, waiting for review.** Phases 1–5 were rerun on the final build (backend fb721ee, frontend 25842eb). Production passed every step on both devices. The development pass had two phone failures during database stalls, accepted under the owner's decision B. 5c has not started. See the section "House details, speed and 5b import" below.

**14 December: 5b was approved (with decision B), and Parts A–E of the next prompt were built, verified and approved the same day.** A: fixes (idempotency on every web-app write, import polling, fewer confirm queries, dropdown arrows). B: the local test database, the verification rules, CLAUDE.md and AGENTS.md, the Phase 8 notes. C: phone first-visit speed. D: 5c receipt reading. E: four local passes with zero failures on the final build, the Atlas check under the new least-privilege users, and the seeded money unchanged on both databases. The owner approved A–E with the receipt reading, the doc 10 §8 design and the report-writer fix. The next prompt builds doc 10 §8 design C. 5d has not started. See the section "5b approved; Parts A–E (14 December 2026)" below.

**24 December: design C (doc 10 §8) is built and verified, and was approved on 24 December with two conditions, both closed (the section "Design C" below).** The six main screens (dashboard, collections, buyers, payments, a sale, a buyer) arrive with the page: content on a phone on slow 3G in 2.35–2.37 s instead of 7.4–8.7 s. Four local passes with zero failures, the Atlas check (two steps accepted under rule B, server-log proof) and the seeded money unchanged on both databases. 5d has not started. See the section "Design C" below.

**24 December: the 5d prompt, Stage 1 approved; Stage 2 (build 5d) in progress.** The owner wrote "APPROVED: BUILD 5D" on 24 December 2026. Stage 1 was accepted: the "₦" font fix, the one full e2e run on the final code (183 passed, which closed design C's first condition), the spec change, the screenshot rule, and designs [13-chat-notes-design.md](docs/architecture/13-chat-notes-design.md) and [14-product-principles.md](docs/architecture/14-product-principles.md), both approved with the owner's decisions and corrections (the section "5d: approval and decisions" below).

**Phase 5d was approved on 26 December 2026** on backend `fab858b` and frontend `2dba2b8`, after the closing fixes and the final fixes (the sections "5d closing fixes" and "5d final fixes" below).

**Phase 6 (the daily list and drafted messages) was approved on 27 December 2026.** The app code is backend `ba356d2` and frontend `1e8850b`; the last documents commit is backend `b40e45d`. The design is [15-daily-list-design.md](docs/architecture/15-daily-list-design.md). See the section "Phase 6, Stage 2" below for what is not proved. No Phase 7 code is written until the owner writes "APPROVED: BUILD PHASE 7".

**28 December: Phase 7 (dashboard and metrics) is built and verified, waiting for review.** The app code is backend `2dd4461` and frontend `e6dd883`. See the section "Phase 7, Stage 2" below, with what is not proved.

**Phase 7b (buyer receipts, statements and group inspection days) was approved on 29 December 2026.** The app code is backend `89a911e` and frontend `022c8f4`; the last commits are backend `b6ef5e0` and frontend `fad094b`. The "usable" limit of its four screens is 7,500 ms each, a limit against getting worse and not the goal. See the section "Phase 7b, Stage 2" below for what is not proved.

**27 December: Phase 7, Stage 2 (the build) started** on the owner's "APPROVED: BUILD PHASE 7". The design is [16-metrics-design.md](docs/architecture/16-metrics-design.md), with the owner's answers (§15) and corrections (§17). Done first, each with a test that failed first (backend `472e97d`, `43352fd`; frontend `f8066bf`):
- **The platform's `support` role reads only.** Before, it could create, suspend and reactivate organisations and change their AI allowance. Now it gets 403 and nothing is written; the console doesn't show it the buttons (07, PlatformAdmin).
- **A payment's history no longer tells a rep whose it was before.** A move from a buyer who isn't theirs says "Matched to another buyer", with no name, sale, plot or reason. The Owner sees everything, and the event itself is unchanged.
- **A harmless phrase never hides a refused one** in the message checks (15).

The architecture was approved on 3 December 2026 with corrections 1–9. All open questions are resolved; the decisions are in [docs/architecture/05-open-questions.md](docs/architecture/05-open-questions.md).

## Repositories (Q1, final)

- **estapath-backend** (this repo): API, worker, `docker-compose.yml`, PROJECT_SPEC.md, PROGRESS.md, RUNBOOK.md, docs/.
- **estapath-frontend**: the Next.js app. It keeps its original `.git`, and its README points here.
- The parent folder is not a repo. Each slice is committed in both repos with the same message prefix, and the hashes are listed below.

## Phase 1 slices

| Slice | What | Backend commit | Frontend commit |
| --- | --- | --- | --- |
| P1-S1 foundation | Config, market files, tenant/append-only/soft-delete/audit-scope plugins, request context, transactions, health, audit log, Docker, compose, runbook; web app shell, theme, HTTP layer, store, proxy | `4f2b9e0` | `a80ec01` |
| P1-S2 sign-up | Organisation and Owner/Admin, email code, verification; sign-up and verify screens | `0642075` | `ecb17ce` |
| P1-S3 login/logout | Sessions, refresh rotation with reuse detection, logout, logout everywhere; sign-in screen, refresh-and-retry | `a1ed04f` | `8074054` |
| P1-S4 roles and permissions | Team list, role and permission changes, last-Owner rule, deactivation; team and company settings | `4a32e3a` | `147b033` |
| P1-S5 invite a sales rep | Invitations: create, resend, revoke, preview, accept; invite form and accept-invite screen | `98f49c4` | `1b25928` |
| P1-S6 password reset | Reset code, new password, sign out everywhere; forgot and reset screens | `6340d96` | `944c7d4` |
| P1-S7 platform admin | Platform sign-in, organisations, create with owner invite, suspend/reactivate, health, platform audit, support access (Q17); platform console and support-access settings | `7a677fc` | `7c84c8a` |
| P1-S8 seed and acceptance | Demo seed, in-memory E2E server, acceptance tests; Playwright tests | `72793e2` | `aca8885` |

**How the commits were made.** The slices were written in this order, but several share modules: `auth/` serves S2, S3 and S6, and `app.ts` mounts every router. The commits were therefore split by file at the end. Only the last commit in each repo has been built and tested as a whole; the earlier ones are grouped for reading and may not build on their own. The backend's P1-S6 commit is empty: the password-reset endpoints are in `src/auth` (committed with P1-S2) and are tested in `tests/api/auth.test.ts` (P1-S3).

## P1-FIX review fixes

| Repo | Commit |
| --- | --- |
| Backend | `2414671` |
| Frontend | `25cecc7` |

1. **Login timing leak.** The dummy hash used for unknown emails is now built with `config.auth.bcryptRounds` rather than cost 4, so an unknown email takes as long as a wrong password. Test (`tests/utils/auth.test.ts`): the cost read from the hash prefix equals the configured rounds.
2. **OTP attempt race.** `checkOtp` now counts the attempt before it compares the code. It does this in one `findOneAndUpdate` (`userService.consumeOtpAttempt`) that matches only while attempts < max, the code is unexpired and a code exists, and it uses `$inc`. If that matches nothing, the result is Expired, TooManyAttempts or NoneActive. The field names come from a `UserOtpField` enum. API tests send 20 wrong codes at once (`Promise.all`), for email verification and for password reset. They check that at most 5 were evaluated, the stored count is 5, and the correct code is refused until a new one is sent; the new code then works.
3. **OTP storage.** Email verification and password reset codes are stored as `authUtil.keyedHash` (HMAC with `HASH_SECRET`). Refresh and invitation tokens stay sha256. An API test checks the stored value equals the HMAC and not the sha256. Codes issued before this change can't be verified; they expire within minutes, and users can ask for a new one.
4. **Frontend typecheck.** The script is now `next typegen && tsc --noEmit`. It passes after deleting `.next/` and `tsconfig.tsbuildinfo`.
5. **Open redirect.** `safeRedirect(value, origin = window.location.origin)` refuses:
   - backslashes and control characters, both as written and after percent-decoding;
   - broken percent-encoding;
   - `//`;
   - anything where `new URL(value, origin).origin` is not `origin`.

   The frontend now has Vitest unit tests (`npm test`, `tests/unit/`). They cover `/\evil.com`, `//evil.com`, `/%5Cevil.com`, `https://evil.com`, encoded and raw tabs and newlines, and `javascript:`. `/settings/team` passes through.

## P1-QA walkthrough

A real-user walkthrough of everything in Phase 1, in Chromium, using the screens only. It ran on the Docker stack against `estapath-test`, at phone size (390×844, slow 3G) and desktop size (1280×800). The full report, with a screenshot for each scenario, is [docs/qa/phase-1-walkthrough.md](docs/qa/phase-1-walkthrough.md). The script is `estapath-frontend/e2e/walkthrough/phase-1.spec.ts` (`npm run walkthrough`).

**Final run (4 December 2026):**

| Pass | Steps | Passed | Failed | No screen |
| --- | --- | --- | --- | --- |
| Phone | 118 | 116 | 0 | 2 |
| Desktop | 118 | 116 | 0 | 2 |

The two "no screen" steps are support-access reading and the audit log. Neither has a screen yet, so they were checked through the API; see Questions 1 and 2 in the report.

**Bugs found and fixed.** Each has a test in the normal suite that fails without the fix.

| # | Severity | Bug | Commits |
| --- | --- | --- | --- |
| 1 | Major (security) | The sign-in form kept the previous user's password after signing out | fe `70eca08` |
| 2 | Major | The platform console only reached the newest 25 organisations; search and pages added | be `7d14056`, fe `78960e9` |
| 3 | Major (local) | Invitation links were missing from logged emails | be `8b8e407` |
| 4 | Minor | Sales reps could open the owner-only settings pages | fe `676b013` |
| 5 | Minor | A permission box didn't tick until the server answered | fe `676b013` |
| 6 | Minor | Signing out was treated as an expired session | fe `4abc718` |
| 7 | Minor | Back after signing in showed a bare sign-in form. The first fix (`1d41d3f`) caused two regressions, which the walkthrough caught; `1365f18` replaced it | fe `1d41d3f`, `1365f18` |
| 8 | Minor | On slow 3G, an older organisation list replaced the search results | fe `ad727e1` |

**Other changes:**
- `docker-compose.yml` uses hosted MongoDB and Redis (be `2b6bca3`), and the rate limits can be raised by shell variable for walkthrough runs.
- RUNBOOK §3 no longer mentions a database volume.

**Questions for you.** These are the seven questions in the report, and nothing about them was changed:
1. A support-access screen for platform admins.
2. Audit-log screens.
3. Whether platform actions should also be written to the platform log.
4. Whether the auth rate limit should change, given office and mobile networks that share one IP address.
5. Whether the phone header should show the company and role.
6. Whether pending invitations should refresh by themselves.
7. Whether unverified sign-ups should expire.

## P1-SEC security audit and hardening

The full report, with the OWASP Top 10 checklist, scan results and what is left for you, is [docs/qa/phase-1-security.md](docs/qa/phase-1-security.md).

| Step | What changed |
| --- | --- |
| 1. Headers | Web app: strict CSP with a per-request nonce (no inline scripts; `connect-src` only this site and the API; `frame-ancestors 'none'`), Permissions-Policy, COOP `same-origin`, HSTS in production over HTTPS. Every page now renders per request so it carries the nonce (root layout). API: Helmet with a deny-all CSP, `X-Frame-Options: DENY`, HSTS in production over HTTPS |
| 2. XSS | No `dangerouslySetInnerHTML`; every email escapes typed text and the link. Tests type `<script>`, `onerror=` and `javascript:` values into every text field and check they come back as text, on screen and in emails |
| 3. Input | One validator per route checks body, query and params together; unknown keys refused everywhere; controllers read validated values (`utils.input()`); a route without a validator can't run. Tests: unknown key on every route (from Express's router), MongoDB operators in every field of the auth, team, support and platform routes |
| 4. Brute force | Per IP: 100 auth requests per 15 minutes (was 30). Per email: 10 failed sign-ins, code requests or reset requests in 15 minutes lock that email for 15 minutes, with a clear message. Staff sign-in too |
| 5. CORS and cookies | Other origins get no CORS headers at all and no write succeeds; production cookies are Secure, HttpOnly (except the hint), SameSite=Lax, on `COOKIE_DOMAIN` |
| 6. Dependencies and secrets | Frontend critical (`cross-spawn`, dev-only) fixed; backend has 2 moderate dev-only (`nodemon`). gitleaks over both full histories: 0. `npm run scan:secrets` in both repos |
| 7. ZAP baseline | Final scan: 0 high, 0 medium, 0 low. Fixed on the way: nosniff on static files and the favicon; forms that could be submitted before the page's JavaScript loaded (password in the URL) |
| 8. Production mode | `docker compose --profile production` (RUNBOOK.md §3). Demo accounts come from a one-off development-mode seed container; the production API still refuses `SEED_PASSWORD`. Logged email allowed in production only on `http://localhost` |
| 9. Database | RUNBOOK.md §8a: your steps for `estapath_app`, `estapath_migrate` and Network Access on Atlas. With `MIGRATION_MONGODB_URI` set, the API no longer builds indexes or collections itself. Atlas not changed |
| 10. Report | `docs/qa/phase-1-security.md` |

**Walkthrough after P1-SEC:** phone (slow 3G) and desktop, in development mode and production mode, 118 steps each: 116 passed, 0 failed, 2 with no screen (support-access and audit screens, coming in P1-QA2). It found one regression from step 1, fixed with a test: `/` redirected inside the page once pages rendered per request, and signing in from there went back to sign-in. The normal end-to-end suite now runs against a production build.

**Tests now:** backend 170 (was 136); frontend 25 end-to-end (was 19) and 22 unit (was 15).

**Left for you** (details in the report): apply the Atlas steps; rotate the MongoDB and Redis passwords; replace the placeholder JWT and hash secrets in your `.env`; decide on staff two-factor sign-in, breached-password checks, lockout emails, alerting and HSTS preload.

**Commit rule from Phase 2 on:** each slice is committed in both repos as soon as it builds and its tests pass, with no author trailer.

## P1-QA2 answers to the walkthrough questions

Your seven answers (4 December 2026), as built. The questions and answers are also in [docs/qa/phase-1-walkthrough.md](docs/qa/phase-1-walkthrough.md#questions).

| Answer | What changed |
| --- | --- |
| 1. Support access screen | Platform console "Support access" page: the admin's active grants (company, reason, until), each opening a read-only team view with a notice. Every view is recorded in the company's log and the platform log. After a revoke, the view says there is no access |
| 2. Audit log screens | Owner/Admin "Activity log": filter by type, Newer/Older pages (cursor paging, so nothing is skipped or repeated), each entry in words with who and when (people, invitation emails and staff named). Platform "Platform log": the same for staff actions. The Support access page's own Activity list uses the same wording |
| 3. Platform actions in both logs | Create, suspend and reactivate an organisation are written to the organisation's log and the platform log, in the same transaction. Platform entries name the organisation and keep the reason |
| 4. Rate limits | As in P1-SEC step 4 |
| 5. Phone header | Company name and role shown at every width |
| 6. Pending invitations | Reload when the Team page regains focus or becomes visible again; no polling |
| 7. Unverified sign-ups | A new sign-up may replace an account unverified for over 24 hours. A daily worker job removes accounts unverified for 7 days, and their organisations if empty and self-signed-up. Audit events are kept; each removal goes in the platform log. RUNBOOK.md §9 "Background jobs" |

**Walkthrough after P1-QA2:** phone (slow 3G) and desktop, in development mode and production mode, 127 steps each: 127 passed, 0 failed, 0 with no screen. The two P1-SEC gaps are now screen steps. New steps cover the header, the focus refresh, and a sign-up with an email still waiting for its code.

**Tests now:** backend 182 (was 170): audit log paging, filters, names, both logs, support views, takeover and clean-up. Frontend 29 end-to-end (was 25) and 22 unit.

## P1-UI new design

Design note with screenshots of every screen: [docs/design/p1-ui/README.md](docs/design/p1-ui/README.md).

**Part 1** (approved): Inter, the green and amber theme tokens, achurr's layout patterns, and the new design on sign-in, sign-up, dashboard, team and platform organisations. Backend `1996462`, frontend `d8f1286`.

**Part 2** (frontend `9e140aa`), with your changes:

| Change | Result |
| --- | --- |
| 1. Logo | Original mark: a house with an amber path leading to its door. Used in the app header, the platform header, the sign-in panel, and as favicon, app icon and home-screen icon (web manifest). Shown at 24, 32 and 64 px in the design note |
| 2. Phone header | Under 400 px: the mark only, no wordmark. Company and role kept. Under 640 px, Sign out is in an "Account menu" (initials button; name, email, Sign out; closes on Escape or a tap outside). Tab bar: a fade on the edge that has more tabs, and the current tab is scrolled into view |
| 3. Stray folder | `docs/design/p1-ui/after/mobile-chromium` deleted |
| 4. Remaining screens | Company, Security, Support access, Activity log, accept invitation, verify email, forgot and reset password, platform Health, Support access, support team view and Platform log. After-shots of all 18 screens at phone and desktop size; axe colour contrast: 0 violations |

**Found and fixed while doing it:**
- **Support access page grew without limit.** It listed every grant and support event ever made (on a phone, about 17,000 px tall on the test database). It now shows live grants plus the latest 5 ended ones, and the latest 10 events with a link to the Activity log, which holds the full record.
- **Support team view cut off the role on phones.** Email and role now have a line each.
- **Walkthrough step 6.4 (Health)** found the Organisations page's hidden phone cards (also `dl` lists) before the Health list. This was the first walkthrough since part 1. Now it checks only visible lists. Its 10 follow-on failures went with it.

**Tests:** sign-out in the e2e tests and the walkthrough goes through one helper that opens the account menu when it is shown. Frontend 29/29 end-to-end and 22 unit; backend unchanged (182).

**Walkthrough after P1-UI:** phone (slow 3G) and desktop, in development mode and production mode, 127 steps each: 127 passed, 0 failed, 0 with no screen.

## Phase 2 slices (estates and property information)

| Slice | What | Backend commit | Frontend commit |
| --- | --- | --- | --- |
| P2-S1 estates | `Estate` (tenant, soft delete, unique name per organisation); list with counts, add, edit, archive, restore (Owner/Admin; reps read); `GET /organizations/current/market` for regions and size units; estates list, form and estate page | `b707ae1` | `8b0c23e` |
| P2-S1 review fixes | Estate names unique ignoring letter case **in the database** (index collation `en`/strength 2, same collation on the check, simultaneous requests: one 201, one 409); the pattern recorded in 07 for unit labels, plan names and campaign codes | `1e2815e` | — |
| P2-S2 units | `Unit` (tenant, soft delete, label unique per estate ignoring case, in the database); `/api/v1/units`: list by estate (natural order), add, edit, available ⇄ reserved, remove (Owner/Admin; reps read). Sold and allocated are set only by sales (Phase 4) and lock the unit; an archived estate's units are read-only; size unit from the market; price an integer of minor units ≥ 1 in the organisation's currency, which then can't change; unit counts on the estate summary; units tab on the estate page | `6779c53` | `717e31c` |
| P2-S3 payment plans | `PaymentPlan` (tenant, soft delete, name unique per estate ignoring case, in the database); `/api/v1/payment-plans`: list by estate (offered first), add, edit, stop or start offering, remove (Owner/Admin; reps read). Fixed or percentage deposit (basis points), 0–240 monthly instalments of a fixed amount or an equal split; only the amount for the chosen type is accepted; no instalments means a 100% deposit. Active plan count on the estate summary; payment plans tab on the estate page | `0b58f65` | `403f7c8` |
| P2-S4 property information | `PropertyInfoVersion` (tenant; never deleted; one open draft per estate and unique version numbers, in the database); `/api/v1/property-info`: versions by estate, one version, start a draft (copies the latest approved), save a draft, approve (any Owner/Admin, Q42), discard. Approved versions can never change (save, query updates and deletes refused by hooks; tested at the model level). Content checked against the estate's own plans and the market's title documents; prices stamped with the organisation's currency; canonical SHA-256 content hash. Sales reps see approved versions only. **`propertyInfoService.getApprovedForAi`**: the one read for AI functions; tests show drafts, discarded versions, archived and deleted estates and other organisations' data are never returned (§13). Estate summary shows the approved version and open draft; property information tab with editor, approve view and "changed since" | `6e5c5d3` | `cd956c6` |
| P2 seed | Demo Estates Ltd gets Palm Grove Estate and Cedar Court (units, payment plans, approved property information) and Riverside Gardens (units, draft only), per estate idempotent so an existing database is filled in (RUNBOOK §5); Second Homes Ltd has none | `e6c2840` | `b6166d1` (e2e use the seeded estates) |
| P2 walkthrough | `e2e/walkthrough/phase-2.spec.ts` (scenarios 9–17, 70 steps); results kept per pass and phase, one report per phase; design shots 18–26 with the contrast check; `docs/qa/phase-2-walkthrough.md` | this commit | `46f3049` |

**`GET /api/v1/organizations/current/market`** (approved 4 December 2026): the signed-in organisation's market settings (regions, size units, title documents, payment methods) for the estate and property information screens. Recorded in `docs/architecture/06-folder-structure.md`.

**Walkthrough at the end of Phase 2** (4 December 2026): Phase 1 and Phase 2 on phone (slow 3G) and desktop, in development mode and production mode. Phase 1: 127 steps per pass, 127 passed. Phase 2: 70 steps per pass, 70 passed. 0 failed, 0 with no screen. Phase 1 step 3.5 now expects Estates in a rep's menu. One Atlas disconnect during the first run hung a sign-in and failed four Phase 1 desktop steps; Phase 1 was rerun on that pass and in production mode (details and a question in `docs/qa/phase-2-walkthrough.md`). Design shots 18–26: 0 contrast violations at both sizes.

**Tests at the end of Phase 2:** backend 240 (was 182): estates, units, payment plans, property information (API), `tests/propertyInfo` (the AI read and the immutability hooks), the seeded estates, and operator cases for every new route. Frontend 37 end-to-end (was 29) and 33 unit (was 22): money and percentage helpers, property information editor and diff helpers.

## P2-FIX review fixes (4–5 December 2026)

| Fix | What | Backend commit | Frontend commit |
| --- | --- | --- | --- |
| 1. Speed | Each request's database round trips are counted in development (`DB_MONITOR_COMMANDS`, on by default there): the request log line ends with `db: [N queries, X ms]`. Round trips cut: one read loads a signed-in user with their organisation and session (`$lookup`), login reads the user with the organisation in one go, sign-up and verify-email don't read the same user twice, the password is hashed outside the transaction, audit entries are written with one insert inside the same transaction, and independent reads go together (`Promise.all`; never inside one transaction session). `tests/api/roundTrips.test.ts` holds each request to its count | `3537245` | — |
| 2. Database blips | `serverSelectionTimeoutMS` 5000, `socketTimeoutMS` 20000, Mongoose buffering 5 s. While the connection is down the API answers at once with 503 "Service temporarily unavailable, please try again." and `Retry-After: 5`; a request that can't reach the database ends the same way within about 5 s, and transactions don't retry it. The web app shows the message with a Try again button; a GET is sent once more on its own after 1 s. Tests: `tests/api/dbUnavailable.test.ts` (a stopped database: login, estates and sign-up answer 503 in under 6.5 s), `e2e/unavailable.spec.ts` (503 on a page and on sign-in, the automatic retry, a 16 s timeout) | `3537245` | `4099ec2` |
| 3. Phone units list | A compact row per unit (label, type and size, price, status badge); tapping it opens Edit, Reserve or Make available, and Remove (still confirmed), one row at a time. "Search by plot number" above the filters, ignoring case and punctuation; the filter counts follow it. Desktop keeps a table. `e2e/unitsMany.spec.ts`: 300 plots shown in about 0.2 s locally, and the search finds C-147 | — | `4099ec2` |
| 3a. Button colour | The design shots showed Remove without its red: `cn` took the text size `text-c14` for a colour. `cn` now knows the sizes c12–c30 (unit test) | — | `9fdfa9b` |
| 4. Walkthrough and design shots | Rerun of Phase 1 and Phase 2, phone (slow 3G) and desktop, development and production; Phase 2 scenario 18 (service unavailable) and units search and row actions added; design shots 27 (units search and actions) and 28 (service unavailable); Phase 1 step 6.20 waits for the activity log to load; RUNBOOK §10 (database region) | this commit | `9fdfa9b`, `c055073` |

**Request timings before and after.** Client time, the median of three, from this machine to the dev API, with the database queries each request makes (from the new log line).

Against `estapath-test` on Atlas, which is in AWS `us-east-1` (about 300 ms per round trip from here):

| Request | Before | After | Queries before → after |
| --- | --- | --- | --- |
| Sign-up | 4806 ms | 1810 ms | 9 → 7 |
| Verify email (signs in) | 5954 ms | 1677 ms | 9 → 6 |
| Login | 3448–3611 ms | 1070 ms | 8 → 5 |
| Logout | 1772 ms | 444 ms | 3 → 3 (sent together) |
| `/auth/me` | 1335 ms | 303 ms | 3 → 1 |
| Estates list | 2502 ms | 956 ms | 7 → 5 |
| Estate page | — | 910 ms | 5 |
| Units list | — | 641 ms | 3 |
| Team | 1459 ms | 613 ms | 4 → 2 |
| Activity log | 2653 ms | 877 ms | 7 → 5 |
| Refresh | 643 ms | 597 ms | 2 → 2 |

With the database next to the API (an in-memory replica set on this machine, standing in for the same region):

| Request | Before | After |
| --- | --- | --- |
| Sign-up | 343 ms | 317 ms |
| Verify email | 65 ms | 36 ms |
| Login | 303–323 ms | 280 ms (almost all the password check, bcrypt cost 12) |
| Logout | 17 ms | 9 ms |
| `/auth/me`, estates, units, team, activity | 3–7 ms | 2–5 ms |

**Target met when the server and database share a region:** login 0.28 s and signed-in pages under 10 ms of database time. Against `us-east-1` from Nigeria each round trip costs about 300 ms, so login still takes about 1 s; the region matters more than any code change. RUNBOOK §10: the production API and the Atlas cluster must be in the same region, as close to Nigeria as possible (AWS `af-south-1`, Cape Town), with the steps to check a cluster's region. **The current `estapath-test` cluster is in `us-east-1`; I have not changed Atlas.**

**Walkthrough after P2-FIX** (4–5 December 2026), phone (slow 3G) and desktop, development and production mode, on the final build. Phase 1: 127 steps per pass, 127 passed. Phase 2: 76 steps per pass (was 70: scenario 18 and two units steps), 76 passed. 0 failed, 0 with no screen. Two runs were not kept: the first development run met an Atlas outage (one request took 23 s, the connection pool was cleared once; the API answered 503 in 2 ms as designed), and the colour bug above needed a rebuild. Phase 1 step 6.20 then failed in production mode because it read the activity log before the new filter had loaded (a test bug; fixed and Phase 1 rerun in production mode). Details in `docs/qa/phase-2-walkthrough.md` (bugs 5–9).

**Design shots 1–28:** 0 contrast violations at both sizes (axe `color-contrast` on every shot).

**Tests after P2-FIX:** backend 243 (was 240): round-trip counts, the unreachable database and its error mapping. Frontend 42 end-to-end (was 37): the service-unavailable messages and retry, 300 plots, and the phone units rows; 35 unit (was 33).

## Phase 3 slices (buyers and pipeline)

| Slice | What | Backend commit | Frontend commit |
| --- | --- | --- | --- |
| P3-S1 buyers | `Buyer` (tenant, soft delete; phone in E.164, parsed in the organisation's country, **unique per organisation in the database** among buyers not removed: two simultaneous adds give one 201 and one 409), `BuyerContact` (WhatsApp, SMS and call addresses; active ones unique per organisation), `TimelineEvent` (append-only; separate kinds: system event, internal note, call log). `/api/v1/buyers`: list (recently changed first, cursor pages, stage counts, search by name or number, filters), add, one buyer, edit, timeline, stage, assignment (Owner/Admin), next action, switches, remove (Owner/Admin). Sales reps see and work only their assigned buyers (others are 404) and their new buyers are assigned to them. The same number stops an add and says whose it is; the same name only warns, with "Add anyway" (Q34). Every stage change, assignment and switch change writes a timeline system event and an audit event in the same transaction (a failed audit write rolls both back, tested). Switches: `salesAutomation` (off by default) and `paymentReminders`, which can't be on before a sale (validator, model hook and tests). Buyers screens: list with search and stage chips (50 a page, Show more), add and edit form, buyer page with Call and WhatsApp, stage, next action (in the organisation's time zone), assignment, switches, details and timeline; Buyers in both menus; buyer actions in the Activity log | `4e682e0` | `387a34e` |
| P3-S2 notes and calls | `POST /buyers/:id/notes` (staff-only note, max 5000), `POST /buyers/:id/notes/:noteId/hide` (the author only; the note is kept and a `note_hidden` event is added; the timeline leaves it out), `POST /buyers/:id/calls` (a call made or taken outside Estapath: direction, outcome, time — not in the future, not over a year ago — length, notes; the buyer's number on the right side; an answered call moves "last contact" forward). Each writes its audit entry in the same transaction; reps only on their own buyers. Timeline composer on the buyer page (Note / Call), calls and notes shown with a badge, Hide on your own notes, last contact in the details | this commit | `c64c9e5` |
| P3-S3 campaigns | `Campaign` (tenant, soft delete; reference code `[A-Z0-9-]{3,12}` **unique per organisation ignoring case, in the database**, removed campaigns keep theirs; generated from the platform, TK-01, TK-02 …, retried if two are added at once), `TrackedLink` (7-character slug **unique across organisations**), `LinkClick` (append-only, TTL 400 days, IP and browser as HMAC hashes only), `BuyerAttribution` (append-only, first touch marked). `/api/v1/campaigns` (reps read; Owner/Admin add, edit — never the code — pause/resume/end, remove) with links, clicks and buyers counted; `/campaigns/:id/links` (add, on/off, `qr.svg` made on request). **Public short link** `SHORT_LINK_URL/<slug>` (`/l/<slug>` here, `go.<domain>/<slug>` in production): records the click, then 302 to `wa.me` with the message and `[ref CODE]` (≤ 140 characters), `m.me/<page>?ref=CODE`, `ig.me/m/<account>` or the https page; unknown slugs 404 and switched-off links, inactive or removed campaigns and suspended organisations 410 with a plain page that echoes nothing. A new buyer can be added from a campaign (first-touch attribution). Campaigns screens for the Owner/Admin | this commit | `75ba00d` |
| P3-S4 ref-code detection | `POST /campaigns/detect` (a pasted message → the campaigns whose codes it mentions: "[ref TK-07]", "ref: tk-07", "REF TK-07", any letter case, up to 5, in order; words like "reference" don't count; nothing is stored), `PATCH /buyers/:id/campaign` (link a campaign found in a message or chosen: a `BuyerAttribution` touch, the first one becomes the buyer's campaign, a `campaign_detected` timeline event and an audit entry in one transaction; reps on their own buyers). A new buyer records how its campaign was found. Add-buyer form: "Their first message" fills in the campaign; buyer page: Campaign card with "Paste a message from the buyer" → "Link to …" | this commit | `dec8ada` |
| P3-S5 inspections (Q37) | `Inspection` (tenant, soft delete; physical or video; estate must be active and the unit in that estate; the three indexes from 07 §4; a model hook keeps cancel reasons on cancelled ones only and outcomes on completed ones only). `/api/v1/inspections`: list (upcoming by time, or a buyer's newest first; reps see only their buyers'), book, one, change (only while booked), status (completed with interest, concerns, notes and a follow-up; no-show; cancelled with a reason). Booking moves the buyer to Inspection scheduled and completing it to Inspection completed, forward only, each with a timeline event and audit entry in the same transaction; a follow-up becomes the buyer's next action. Buyer page: Inspections card (book, change, Completed / No-show / Cancel it). Inspections page in both menus, grouped Still to close / Today / Tomorrow / Later | this commit | `edaa31f` |
| P3-S6 CSV export | `GET /api/v1/exports/buyers` (Owner/Admin; sales reps only with **Export data**, and then only their assigned buyers): the list's filters (stage, search, team member, unassigned), UTF-8 with a byte order mark so Excel shows names like Adébáyọ̀, CRLF lines, quoted per RFC 4180; **cells starting with `=` `+` `-` `@`, a tab or a return get a leading apostrophe** so no formula runs (03 §5); labels as the app shows them, dates in the organisation's time zone, money as plain decimals; read from a cursor, at most 20,000 rows. Each export is an audit entry (`export.buyers`: rows, stage and assignment filters, whether a search was used — never the rows or the search text). CORS exposes `Content-Disposition` only. **Fixed a P3-S1 isolation bug:** a rep's `assignedUserId` or `unassigned` filter replaced their own scope in the list, so a rep could list another rep's or unassigned buyers; the scope now always applies (regression test). Web: Export CSV / Export these on the buyers list, Exports in the Activity log | this commit | `f388fd5` |
| P3-S7 seed, walkthrough, shots, timings | Seed (spec §11): three campaigns with a tracked link each (TK-01, IG-01, FB-01) and 20 buyers across Enquiry to Lost with their history (notes, an answered call, inspections and outcomes, campaign touches, overdue next actions), split between the two reps and unassigned, idempotent (RUNBOOK §5). **The index sync now registers every model**: the seven Phase 3 models were missing from `src/scripts/entities.ts`, so production would have run without their indexes (unique phone and reference code included); a source-rule test catches it now (RUNBOOK §7). `e2e/walkthrough/phase-3.spec.ts` (scenarios 19–28: a rep's pipeline on a phone, seeded buyers and assignment, campaigns and the short link, ref-code detection, inspections, CSV export and Export data, isolation and attacks, the Activity log, accessibility, request times); `npm run walkthrough` runs one process per phase. Fixes found by the walkthrough: date fields keep their focus ring on the calendar button; the buyers list, the Activity log and the inspection form's units show only the latest request's answer. Design shots 29–37 | `70a145d`, `728fef7`, this commit | `b631c80`, `643b8af`, `4729c43` |

**Tests after P3-S7:** backend 344 (the seed: campaigns, 20 buyers across the stages, reps see only theirs, idempotent; every entity registered for the index sync). Frontend 58 end-to-end (a slow first page doesn't replace a search's answer; a slow filter doesn't replace the next one in the Activity log) and 40 unit. Walkthrough: Phase 1 127/127, Phase 2 76/76, Phase 3 77/77 on phone and desktop, development and production mode.

**Tests after P3-S6:** backend 342 (`tests/api/exports.test.ts`, 10: the file and its columns, formula escaping in every cell, filters, audit entry, the row limit, Export data on and off, reps' scope, isolation, operators; the rep-filter regression in `buyers.test.ts`; the exposed CORS header). Frontend 56 end-to-end (`e2e/export.spec.ts`: the owner downloads all buyers and one stage; a rep without Export data has no button and gets 403).

**Tests after P3-S5:** backend 331 (`tests/api/inspections.test.ts`, 14: booking, automatic stage moves forward only, outcomes and follow-ups, cancel reasons, no-show, change only while booked, reps on their own, isolation, XSS; operator cases for every inspection route). Frontend 54 end-to-end (`e2e/inspections.spec.ts`: a rep books on a phone, sees it under Tomorrow, completes it with an outcome; change, cancel with a reason, no-show; outcome text in the plain-text security test).

**Tests after P3-S4:** backend 317 (detection and linking in `tests/api/campaigns.test.ts`; operator cases). Frontend 52 end-to-end (a rep pastes a message on the add form and on the buyer page).

**Tests after P3-S3:** backend 311 (`tests/api/campaigns.test.ts`, 25: codes, races, destinations, the redirect and its hashing, inactive links, TTL, attribution, isolation, roles, XSS; operator cases for every new route and the short link). Frontend 51 end-to-end (`e2e/campaigns.spec.ts`: add a campaign and link, QR code, the short link to WhatsApp with the code, off → 410, a rep's buyer from a campaign, pause/resume/end; campaign fields in the plain-text security test).

**Tests after P3-S2:** backend 285 (`tests/api/timeline.test.ts`, 14: notes, hiding, calls, last contact, atomicity, isolation, XSS; operator cases for the two new write routes). Frontend 48 end-to-end (notes and calls on a phone; note and call text in the plain-text security test).

**Tests after P3-S1:** backend 271 (was 243): `tests/api/buyers.test.ts` (28) and operator cases for every buyer route. Frontend 47 end-to-end (was 42): `e2e/buyers.spec.ts` (a rep adds a buyer on a phone and moves them Enquiry → Negotiation → Lost; duplicate number and similar name; switches; rep isolation and assignment; 300 buyers: first 50 shown in 162 ms, Show more, search) and the buyer fields in the plain-text security test. 40 unit tests (was 35): time-zone inputs and phone display.

## P3-FIX review fixes (5 December 2026)

| Part | What | Backend commit | Frontend commit |
| --- | --- | --- | --- |
| A1 campaign rep (Q33) | An Owner/Admin who adds a buyer from a campaign and leaves the assignee empty gives the buyer to the campaign's rep, if that rep is still an active team member (a rep who has left is skipped; an assignee chosen by hand wins). A sales rep's own new buyer stays theirs. On the add-buyer form, choosing such a campaign (or pasting its code) puts the rep in the assignee picker with a line saying why; the owner can change it. API tests (5) and an e2e test | this commit | this commit |
| A2 search | A full phone number is an exact `phoneE164` match on the unique phone index (checked with the query plan). Name search stays word-start. Timed over 5,000 buyers in the in-memory database: **full phone 8–14 ms, name ("okafor", 500 matches) median 9–11 ms** (`tests/api/buyerSearch.test.ts`) | this commit | — |
| A3 walkthrough reset | `npm run walkthrough:reset` (estapath-test only, never production): removes the walkthrough, design-shot and e2e records (`QA …`, `qa+…`) and what hangs off them in the seeded demo companies only, never seeded records or other companies, then reruns the seed; `npm run walkthrough` calls it first (RUNBOOK §3). Walkthrough and design-shot data now always use the QA markers. The first runs on estapath-test removed 88 buyers, 18 campaigns, 24 estates, 72 invitations, 69 support grants and their 498 timeline events, 264 contacts, 36 campaign touches, 54 inspections, 18 links with 20 clicks, 96 units, 48 payment plans, 96 property information versions and 690 audit entries; the demo company is back to the seed (20 buyers, TK-01, IG-01, FB-01, 3 estates, 4 people) | this commit | this commit |
| A4 walkthrough gaps | Phase 3 scenarios 29–32: edit a buyer (name, city, budget, interests; a rep edits only their own), remove a buyer (gone from list and search, Buyer not found, no Remove button for a rep and 403, the number free again), hide a note (only its author; 403 for anyone else), edit a campaign (name and message: the preview and the redirect use the new message), pause → 410, resume, end → 410 for good, the QR code decoded in the test (`jsqr`) to exactly the short link and followed as a buyer, an https web-page campaign, a campaign with a rep (A1). **Two bugs found and fixed:** (1) editing a campaign dropped its rep and estate, because the pickers were filled after their lists loaded (and on slow 3G the owner could save first); the pickers now hold the saved values from the start (e2e regression); (2) an ended campaign could be started again through the API, so its printed links could come back; ended is now final (400, API test) | this commit | this commit |

**Tests after P3-FIX Part A:** backend 354 (Q33 campaign rep, 5; search over 5,000 buyers with the phone index plan, 2; the walkthrough reset's guard and removal rule, 2; an ended campaign stays ended). Frontend 60 end-to-end (the campaign rep in the assignee picker; editing a campaign keeps its estate and rep when the lists load late) and 40 unit.

## P3-UI corporate polish (5 December 2026)

This pass changes colours and layout only. The one new feature is the home dashboard. The style direction, every token (old → new, with contrast ratios) and the reserved AI pair are in [docs/design/p3-ui/README.md](docs/design/p3-ui/README.md).

| Part | What |
| --- | --- |
| B1 neutrals | The green-tinted greys are now cool slate. Page `#f8fafc`, cards `#ffffff`, card borders `#e2e8f0`, dividers and hover fill `#f1f5f9`, headings `#0f172a`, body `#334155`, secondary `#5b6b80`, input borders `#7c8ba1` (3.46:1 on white). Each colour token was renamed and every use updated (70 files); a grep finds no old token. The contrast ratios are recorded in `globals.css`. |
| B2 status | Paid, active and success are now emerald `#047857` on `#ecfdf5` (5.21:1), clearly unlike the primary. Overdue is now rose `#be123c` on `#fff1f2`. Every badge shows an icon and a word: buyer stages, inspection statuses, campaign statuses, platform statuses and overdue next actions. The inspections list now shows its badge on phones too. |
| B3 AI | The violet pair `#5b21b6` on `#f5f3ff` (8.19:1) is reserved for AI-drafted content from Phase 5 and not used yet. |
| B4 style | Mostly white and slate; primary green only for buttons, links and the active menu item; amber only in the logo. 12 px cards, 1 px borders, very light slate shadows. A desktop sidebar with an icon per item; the phone tabs are unchanged. |
| B5 dashboard | `GET /api/v1/dashboard` counts everything in one request. It returns buyers added this month (by first enquiry), inspections this week (Monday to Sunday, not cancelled), buyers by stage, the Needs attention lists (overdue next actions, inspections today, and unassigned buyers for Owner/Admin only; up to 5 items each with a count) and the 8 newest buyers. Weeks and days are calculated in the organisation's time zone (`src/utils/zonedTime.ts`, daylight-saving safe). A rep sees only their own buyers and those buyers' inspections; another company sees nothing (API tests). The page shows the greeting ("Good morning, Ada" in the organisation's time zone), one summary line, key-number cards that open the filtered lists (`/buyers?stage=…`, `/buyers?enquiredFrom=…`, `/inspections`), Needs attention with each item opening the buyer, Recent buyers (a table on desktop, the compact list on phones) and an empty state for a new company. The buyer list and the CSV export take `enquiredFrom`. |

**Tests after P3-UI:**
- Backend: 364. New ones cover the dashboard (6: whole-organisation counts, rep scoping, another company sees nothing, sign-in required, unknown keys and operators refused, names as text), `enquiredFrom` on the buyer list, and the time-zone helpers (3).
- Frontend: 62 end-to-end (new: the dashboard cards open the filtered lists; a rep has no unassigned list) and 40 unit.
- Walkthrough: new Phase 3 scenario 33 (home dashboard).
- Design shots: new shots 38 (rep dashboard) and 39 (empty dashboard).

**Verification (after Parts A and B):**
- Backend: 364 tests pass.
- Frontend: lint (no errors; 10 old warnings), type check, 40 unit and 62 end-to-end tests pass.
- `npm run walkthrough:reset`, then the four walkthrough passes:

| Pass | Phase 1 | Phase 2 | Phase 3 |
| --- | --- | --- | --- |
| Development, phone (slow 3G) | 127/127 | 76/76 | 113/113 |
| Development, desktop | 127/127 | 76/76 | 113/113 |
| Production, phone (slow 3G) | 127/127 | 76/76 | 113/113 |
| Production, desktop | 127/127 | 76/76 | 113/113 |

Notes on the runs:
- The first full run had failures. Three came from timing races in the walkthrough tests, now fixed (see the QA report). Two were "Service temporarily unavailable" while adding a buyer, when the test database in us-east-1 stalled for about 37 s and then briefly could not be reached.
- The production desktop pass was run again, from the reset, once the database answered.
- Each reset before a run removed what the previous run left. For example, the one before the second production run removed 22 buyers, 6 campaigns, 2 estates, 74 timeline events, 66 contacts, 8 campaign touches, 6 inspections, 6 links with 10 clicks, 8 units, 4 payment plans, 8 property information versions, 2 invitations, 2 support grants and 114 audit entries. It removed no seeded records and nothing from other companies.
- Dashboard request: GET /dashboard 0.8 s (desktop) and 1.4 s (phone, slow 3G) in production mode; 1.4 s and 3.0 s in development mode. The database is about 300 ms a round trip away.

## Phase 4 slices (sales, instalments and payments)

| Slice | What | Backend commit | Frontend commit |
| --- | --- | --- | --- |
| P4-S1 ledger engine | **Nine collections** (07 §5), each with the tenant plugin, its 07 indexes and registration for the index sync: `Sale` (soft delete; one active sale per unit, enforced by a unique index), `ScheduleVersion`, `Instalment`, `Payment`, `PaymentEvent` and `LedgerEntry` (append-only), `SaleAccount` and `PaymentState` (caches and locks, never deleted), `PaymentParty` (never deleted; anonymised later, Q48). `Unit.currentSaleId` added. **Schedule generator** (Q29): calendar dates, month-end clamping, the rounding remainder on the last instalment, the deposit as instalment 0; fixed amounts are balanced on the last instalment. **`ledgerService`**: create a sale (with Q23 unapplied money), record, confirm, reject, correct a verification, match and re-match, partial and full reversal, partial refunds, refund from instalments (Q24), credit applied automatically (Q20), plan change (Q26), manual re-allocation (Q28), cancel (Q25), and rebuilding the caches. Each operation is one transaction, writing exactly what 07 §10 lists plus the buyer stage (Q32), timeline and audit. `SaleAccount` and `PaymentState` are written only with `version` / `lastSequence` in the filter, and `matchedCount !== 1` throws `LockConflictError`. **`ledgerHistory`**: a sale's position and a buyer's statement as of a date, as recorded or as corrected. **Fixed an earlier gap:** `bulkWrite` deletes and `document.deleteOne()` got past the soft-delete plugin and hard-deleted records; both are refused now (plugin test). Backend only: the routes come with S2 and S3 | this commit | — |
| P4-S1 follow-up (your answers to the approval) | **The walkthrough reset's own user.** `npm run walkthrough:reset` connects only with `WALKTHROUGH_RESET_MONGODB_URI` (Atlas user `estapath`, readWrite on `estapath-test`). If it is unset, or equal to `MONGODB_URI`, it refuses and the walkthrough stops; there is no fallback. The estapath-test and not-production guards are kept. Production start-up refuses to run if the variable is set (like `SEED_PASSWORD`). **It now also removes QA sales and payments** with their ledger lines, events, schedules and caches. A unit they sold is available again. A seeded sale that had a QA payment has its cache rebuilt to its earlier figures. The seed's payments (`SEED-…`) are never removed. **Start-up privilege check** (`DB_PRIVILEGE_CHECK`, on in development and in the production-mode walkthrough): a warning, naming collections only, when the app's user can delete from an append-only collection. **RUNBOOK §8:** production uses only `MONGODB_URI` and `MIGRATION_MONGODB_URI`. **RUNBOOK §8a:** the nine Phase 4 collections (and Phase 3's), the `estapath` reset user, and a checklist for Atlas. **Tests:** `tests/api/walkthroughReset.test.ts` ("connects only as its own database user…", "removes a QA payment recorded on a seeded buyer's sale…; the seeded sale's figures equal its figures before"); `tests/api/dbPrivileges.test.ts` (a database with access control on: an over-privileged user is warned about; a user with exactly the §8a role is not, and really can't delete); `tests/utils/config.test.ts` ("refuses the walkthrough reset's database user"). Backend 465 | this commit | — |
| P4-S2 sales on the buyer's page | **API** (`src/sale/` router, controller, validator, read service):
- `POST /sales/preview`: the schedule, saving nothing.
- `POST /sales`: record a sale.
- `GET /sales?buyerId=` and `GET /sales/:id`: the schedule from the SaleAccount cache with each instalment's state on today's date (paid, part paid, overdue, to come); price, paid, balance, credit, overdue (since when), next due; the buyer's unapplied money.
- `POST /sales/:id/plan-change/preview` and `/plan-change` (with a reason).
- `POST /sales/:id/cancel` (with a reason; for the buyer's only sale, Negotiation or Lost with a reason).
- `POST /sales/:id/apply-unapplied`.

Owner/Admin for every write; a rep reads only their buyers' sales (404 otherwise). **Idempotency-Key** on the four money POSTs (`IdempotencyRecord`, TTL 48 h, `src/middleware/idempotency.ts`): the same key and request replays the first answer; the same key with another request is 422; one still running is 409; a failed request is forgotten. `ledgerService.previewSale` and `previewPlanChange` share the schedule arithmetic with `createSale` and `changePlan`; `applyUnapplied` is new (Q23 after the sale exists).

**Screens:**
- the buyer page's Sales card;
- "Record a sale" in the Stage card, replacing the Phase 3 note;
- `/buyers/[id]/sales/new`: estate, unit with a filter box, agreed price, plan or custom terms, dates, "Show the schedule" before Save, and "Apply ₦X unapplied money to this sale";
- `/sales/[id]`: figures, the schedule with icon-and-word badges (paid emerald, overdue rose), and the unapplied-money offer;
- `/sales/[id]/change-plan` (kept instalments shown in the preview) and `/sales/[id]/cancel`;
- timeline lines for the sale events.

**P3-UI item (b) fixed:** the stage badge shows only once on the buyer page (in the header). **Tests:** `tests/api/sales.test.ts` (23), with the sale routes added to the operator and unknown-key tests; `e2e/sales.spec.ts` (3): an owner records, changes and cancels a sale on a phone; a rep is offered none of it; script-like text stays plain text. Backend 488, frontend 65 e2e + 40 unit | this commit | this commit |
| P4-S3 recording payments and verification | **Receipts:** `StoredFile` (tenant, never removed: retention would purge the file and keep the record), `storageUtil` with a local-folder adapter (`STORAGE_LOCAL_DIR`, default `.data/uploads`, git-ignored; no cloud bucket). `POST /files/receipts` takes the file's bytes (record_payments): the type is read from the bytes (JPEG, PNG or WebP, whatever the browser claims; anything else 415), the size is capped (`RECEIPT_MAX_BYTES`, 5 MB, 413 in words), the SHA-256 is kept, and the answer lists payments already carrying the same receipt. `GET /files/receipts/:id` serves it privately (`no-store`, `nosniff`, a sandbox CSP) to Owner/Admins, the uploader and the rep whose buyer's payment carries it; anything else, and another organisation's id, is 404. **Payments** (`src/payment/` router, controller, validator, read service):
- `POST /payments` (Idempotency-Key): amount, date paid, method (the market's), reference, sender name, bank and last 4 digits, receipt, buyer and sale optional; pending verification; possible duplicates linked;
- `GET /payments?list=verification|unmatched`: the queue (oldest first) and the unmatched list; `GET /payments/:id` with figures, sender, receipt, duplicates and history;
- `POST /payments/:id/confirm|reject` (corrections name the outcome they replace and give a reason; Q22 enforced), `/match` (re-match: Owner/Admin, with a reason), `/reverse` and `/refund` (Owner/Admin);
- `GET /sales/:id/payments` and `GET /sales/:id/position?asOf=&view=`; `PATCH /organizations/current/settings` (`requireDifferentVerifier`, Q22, off by default).

**Screens:** `/payments` (To verify, with the receipt beside each payment and Confirm / Reject with a reason; Unmatched), `/payments/new` (from the sale page or unmatched; the receipt uploads when chosen and warns of a duplicate), `/payments/[id]` (decisions, correction, match or move, where the money is, receipt, duplicates, history), `/payments/[id]/reverse` and `/payments/[id]/refund` (separate pages and words), the sale page's Payments card and "Where it stood on a day" control, the refund step on the sale page after a cancellation or a plan change that leaves credit (`/sales/[id]/refund`), and the Q22 setting on the Company page. Payments is in the menu for Owner/Admins and for reps who may record or verify payments. **Walkthrough reset:** QA receipts go too (record and file), unless a remaining payment carries them; docker compose keeps uploads in the backend's `.data/uploads`. **Tests:** `tests/api/payments.test.ts` (36), payment routes in the operator and unknown-key tests, `StoredFile` in the isolation and no-delete tests, receipts in the reset test; `e2e/payments.spec.ts` (7). Backend 525, frontend 72 e2e + 40 unit | this commit | this commit |
| P4-S4 collections | **API:** `GET /collections` (`src/collections/`): collected this month (confirmed by the date paid, less reversals) and waiting to be verified; overdue amount, buyers and sales, leaving out sales covered by pending payments (decision 19); due in the next 7 and 30 days; the overdue sales, most overdue first (oldest unpaid due date, then the larger amount), with amount, instalments, days overdue, rep and pending money. Reps get their assigned buyers only; no permission needed. `GET /exports/payments?from=&to=` and `GET /exports/sales` (export_data, formula escaping, UTF-8 BOM, audit entry with the row count, 20,000-row limit, rep-scoped; anonymised senders stay removed). `GET /dashboard` adds `collections` (the key number) and `attention.overdueInstalments`. **Screens:** `/collections` (four figures, the overdue list opening each sale, downloads for export_data); Collections in the nav for everyone; the dashboard's Collected this month card and Overdue instalments group; the key-number cards keep their own height on desktop (P3-UI fix a). **Tests:** `tests/api/collections.test.ts` (19: a hand-calculated organisation with every case, rep scoping, isolation, covered and uncovered, attacks, both files); operator cases in `input.test.ts`; `e2e/collections.spec.ts` (3, QA buyer and sale only). Backend 544, frontend 75 e2e + 40 unit | e07a48a | 00dfb88 |
| P4-S5 seed, walkthrough and design shots | **Seed (spec §11):** `src/scripts/seedSales.ts` and `seedSales.data.ts` add six plots to Palm Grove (A-9 to A-12, B-5, B-6) and seven buyers with money plus one unmatched payment: on time with a rejection corrected (Bola Adebayo), part paid (Emeka Nwachukwu), overdue with a reversal and a pending receipt (Sola Martins), overpaid with credit (Kunle Adeyemi), fully paid outright (Grace Okon), cancelled and refunded (Musa Danjuma), money held on a buyer with no sale (Rita Ugo), unmatched (J. Okoro). References start `SEED-`, so the walkthrough reset keeps them; figures worked out by hand in the data file and checked in `tests/api/seed.test.ts` (RUNBOOK §5). **Walkthrough:** `e2e/walkthrough/phase-4.spec.ts`, scenarios 34–43: Enquiry to Fully paid, every money case through the screens against hand-calculated figures, as of three past days in both views, two browsers confirming and rejecting one payment, receipts, permissions, isolation and attacks, the seeded money (read only), accessibility and request times. Every money scenario has its own QA estate, buyers, sales and payments. **Design shots:** the Phase 4 screens with every WCAG 2.1 A/AA axe rule (0 violations), P3-UI fixes (a) and (b) checked, and money figures checked to fit their cards. **Fixed (each with a test that failed first):** nothing on a cancelled sale is overdue or due next (API test); the account menu's name includes the initials it shows (WCAG 2.5.3, e2e); key numbers three to a row and sale/payment figures three at most, a money figure never wraps (design check). Results and request times: [docs/qa/phase-4-walkthrough.md](docs/qa/phase-4-walkthrough.md). Backend 549; frontend 76 e2e + 40 unit | 02f5f6d, 96d2e34 | 9141872 |
| P4 Part A (6 Dec): Q28 screen and walkthrough 44–48 | `POST /sales/:id/reallocate` (Owner/Admin, Idempotency-Key, reason required): money paid on one instalment moved to one that still owes. Paid and balance unchanged; timeline `sale_reallocated` and audit `sale.reallocated`. Frontend `/sales/[id]/move-money`; the timeline shows plan changes' old and new terms. Walkthrough 44–48 (plan change + credit, re-match, partial reversals, partial refunds, Q28), each with its own QA estate; 108/108 phone and desktop. Backend 553; frontend 77 e2e + 40 unit | eceec5a | 73589b4 |

**Tests after P4-S1:** backend 457 (was 364), 93 new in `tests/ledger/`, and the soft-delete plugin test extended:

- `workedExamples.test.ts`, one test per example of 04, with the exact documents, amounts, `effectiveAt` values and transaction boundaries, checked field by field:
  - "Sale S1 has the schedule of 04 §4"
  - "Example 1 — a partial payment: T1 record (pending, no entry), T2 confirm (L1 on I0, SaleAccount v0 → v1)"
  - "Example 2 — one payment covering several instalments: L2 I0, L3 I1, L4 I2 (a prepayment), SaleAccount v1 → v2"
  - "Example 3 — overpayment creates credit: L5 I3, L6 I4, L7 credit ₦300,000; balance 0"
  - "Example 4 — two partial refunds against one payment: L8 and L9 adjust L7; the third (₦200,000) is refused with 409 and writes nothing"
  - "Example 5 — 5a partial reversal (L10 adjusts L4, L11 credit applied from P3 to I2) and 5b full reversal (L13 adjusts L12)"
  - "Example 6 — a rejected receipt (E15, verify:root) later corrected (E16, verify:E15, L14 dated 22 Apr)"
  - "Example 7 — a payment matched to the wrong buyer, then corrected in one transaction touching both sales (E19, L16 on S1, L17 on S2)"
  - "Example 8 — S1 reconstructed as of 15 Feb, 10 Apr and 24 Apr, as recorded and as corrected". It asserts both tables of 04 cell by cell, and the 16 entries L1–L16 with both dates.
  - "Example 9 — reservation money with no sale: confirmed (unapplied), partly refunded (L18), then applied when S3 is created (E23, L19, P7 lastSequence 3 → 4)"
- `handCalculatedDataset.test.ts` with its fixture `fixtures/handCalculatedDataset.ts`:
  - The fixture's comments work out every figure by hand, step by step: 25 steps on one sale, plus a stray buyer's payments.
  - It covers all 11 entry types, checked by a test.
  - The test checks the sale's figures, each of the 9 payments' figures and its invariant, the sale on 4 past dates in both views (8 tests), and 8 buyer statements.
  - The rebuild test deletes every `SaleAccount` and `PaymentState`, rebuilds them from the ledger, and gets identical figures.
- `concurrency.test.ts`, each race run 5 times with `Promise.all`:
  - two admins confirm and reject at once: exactly one outcome, the other 409;
  - two refunds over the limit: at most one succeeds;
  - a refund racing the "apply unapplied money at sale creation" step: never both;
  - two sales for one unit: one succeeds, one 409;
  - two payments confirmed at once: no instalment overpaid;
  - a stale version: retried, never skipped;
  - a lock that keeps failing: 409.
- `failureHalfway.test.ts` runs 15 operations. Each one fails once right after its first write and once at its last write. Every money record, unit, buyer, sale, timeline and audit count is unchanged, and the same operation then succeeds.
- `models.test.ts`:
  - every update path is refused on the five append-only collections;
  - every delete path, `bulkWrite` included, is refused on all nine;
  - no source file calls a delete on a financial model;
  - the entry and event validation rules hold.
- `schedule.test.ts`: month-end, leap year, year end, remainder, percentage deposit, no deposit, fixed amounts, refusals.
- `accessAndIsolation.test.ts`:
  - `record_payments` and `verify_payments`, with reps limited to their own buyers;
  - Q22 on and off;
  - the Owner/Admin-only operations;
  - rule 8;
  - correction conflicts;
  - the plan-change price guard;
  - another organisation's ids answer 404 for all 17 operations and reads;
  - finds, counts and aggregations of all nine collections stay in their organisation.

## Decisions made during Phase 4

Your answers of 5 December 2026:
- **Fixed-amount plans:** the instalments use the fixed amount and the last one balances the price. If the fixed amounts reach the price before the last instalment, the sale is refused with "Use custom terms".
- **Plan change: price and terms, with guards.**
  - Owner/Admin only, with a reason.
  - The new price is never below what the kept instalments are due.
  - The price is on each `ScheduleVersion`. `Sale.priceMinor` changes only with a new version, in the same transaction.
  - Kept instalments stay. The new ones cover the new price less the kept ones.
  - The new deposit applies only if the old deposit had nothing paid.
  - Open credit is then applied (rule 2).
  - The timeline and audit log show the old and new price and terms.
- **Correcting confirmed → rejected releases the money:** `allocation_released` / `credit_released` entries are written for its open lots, and sale credit is then re-applied. This is refused (409) if the payment has a refund or reversal.
- **Cancelling a buyer's only active sale:** the person cancelling chooses Negotiation, or Lost with a reason.

How I read 04 and 07 where they leave room (please check):
1. **PaymentState is written at confirm** (07 §10), although example 1's T2 shows only the event, the entry and the SaleAccount.
2. **SaleAccount starts at version 0**, as example 1's filter `{ version: 0 }` shows. It starts at 1 when the creating transaction also writes entries, as example 9 shows.
3. **"As of D"** covers the whole of day D in the organisation's time zone:
   - As recorded: `createdAt` before the next midnight.
   - As corrected: `effectiveAt` before the next midnight.
   - **Overdue** is what is owed on instalments due before D, so an instalment due on D is not yet overdue.
   - The schedule in force is the latest version created (as recorded) or effective (as corrected) by then. The first schedule takes effect at the start of the sale date.
4. **An adjustment never takes effect before the lot it adjusts.** For lots of the payment itself, this is exactly 04's rule: a reversal is dated the payment's `paidAt`, a refund the payout date, a release the `paidAt`. A lot made by `credit_applied` is dated when the credit was applied, so its adjustments are dated no earlier. Otherwise the "as corrected" view would subtract money before it was there.
5. **A manual re-allocation (Q28) is dated when it is made.** The money really sat on the first instalment until the decision, which is unlike a wrong match. It is recorded as release + allocation pairs, newest lot first, with an `adminReallocationId`.
6. **The order credit is used in:**
   - Automatic application (rule 2) uses the oldest credit lot first, on the oldest owed instalment.
   - Reversals and refunds use the payment's own credit lots newest first, as rule 3 says.
   - "Latest instalment first" means by due date, then sequence.
7. **A plan change that replaces an unpaid deposit** makes the new deposit due on the day of the change. The new instalments are numbered after the kept ones.
8. **The buyer stage** (Q32) is worked out over the buyer's active sales:
   - all of them fully paid → Fully paid;
   - any money paid on any of them → Paying instalments;
   - otherwise Purchased.
   - It is written in the same transaction, with the usual timeline event and audit entry. Each money transaction therefore writes the stage-change audit entry as well as its own.
9. **Permissions:**
   - Recording needs `record_payments`; verifying (confirm, reject, correct) needs `verify_payments`. A rep acts only on buyers assigned to them; others answer 404. Unmatched payments can be recorded by anyone with `record_payments`, but only an Owner/Admin verifies them.
   - The first match needs `record_payments`. Re-matching an already matched payment moves money between sales, so it is Owner/Admin only. In example 7 "the rep notices"; I read that as the rep raising it, not making the change.
   - Creating, changing and cancelling sales, re-allocation, reversals and all refunds are Owner/Admin only. Q24 says this only for refunds from instalments; I applied it to every refund.
10. **A payment confirmed against a cancelled sale** stays unapplied on the buyer. Matching to a cancelled sale is refused.
11. **The unmatched queue's partial index** uses a derived `isMatched` flag on `PaymentState`. MongoDB doesn't accept "field missing" in a partial index, so 07's `{ currentBuyerId: { $exists: false } }` can't be built.
12. **`SaleAccount` has an `isActive` field; `ScheduleVersion` has `priceMinor`, `depositMinor` and `changeReason`.** These are the price history you asked for. `PaymentState` has `lastOperationId`, so a cache write is always a real write and two operations always conflict.
13. **Idempotency keys** (04 §6.5) belong to the money routes, so they arrive with the routes in S2/S3, together with `IdempotencyRecord`. `StoredFile` (receipts) arrives with S3.
14. **(Your answer of 5 December 2026) The walkthrough reset has its own user,** `estapath` (`WALKTHROUGH_RESET_MONGODB_URI`), with no fallback to `MONGODB_URI`.
    - A value equal to `MONGODB_URI` is refused too, since it would not then be its own user.
    - Production refuses to start with the variable set.
    - The start-up privilege check treats a database without access control (local and in-memory databases) as "anyone connected can delete", and warns about that too.
15. **(Your rule of 5 December 2026) Walkthroughs, end-to-end tests and design shots change only QA money records.**
    - They may read seeded sales and payments.
    - They never record on, confirm, reject, reverse, refund, re-match or re-allocate a seeded sale or payment, and never change or cancel a seeded sale.
    - Every money scenario creates its own QA buyer, sale and payments.
    - The reset recognises a QA payment by its buyer or sale, by the person who recorded it, or by a `QA …` sender name or reference.
16. **Sale screens (P4-S2):**
    - **Agreed price:** the agreed price may differ from the unit's list price. The form starts from the list price and sends a price only when it was changed.
    - **Instalment states:** worked out on today's date in the organisation's time zone: paid; part paid (money on it, not yet due); overdue (owed and due before today); to come. The sale is Overdue if any instalment is, Fully paid, Cancelled, or else On track.
    - **Unapplied money after the sale exists:** an Owner/Admin can apply the buyer's unapplied money to an active sale from the sale page. The request carries the amount they saw and is refused (409) if it has changed.
    - **Cancelling:** where the buyer goes (Negotiation, or Lost with a reason) is asked only when it is their only active sale.
    - **Refunds:** the refund itself comes with P4-S3. Until then, the cancelled sale shows the money paid on it; S3 adds the "Refund the buyer" step after a cancellation or plan change.
17. **Idempotency (P4-S2):** a key is 16–100 letters, digits, `-` or `_` (the browser sends a UUID, or 32 hex digits where the page isn't on https or localhost).
    - **One key per unchanged request:** the screens keep the same key while the request is unchanged, so a second tap or a retry on a bad connection does nothing twice; a changed request gets a new key.
    - **Stored answers:** an answer is stored as the JSON sent, at most 16 KB.
    - **The key is checked after validation:** a refused request never uses it up.
18. **Payments (P4-S3):**
    - **Dates:** a payment's date and a payout date are calendar days in the organisation's time zone, stored as the start of that day; neither may be after today.
    - **Who sees a payment:** Owner/Admins see all; a rep sees their buyers' payments and the unmatched ones they recorded. The verification queue lists matched payments only (an unmatched one can't be confirmed); a rep with verify_payments sees their buyers' payments there.
    - **Receipts:** a receipt can be attached by whoever uploaded it (an Owner/Admin may attach anyone's). The type comes from the file's bytes; there is no virus scanner yet, so a sniffed image is marked clean.
    - **Corrections:** shown only while no money has been reversed or refunded (the ledger refuses it then).
    - **The refund step** is offered on the sale page whenever a cancelled sale has money paid on it, or an active sale has credit (after a plan change that lowered the price); it lists the sale's confirmed payments with money left, and each refund is recorded against the payment it came from.
19. **Collections (P4-S4):**
    - **Collected this month:** confirmed payments whose date paid falls in this calendar month (organisation time), less any amount reversed (money that never came). Refunds don't lower it: they are money paid back later, not money that wasn't collected. Rejected payments never count.
    - **Covered (Q39):** a sale is covered when the payments matched to it and still waiting to be verified add up to at least what is overdue on it. Covered sales leave the overdue amount, the buyer count and the list, and are shown apart ("Not counted: … covered by payments waiting to be verified"). A smaller pending payment doesn't cover; the list shows it beside the sale.
    - **Waiting to be verified:** every payment not yet confirmed or rejected, however old, as on Performance (corrected 1 January 2027; it was this month's only).
    - **Due soon:** what is still owed on instalments due from today up to 7 (and 30) calendar days ahead, on active sales. Overdue instalments are not in it.
    - **The list** is per sale (a buyer with two overdue sales appears twice, each opening its sale), most overdue first. The rep is the buyer's assigned rep.
    - **Who sees what:** everyone signed in sees collections for the buyers they see (a rep: their assigned buyers). The downloads need export_data, like the buyers file.

## Decisions made during Phase 3

- **The late stages follow Q32 strictly (your decision, 5 December 2026).** A person can move a buyer only between Enquiry and Negotiation, or to Lost (with a reason). Purchased, Paying instalments and Fully paid are money facts: they are set only by a sale and its payments (Phase 4), are never offered in the Move to list, and the API refuses them (400) and refuses any move away from them (409). Building manual moves into them now would be throwaway work, and buyers marked Purchased with no sale would break the dashboard numbers and the payment-reminder rules.
- **Recorded for Phase 4's acceptance:** a rep can move a buyer to Purchased on a phone by creating a sale, and Paying instalments and Fully paid then follow the ledger automatically. The Phase 4 walkthrough must test the full pipeline from Enquiry to Fully paid. (Phase 3's "done when" is tested on Enquiry through Negotiation, plus Lost.)
- **Duplicates (Q34):** the same phone number is refused with a 409 naming the existing buyer (with a link only if the caller may open them); the same name (ignoring case and spacing) is a 409 warning that "Add anyway" overrides. Nothing is ever merged.
- **Removing a buyer (Q35)** is an Owner/Admin soft delete; their contacts are released, so the number can be used for a new buyer.
- **The timeline is fully append-only.** Hiding a note will be a new `note_hidden` event, not a change to the note (P3-S2).
- **Calls logged by hand:** only an answered call counts as contact ("last contact" moves forward, never back); the buyer's number is stored as the other side of the call. A call can't be logged in the future (5 minutes of clock drift allowed) or more than a year ago.
- **Campaign reference codes stay reserved after a campaign is removed**: a flyer already printed with a code must never lead to another campaign. The code can't be edited for the same reason.
- **The WhatsApp message is at most 121 characters**, so with " [ref " + the longest code (12) + "]" it always fits WhatsApp's 140.
- **The short link ignores unknown query keys** (ad platforms add `fbclid`, `ttclid` …) and reads only `utm_*` strings, each cut to 100 characters; it is the one route excluded from the unknown-key test. A click that can't be written is logged and the buyer is still sent on.
- **QR codes are made on request** as SVG (07: stored files arrive with file storage in Phase 4).
- **Only an Owner/Admin sees campaign pages and links**; sales reps read the campaign list to pick one for a new buyer.
- **Ref-code detection doesn't store the message.** Pasted text is only read for codes; conversation messages are kept from Phase 6. A buyer's campaign is their first; later campaigns are further touches in their attribution and on the timeline.
- **Only a note's author hides it** (07 §4); hiding twice is a 409.
- **Inspections move the stage on their own, forward only (P3-S5).** Booking moves a buyer up to Inspection scheduled and completing one up to Inspection completed; a buyer already further on stays where they are, a Lost buyer comes back (the lost reason is cleared), and a buyer in a sale stage is never moved. A no-show or cancellation leaves the stage alone. Each move is a `stage_changed` event with `via` naming the inspection.
- **An inspection's follow-up becomes the buyer's next action** (audited with `via: "inspection"`), so the rep sees it on the buyer and in the list.
- **A sales rep handles only their own inspections**; an Owner/Admin chooses who handles one (by default the buyer's assigned rep, otherwise themselves). An inspection can be changed only while it is booked; completed, no-show and cancelled are final.
- **CSV escaping (P3-S6):** every cell starting with `=`, `+`, `-`, `@`, a tab or a return gets a leading apostrophe, phone numbers included (`'+234…`), so the rule has no exceptions to get wrong; a spreadsheet then shows the number as text instead of turning it into 2.34803E+12.
- **The export follows what is on screen** (stage and search) and is capped at 20,000 rows; above that the API asks for a stage or team member. Sales and payments join the export in Phase 4.
- **A screen shows only the answer to its latest request** (P3-S7): on a slow connection an earlier request (the unfiltered list, the previous filter, the previous estate's units) can answer last; its answer is dropped. The platform Organisations list already worked this way.
- **The seed's dates count from the day it runs** (an inspection "tomorrow", next actions overdue by a day or two), so an old database drifts; reseeding a fresh database resets them.
- **Buyer names are never stored in audit details** (personal data); the Activity log resolves them by id.
- **Name search scans the organisation's buyers (word-start regex, not index-bound); acceptable for the pilot; revisit with a search index if an organisation passes about 20,000 buyers.** (P3-FIX A2: over 5,000 buyers it takes about 10 ms in the in-memory database.) A full phone number uses the exact `phoneE164` match on the unique phone index.
- **The campaign's rep for buyers added by hand (Q33, P3-FIX A1):** used only when an Owner/Admin leaves the assignee empty and the rep is still active; round-robin and the owner fallback come with automatic lead capture.
- **An ended campaign is ended for good (P3-FIX A4):** its links answer 410 and it can't be paused or started again; pause it instead if it may come back.
- **Walkthrough data is marked "QA …" / qa+ (P3-FIX A3)**, so the reset can clear it without touching seeded records.
- **Dashboard periods (P3-UI B5):** "this month" counts buyers by first enquiry (`enquiredAt`), not by when the record was made. "This week" runs Monday to Sunday, and "today" is the calendar day, both in the organisation's time zone. Inspections this week leave out cancelled ones. Overdue next actions leave out Lost buyers.
- **Secondary text is `#5b6b80`, not `#64748b` (P3-UI B1):** `#64748b` is 4.34:1 on the hover fill, below 4.5.
- **Badges raise only the first letter (P3-UI):** CSS had capitalised every word ("Inspection Completed"), unlike the rest of the app.

## Decisions made during Phase 2

- **Unique names ignore letter case in the database** (your P2-S1 review): estate names, unit labels per estate, payment plan names per estate, each with a collation index and a test that two simultaneous requests give one 201 and one 409.
- **APIs are flat, by estate:** `/units`, `/payment-plans` and `/property-info` take `estateId` in the query (lists) or body (create). The estate must be in the caller's organisation (404 otherwise). Changes to an archived estate's units, plans and information are refused (409); a draft can still be discarded.
- **Unit status by hand is available ⇄ reserved only.** Sold and allocated are set by sales (Phase 4); such units can't be edited, changed or removed.
- **Money:** prices are strict JSON integers of minor units; the currency is stamped from the organisation. The organisation's currency can't change once any unit has a price.
- **Payment plans:** a fixed or percentage deposit (basis points), then 0–240 monthly instalments of a fixed amount or an equal split. Only the amount for the chosen type is accepted. No instalments means a 100% percentage deposit. Plans can stop being offered without being removed; the estate summary counts offered plans.
- **Property information:** one open draft per estate (partial unique index); a new draft copies the latest approved version; any Owner/Admin may approve (Q42); an empty draft can't be approved; plans named in a draft are checked again at approval. Approved versions are locked by hooks on `save`, query updates and deletes. Sales reps see approved versions only. The content hash is over a canonical form.
- **The AI read:** `propertyInfoService.getApprovedForAi(estateId)` is the only way AI functions get property information (Phase 5 builds on it).
- **Estate page tabs:** Units (first), Payment plans, Property information, About, each its own address.
- **Demo seed** adds three estates to Demo Estates Ltd, per estate idempotent; seeded data writes no activity entries (question in the walkthrough report).

## Approved deviations from PROJECT_SPEC.md

| Date | Deviation | Reason |
| --- | --- | --- |
| 3 Dec 2026 | **Two separate git repositories** (`estapath-backend`, `estapath-frontend`, npm in each) instead of the pnpm monorepo of §9; shared enums mirrored in the frontend; adapters in backend modules instead of `packages/shared` | Q1: follows your existing onaaga and conversion-tool projects |
| 3 Dec 2026 | **Joi for request validation** (bodies, queries, params, webhooks); **Zod only for LLM outputs** (§9 says Zod for every external input) | Q2: Joi is your backend convention |
| 3 Dec 2026 | **Hosted MongoDB Atlas (`estapath-test`) and Redis Cloud** from `.env`, instead of database containers in `docker-compose.yml` (§9 "Local dev") | Your instruction: no local MongoDB or Redis containers; as in onaaga. Transactions still run (Atlas is a replica set); tests use an in-memory replica set |
| 4 Dec 2026 | **Extra Phase 1 features**: Activity log and Platform log screens, support-access screens (owner grant page, platform support view), unverified-account takeover after 24 hours and daily clean-up after 7 days | Your answers to the walkthrough questions (P1-QA2) |

## Acceptance (spec §13)

| Check | Result |
| --- | --- |
| Tenant isolation tests pass | ✅ 49 plugin tests cover every Mongoose read and write path across two organisations: populate, insertMany, bulkWrite, findOneAndReplace, aggregate `$lookup`/`$unionWith`/`$graphLookup`/`$facet`, read-only support access, and every unscoped reason. Two more API tests check that one organisation can't read or change another's users or invitations. |
| Login works for each role | ✅ API tests sign in as every seeded Owner/Admin, sales rep and platform admin. The Playwright tests sign in through the browser. |
| Phase 2: unapproved info is never returned to AI functions (tested) | ✅ `tests/propertyInfo/approvedForAi.test.ts`: `getApprovedForAi` returns nothing for a draft-only estate, the approved version and not a newer draft, the latest of several approved versions, never a discarded draft, nothing for an archived (and again after restore) or deleted estate, nothing for another organisation, nothing for a bad id, and refuses to run outside an organisation. The same file shows an approved version can't be changed or deleted even by code. The walkthrough checks it through the screens (reps see approved only) and the API (409 on changing an approved version). |
| Phase 4: a hand-calculated dataset covering every allocation, refund and reversal case (including the worked examples) matches exactly, including balances as of past dates | ✅ (P4-S1, engine level) `tests/ledger/handCalculatedDataset.test.ts` with its fixture (every figure worked out by hand in the comments; all 11 entry types), and the nine worked examples in `tests/ledger/workedExamples.test.ts` (example 8's two tables cell by cell). Through the screens (P4-S5): every money case, its figures checked against hand calculations, including the "as of" view on three past dates in both views, phone and desktop ([docs/qa/phase-4-walkthrough.md](docs/qa/phase-4-walkthrough.md), scenarios 34–36 and 41). |
| Phase 4: no financial record is ever hard-deleted (tested) | ✅ `tests/ledger/models.test.ts`: every delete path (`deleteOne`, `deleteMany`, `findOneAndDelete`, `bulkWrite`, `document.deleteOne()`) is refused on all nine Phase 4 collections; no source file calls one. |
| Phase 6: a rep can clear their daily list from a phone in minutes | ✅ Walkthrough 89.2: ten mixed rows on a phone on slow 3G in 62.5 s with 21 taps (production; 5 s of reading set for each message). 82 to 88 clear a row of every kind. No real person or real phone has been timed yet. |
| Phase 7: the metrics match a hand-calculated test dataset exactly | ✅ `tests/metrics/`: every figure of doc 16 §13, for the company and each rep, over June, July and 1–20 August, worked out by hand before the code. Collections' figures are also compared with the ledger and the sales' own accounts. |
| `docker compose up` runs everything | ✅ Run on 3 and 4 December 2026. The api, worker and web containers start healthy. MongoDB and Redis are hosted, not containers: an Atlas test cluster (`estapath-test`) and Redis Cloud, from `.env`, as in onaaga. Health reports database and Redis up, index sync ran on Atlas, and the demo seed ran. The full user walkthrough passed on this stack (P1-QA). |

**Test totals:**
- Backend: `typecheck` is clean. `npm test`: 182 tests, all passing at the end of Phase 1. This covers plugins, utilities, the static source rules and API tests for every slice.
- Frontend: `typecheck` (from a fresh `.next/`), `lint` and `build` are clean. `npm test`: 22 unit tests passing. `npm run test:e2e`: 29/29 passing. It covers sign-up and verify, redirect to sign-in and back, wrong password, sign out, password reset, login per role, invite and accept, and the platform console. It also covers the P1-QA regressions: owner-only pages, permission boxes, clean sign-out, empty forms after sign-out, Back after signing in, signing out elsewhere, a slow session check, and organisation search and late answers, plus the security, activity-log and support-access checks added in P1-SEC and P1-QA2. The walkthrough runs separately: `npm run walkthrough`.

## Decisions made during Phase 1

- **Tenant scoping uses a request context.** It is set per request and per job (AsyncLocalStorage, correction 1). A query must be awaited inside the context: `runInOrganization(id, () => Model.find())` returns a query that would run outside it, so tests and services always `await` inside.
- **Organisation-level audit events always need an organisation.** `scope` must match `organizationId`, and both cases are tested (correction 4).
- **The team lock.** Every team change first increments `Organization.teamVersion` inside its transaction, so two Owner/Admins demoting each other at the same moment can't leave none. The API test runs both requests at once.
- **Refresh grace window.** The old refresh token presented within 30 s after rotation is a second tab: the API returns 409 and the web app retries. After 30 s it is treated as theft and the session is revoked.
- **Session hint cookie.** A non-httpOnly cookie, `estapath_session` (`estapath_platform_session` for platform staff), lets the web app's proxy send signed-out visitors to sign in before a page loads. The API checks the real session on every request.
- **Unverified login.** The right password on an unverified email sends a new code (respecting the 30 s cooldown) and asks for it; it does not sign in.
- **Password reset.** The request always answers 200, the same whether or not the account exists. A successful reset marks the email verified and signs out every device.
- **Accepting an invitation** marks the email verified. The link proved the address.
- **A platform-admin-created organisation** gets an owner invitation carrying `invitedByPlatformAdminId` (added to 07).
- **Test-support outbox.** `GET /api/v1/test-support/outbox` is mounted only with `ENABLE_TEST_OUTBOX=true`. Startup refuses it in production.
- **Demo seed.** It runs only when `SEED_PASSWORD` is set, never in production, and it is idempotent. `docker compose up` syncs indexes and seeds on start.
- **Hosted MongoDB and Redis under Docker.** Compose runs no database containers. `MONGODB_URI` (Atlas) and `REDIS_URL` (Redis Cloud) come from `.env`. Tests still use the in-memory replica set and never touch Atlas.
- **Index sync uses `MIGRATION_MONGODB_URI`** when it is set. That is the migration user (correction 8, RUNBOOK.md §8).
- **Web app → API.** The browser calls the API directly (`NEXT_PUBLIC_API_URL`, with credentials), as designed in Q3. `localhost:3000` and `:4000` are the same site; in production `COOKIE_DOMAIN` covers `app.` and `api.`.
- **Signed-in pages opt out of instant-navigation validation** (`export const instant = false`). They render after the browser loads the session, so the server can only ever pre-render their loading state.
- **Tests never read `.env`.** Settings come from `vitest.config.mts` only, so a developer's local `.env` can't change test results.
- **Source rules enforced by a test.**
  - No `Model.collection.*` driver calls and no raw DB handles in `src/`.
  - `process.env` is read only in `src/config/index.ts`.
  - The frontend reads it only in `src/lib/config.ts` (playwright.config.ts excepted).

## 5d: approval and decisions (owner, 24 December 2026)

**Approved:** "APPROVED: BUILD 5D", 24 December 2026. Stage 1 accepted; designs 13 and 14 approved with the decisions and corrections below, written into the documents first (doc 13 §13 lists each correction, where it lives and its proof).

**Decisions:**
- **"Usable" time.** The remaining 201–420 ms after the "₦" fix is accepted as the cost of design C showing the content about 5 s sooner. The MISS stays recorded (doc 10 §8.13) with the decision; no other speed work in 5d. `pageSpeed.spec` now fails when first-visit "usable" on the phone goes over 7,300 ms (dashboard, collections, buyers list, payments, a sale) or 7,600 ms (a buyer): limits against getting worse, not the goal. Phase 8 notes: cut the first visit's JavaScript (about 215–233 KB compressed) and measure it on staging; check "₦" on a real Android phone and a real iPhone.
- **Doc 13 §11:** 1 yes, the stop-contact flag's main action marks the buyer as opted out, visible and reversible (correction 2.3); 2 yes, the most recent 60,000 characters, with the word check over every saved message; 3 no edit of a completed inspection's outcome in 5d (later items, below); 4 yes, `.zip`; 5 yes, only the buyer's and the team's messages, with correction 2.2; 6 Sonnet 5.5 for `chat_read` until the live check shows a cheaper model scores as well.
- **Corrections to doc 13:** 2.1 remove an import (and import it again); 2.2 group chats' stored file; 2.3 opt-out visible and reversible, and PROJECT_SPEC §4: every later sender checks `optedOut` first; 2.4 "already imported" only after a saved, not-removed import; 2.5 the 20-suggestion limit never drops a warning, more stop phrases in one file by market; 2.6 six existing AI tasks, checker tests generated from the enum, `stage*` keys renamed, figures stated per task; 2.7 inspection notes masked before the model, the rep's words kept whole in their own field; 2.8 Android media lines and zips with more than one `.txt`; 2.9 the dates read on the summary card.
- **Other documents:** doc 14 principles 1 and 3 and its table corrected; doc 10 §8.13's "₦" weight sentence corrected (the sign is drawn at the regular weight beside bold digits).
- **Design C's first condition** (one full e2e run on the final code) was closed by Stage 1's run: 183 passed, 0 failed, 0 skipped, 0 flaky.

**Later items (not in 5d):**
- Editing the outcome of an inspection already completed (doc 13 §8, §11 answer 3), so the AI helper works there too.

## Phase 7, Stage 1 (27 December 2026, approved 27 December 2026)

The design is [16-metrics-design.md](docs/architecture/16-metrics-design.md). No Phase 7 code was written in this stage.

**Small items,** each with a test that failed first:
- AI drafts are refused by topic as well as by phrase (`97f0d05`). A hint with no topic word can still pass (doc 15 §6.5); the rep reads every message before sending.
- Overdue follow-ups mean one thing on the dashboard, Today and the buyers list: due before today (`ff69f38`; frontend `dfefada`, `b43324a`).
- Inspection messages say "on Monday 28 December (tomorrow)" (`0265233`).
- In emails only the link may break in the middle (`5a9565c`).

**Security review** (`/security-review` on ten areas, in clones that were then deleted). Found and fixed, each with a test that failed first:

| Finding | Severity | Fixed in |
| --- | --- | --- |
| A rep who records payments could match another rep's unmatched payment to their own buyer | Medium; high if they also verify | `1b72278` |
| A sale's payment list still showed a rep a payment moved to another rep's buyer | Medium | `1b72278` |
| A duplicate warning gave a rep the reference and link of a payment they may not open | Low | `1b72278`; frontend `f56388e` |
| An invitation's token was written in the request log | Low | `007bb46` |
| "Suggest buyer questions" sent typed notes to the AI with names and numbers in them | Low | `007bb46` |
| The sign-in redirect accepted an address that could leave the site | Low, not shown to work | frontend `f56388e` |

It reads code only. It does not look for denial of service, missing rate limits, known holes in dependencies, secrets on disk, or server, Docker and Atlas settings. It does not replace the independent review planned in Phase 8.

**Found while designing:** the dashboard's "enquired this month" counts imported buyers, against Q36. Slice 7.1 fixes it, with a failing test first.

**Tests on the final code** (backend `c2946ac`, frontend `f56388e`): backend 2,206; frontend 193 unit and 236 browser tests; lint and both typechecks clean.

## Part 8.2, Stage 2: the build (started 1 January 2027)

The owner wrote `APPROVED: BUILD PHASE 8.2` on 1 January 2027, with answers to the three questions and eleven corrections, all in [19-first-hour-design.md](docs/architecture/19-first-hour-design.md) (G7 and G8 say where). Slices, in the order of G5:

| | Slice | State |
| --- | --- | --- |
| 0 | The answers and corrections, in every document they touch | Done |
| 1 | The tagline, the link preview, both READMEs; sign-in measured before: content 0.53–0.58 s, usable 5,497 ms (median of three phone runs); sign-up 2.35 s and 5,884 ms. Limits: 5,800 and 6,200 ms | Done |
| 2 | Many plots in one save, one new price for many, the short estate form, two ready plans. **Found on the way:** an estate with more than 100 plots cost one more database round trip on two routes, because MongoDB sends 101 records first ("GET /units: 4 > 3", "POST /inspections/:id/outcome-draft: 14 > 13"); fixed by asking for all at once, no budget raised. Backend 2,881 tests, frontend 474 unit tests, 0 failed. Frontend `51e7b6a` (slice 1), `07a3e76` (slice 2); backend `0d1e115` | Done |
| 3 | Frontend `590e8de`, backend `87a4727`. Setting up: `GET /setup` and `PATCH /setup` (12 and 2 round trips), the four steps at `/setup`, words kept on the phone, and a way out of each dead end. Three things in the design were wrong or unclear; 19 §A3, §A5, §A7 and §B say what changed and why | Done |
| 4 | The checklist on Home: the next step with its button, skip, show all, hide (each person's own, `PATCH /auth/me/first-steps`, 2 round trips), one line once a payment exists. Frontend `4494910`. **Found on the way:** a progress bar drawn with an inline width shows full in the server's HTML, because the security policy drops it; drawn with classes instead | Done |
| 5 | Sign in with Google, the risky part: a real server must say its own two addresses; the start, the return, every check on Google's answer, and the page where a refusal ends, with the **test Google service**, which is never Google. **Wrong in the design:** Google forbids drawing its G ourselves and asks for its own font (19 §D1). Backend 2,973 tests, frontend 498 unit and 34 browser tests for the screens touched. Backend `6e77362`, frontend `782c2d2`. **Waits for the owner:** the `googlesignins` line of the Atlas role, then the 4 new indexes | Done |
| 6a | Finishing with Google: a new company from two fields, the password once, an invitation, a stranger's unfinished sign-up; joining and taking off in Settings; a first password by emailed code; an email for each. Backend 3,003 tests, 0 failed. What differs from the design is in 19 §D1, §G1 and §G2. 19 browser tests, with the **test Google service**. Backend `58ada68`, frontend `f18f565` | Done |
| 6b | Nobody learns who has an account, and a code alone opens nothing (corrections 1 and 2). One test sends what a stranger might send, 11 sequences, to 7 kinds of email and compares everything a browser sees: on the old code 10 of its 12 tests failed. The one on whose password works: 19 of 28 failed. **A hole in the design, closed:** the password kept from a stranger's sign-up would have given them endless guesses at the real one (19 §D9). Backend 3,044 tests, 0 failed. No budget raised | Done |
| 7 | The tour for an invited sales rep: four cards over Today, three for a rep who may not record payments; once per person on any device; again from More, "Show me around". Fetched after Today is shown. Backend 3,047 tests, 0 failed; 5 browser tests. Frontend `5d1a61d` | Done |
| 8 | The first hour in the staff console: times only, from the activity log, 6 round trips as designed; a company our staff made starts when its owner accepts. 2 browser tests. Frontend `cdb620b`. **Found on the way, in slice 6b:** five sign-ups with one email at the same moment; each try saves one of them, and there were three tries, so one sometimes got a 503, an answer nobody else gets. The test ran one round and often passed; it now runs ten: 4 of 10 failed on the old code, and all passed three times on the new (backend `3f2f105`). Backend 3,063 tests, 0 failed | Done |
| 9 | **Security review of everything in 8.2, by a fresh reviewer** (backend `e6cf127` to `7448768`, frontend `843a266` to `cdb620b`): three medium faults and three small ones, all fixed (19 §D9, "After the security review"). Nine tests, all nine failed on the old code. Three budgets raised for it, each with its reason beside it. Backend 3,072 tests, 0 failed. Backend `a9b4fd2`, frontend `87b9ad8`. **Found by the design shots:** long time zone names were cut on sign-up, one title on the Google page was wrong when a name is asked too (`5246ae9`), and the staff's list of companies broke words and let a badge touch a button on a tablet (`b58b6b0`). **Found by the speed check:** Google's G was asked for before the scripts, 260 ms on sign-in and sign-up on slow 3G; fixed, and the check made exact with lower limits (19 §G3) | Done, but for the Atlas check |

**Verified on 2 January 2027**, all in [docs/qa/phase-8b-walkthrough.md](docs/qa/phase-8b-walkthrough.md):
- Three full local passes from the reset: 895, 898 and 898 steps, 0 failed. Seeded money the same before and after each.
- Sign-up to the first payment: 3 min 52 s on a phone, 3 min 34 s on a desktop, by a script at a person's typing speed.
- Backend 3,072 tests, frontend 511 unit and 382 browser tests, 0 failed. Design shots 0 findings. Every screen within its speed limit ([10 §8.20](docs/architecture/10-first-load-speed.md)).
- **Open:** the Atlas check, which waits for the owner (the role line, then the indexes); and the large-company speed check, which failed three times on a tired Mac, on the old code too.
- **Not proved:** the real Google, a real person at a desk, Google from a phone's home screen, what WhatsApp shows, sign-up's time on a far database.

## Part 8.2, Stage 1: the design of a new company's first hour (1 January 2027, approved the same day)

**The design:** [19-first-hour-design.md](docs/architecture/19-first-hour-design.md), with [drawings](docs/design/8.2/README.md), [a checklist to send a new developer](docs/launch/new-developer-checklist.md) and [a sheet for timing one real person](docs/launch/timing-one-real-person.md).

- **Today's first hour, measured** (phone, slow 3G, typing at 400 ms a letter): 15 screens, 33 fields, 4 min 34 s with 5 plots. A plot takes 12.5 s, so 300 would take over an hour. Nine dead ends and wrong turns are listed in 19 §A1.
- **Found, not fixed (planned for 8.2, slice 6):** somebody who signs up with another person's email keeps their password working after that person types the emailed code. Shown in the test API.

**A browser test that could fail when the app is right** (tests only, no app code):
- **The cause.** A page that arrives in pieces holds the server's copy of a part, hidden, for up to 0.3 s. If the page updates in that moment, React draws the part itself, and the words are there twice, one of them hidden. A person sees one; a plain `getByText` finds two and fails. Measured: 1 of 27 loads at full speed, 4 of 20 at a quarter of it.
- **Failed first, every time:** "discard before saving" with the page held in that moment failed 3 of 3: "strict mode violation: getByText('No imported messages yet.') resolved to 2 elements".
- **The fix:** it looks only at the visible one. A second test proves that the check still fails when the sentence is missing, and when two are shown.
- **The same pattern elsewhere.** All 323 browser tests were run with every streamed part held like that. Found and fixed: the sign-up form (`auth` twice, `slowWrites`, `security`, `activity`) and the sale of a removed buyer (`removedBuyers`, two checks). `e2e/streamedPage.ts` holds a page in that moment, and has `arrived()` for a page a test types into at once.

**Tests** (frontend `e11004a`): 407 unit and 323 browser tests, 0 failed; lint and typecheck clean. Backend code didn't change, so its tests were not run.

## Part 8.1, Stage 2: the app itself (29 December 2026 to 1 January 2027, approved 1 January 2027)

**Part 8.1 was approved by the owner on 1 January 2027.** The app's code is backend `be1324b`, frontend `63e1bc0`; the last commits are backend `e6cf127`, frontend `843a266`. Recorded as **not proved**, without holding the approval:
- files kept in a real Cloudflare R2 account;
- a lawyer's answer about the locked record, so a buyer who paid still can't be removed in production;
- the cause of the connection that dropped once at step 81.3;
- "A buyer" is at 6,039 ms on slow 3G, against a goal of 6,000.

The owner wrote "APPROVED: BUILD PHASE 8.1" on 29 December 2026, with five answers and 14 corrections. All are in [18-ready-for-real-companies-design.md](docs/architecture/18-ready-for-real-companies-design.md), each marked "correction N"; what the build changed, and why, is in its section O.

| Slice | Built | Backend | Frontend |
| --- | --- | --- | --- |
| – | The corrections, in every document they touch | `4894ebf`, `ce667b5` | |
| 1 | Statement and receipt files drawn in a worker thread, fonts kept open | `7c81df4` | |
| 2 | Files in the cloud: one adapter, private, refused if public; production refuses a folder | `2f7db4f` | |
| 3 | An import's files and names, and unused receipt photos, are erased in time | `88807be` | `62e7892` |
| 4 | Removing a buyer's details: the refusals, the first transaction, every read | `8a02d56` | |
| 5 | The worker's steps, the list outside the database, the two tests that find a forgotten place | `309c3c4` | |
| 6 | The screens of a removal, "Removed buyers", the locked record | `47884d5` | `f88ad82` |
| 7 | Amounts in the activity log; search by a sender's name uses an index | `5444453` | `f88ad82` |
| 8 | The proxy with brotli; axios replaced; classes only joined; words, enums and parts sent when used | `a31a821` | `fe91bf7`, `e662b26` |
| 9 | The menu's screens fetched ahead; a tap stops the rest | | `e662b26` |
| 10 | Chat review and Imported messages come with their page | | `e662b26` |
| 11 | Verification; large files no longer hold up the API; the server stops by itself; the menu's screens fetched two at a time; lower speed limits | `55b7757`, `eec6a4d` | `951c92d`, `de4ba08`, `1985d89`, `dd0e2f0`, `cecc413`, `db34bdb`, `63e1bc0`, `df901f7` |

**Results** ([phase-8-walkthrough.md](docs/qa/phase-8-walkthrough.md), with every failed run and its cause):
- Backend 2,851 tests; frontend 407 unit and 322 browser tests; lint and typechecks clean.
- Three local passes of phases 1 to 8 on 30 December: 842, 845 and 845 steps, 0 failed. Seeded money `a6c4e9a6156a368c` before and after.
- Usable on slow 3G ([10 §8.19](docs/architecture/10-first-load-speed.md)): 5.5 to 6.0 s, from 6.7 to 7.3. The 6,000 goal is reached on 19 of 20 screens, not 20: "A buyer" took 5,979, then 6,039 (accepted by the owner on 1 January 2027; its limit stays 6,400). 4G stays over its goal of 1,250 (1,264 to 1,375).

**Not done or not proved:**
- A real R2 or S3 account was never used; the local cloud store was.
- How long a buyer's locked record must be kept waits for a lawyer. Until then production refuses to remove a buyer who has paid.
- The cause of one dropped connection in step 81.3 was reproduced, not proved for that request.

**Faults found while building, each with the test that failed first:**

| Fault | The failure | Fixed in |
| --- | --- | --- |
| A payment and a removal of the same buyer at the same moment were both saved | "201 201: expected length 1 but got 2" | slice 4 |
| A removed buyer's details stayed in kept answers to repeated requests, in file names and in chat suggestions | The test that searches every place for them (18 §E6) | slice 5 |
| Search read every payment's sender without an index | `KNOWN_SCANS`: "GET /search: paymentparties.find", twice | slice 7 |
| The activity log left out amounts | "expected 'Confirmed a payment' to be 'Confirmed a payment of ₦500,000.50'" | slice 7 |
| axios's replacement joined an address's parameters with a second `?` | The tests of `src/lib/axios.ts`'s promises | slice 8 |
| 238 places joined two classes that fight each other | The test that compares joining with merging | slice 8 |
| The proxy named itself in every answer (`Via`) | The proxy check | slice 11 |
| The walkthrough's reset missed removed buyers | "Expected buyers 1, buyerRemovals 1; Received buyers 0" | slice 8 |
| Large files held up ordinary requests: 451 ms for 95 of 100 | The files-at-once check, limit 300 | `55b7757` |
| The API never heard the stop signal, then a busy visitor held it open (older than Phase 8) | "expected 'still open' to be 'stopped'" | `55b7757` |
| `storage:copy` called files that were only in the store missing | "alreadyThere: +0" where 1 was expected | `eec6a4d` |
| Fetching ahead sent 1, 2, then 4 screens at once and held up a first tap | "Expected: 1, Received: 4" | `dd0e2f0` |
| The locked record's list held a sentence that a screen reader can't place | axe: `definition-list` | `63e1bc0` |

### One fix after the review: five indexes that the index command never built (1 January 2027)

The owner's reviewer found it on backend `fd76241`. `npm run db:sync-indexes` left out five indexes of the timeline and said "in sync". **It began on 24 December 2026 (`c425f49`); the fifth index came on 26 December (`c0213fc`). Every production pass, test run and browser test up to 30 December ran without them.** Development passes had them, because there Mongoose also builds indexes as the server starts (checked with the images of 30 December: production none of the five, development all five). The cause and the list are in [18 §H](docs/architecture/18-ready-for-real-companies-design.md). Fixed in `8f3c3b4`.

| Failing first | What it said |
| --- | --- |
| Every index that a schema declares exists (compared with the schemas) | Five missing: `imported_message_seq`, `_key`, `_buyer_key`, `_page`, `conversation_message_send_key` |
| An index that is already there is kept | The same five were dropped |
| A chat save stopped after its messages were saved, and run again | "expected 36 to be 18" |
| An index that is missing at the end is an error | It ended well, with nothing built |
| Doubled records: the index and how many, never what they hold | MongoDB's own error, which holds the values |

- **Count for Atlas:** a database synced by the code of 29 December (`248ae13`), then by today's: 12 built, 0 dropped; run again, 0 and 0. 156 indexes in all.
- **Doubled records in the local database: 0**, counted before it was reset.
- **Backend tests with the five in place:** 2,861 of 2,861 (128 files), typecheck clean. None failed because of them.
- **Browser tests with the five in place:** 322 of 322 in one run.
- **One production desktop pass, phases 1 to 8, from the reset:** 845 steps, 0 failed (1 January, 15:22–15:54). Seeded money `a6c4e9a6156a368c` before and after. The first try failed 2 steps, below.

**A second fault, found by that pass because it ran on the first of a month.** Collections and the dashboard counted money "waiting to be verified" only when the buyer had paid this month. Performance counts all of it, and the approved tests say the two are the same. So from the 1st, older waiting payments vanished from Collections, which could even say "Nothing waiting to be verified". It began on 5 December 2026 (`e07a48a`, P4-S4).
- **The pass:** step 90.13, Performance ₦13,303,775.50, Collections ₦6,183,275.50. The difference, ₦7,120,500, is the 70 December payments still waiting.
- **The tests that failed first:** "pendingMinor: expected 300000000, received 0" (API and dashboard), and "expected +0 to be 50000000" (Collections beside Performance on the first of the next month).
- **The fix:** `src/collections/service.ts` counts every waiting payment. "Collected this month" is unchanged. No ledger rule, balance or query count changes. Fixed in `be1324b`; backend tests then 2,863 of 2,863.
- **Step 91.2 failed too, by its own fault:** in January "This year" and "This month" are the same days, and the menu shows "This month". The step now expects that in January.

**The last checks, 1 January 2027** ([the report](docs/qa/phase-8-walkthrough.md)). The owner accepted `be1324b`, changed the role on the test project and built the 12 indexes there (12 built, 0 dropped).
- **Atlas check:** 60 of 60 steps (scenarios 74, 90 and 106 to 110), rule B not needed, no permission warning, no server error. Collections and Performance agree to the kobo. Seeded money `4f4ee5b03eb35ee1` before and after.
- **Phases 4, 7 and 8 again on a phone** (local, production, slow 3G), a partial run: 213 of 213 steps, 17:43–18:10. Seeded money `a6c4e9a6156a368c` before and after.
- **Two pictures** of Home and Collections with December's money still waiting: no figure clipped.

## Phase 8, Stage 1 (29 December 2026, approved 29 December 2026)

Phase 8 is in three parts (spec §13): 8.1 the app itself, 8.2 a new company's first hour, 8.3 running it for real. **No Phase 8 app code is written until the owner writes "APPROVED: BUILD PHASE 8.1".**

**The design:** [18-ready-for-real-companies-design.md](docs/architecture/18-ready-for-real-companies-design.md). 8.1 in full, 8.2 and 8.3 in outline, what the owner must arrange (M), five questions (N).

| Done | Backend | Frontend |
| --- | --- | --- |
| Phase 7b approved; usable limit of its four screens 7,500 ms | `0ae5422` | `2755270` |
| Spec: every phase is built before any developer is invited; row 8 split | `dff5104` | |
| Search finds a receipt by its number | `63f9161` | `3b4cf0a` |
| At the gate the list comes first (on a phone "Came" ended at 1,440 px, under the menu bar) | | `6bdc3e7` |
| Phase reports print only the current passes, each with its own time | `5896126` | `d02edb1` |
| The write-deadline test runs on a clock it moves itself | `25c3d83` | |
| Browser tests drop unfinished reads and name their fields exactly | | `6bdc3e7`, `666dc0b` |
| "No next step" names the visit a buyer came to | `96ed8d6` | |
| Speed tools: where a visit's time goes; ten statement files at once | | `ded433f`, `398926b`, `6676466` |

**Tests, from the runner's output:** backend 2,737 of 2,737 in 116 files; frontend unit 376; browser 309 of 309; typecheck and lint clean. New query budgets, first measured, none raised: `GET /search` 12, `GET /search` with a receipt's number 7. Design shots: 48 screens on each of three sizes, nothing found; only the gate page's pictures were replaced.

**Found while designing, not fixed yet (planned for 8.1):** an import's original files and the names in its trial run are never cleared (D11 says 90 days); an unused receipt photo has no end date; search by a sender's name reads every sender; 07 §11 and §12 disagree about a timeline's words; `js-size` counts 38.7 KB that phones never download.

**Not proved:** the real Cloudflare R2 (needs an account, 8.3); the law's 5-year rule as it applies here (a lawyer); hosting distance from a Nigerian phone network (measured from one computer in Lagos only).

## Phase 7b, Stage 2: built and verified (29 December 2026, approved 29 December 2026)

The owner approved the design on 28 December 2026, with answers to both questions and fifteen corrections (doc 17, marked "correction 1" to "correction 15").

**What was built** (design and decisions: [17-receipts-and-inspection-days-design.md](docs/architecture/17-receipts-and-inspection-days-design.md)):

| Slice | What | Backend | Frontend |
| --- | --- | --- | --- |
| Small fixes | Only our own messages count as our contact; one button after a failed no-show message; a broken query budget names its queries; two Phase 8 notes | `9be75ba`, `fa8195e`, `ac9402f` | `f4e4682` |
| Corrections | The fifteen corrections, into the design | `70c9e57` | |
| 7b.0 | The hand-worked receipts, statements and group day, before any code | `5d6c894` | |
| 7b.1 | A receipt: record, number, whether it is still true, file | `534a21e` | `cd35815` |
| 7b.2, 7b.3 | Sharing, Send as text, "Did you send it?"; telling a buyer whose receipt is no longer true | `2fef5f5` | `f08aab2` |
| 7b.4 | The company's logo, address and registration number | `7a0f76e` | `3274f39` |
| 7b.5 | A buyer's statement as at any day, as a page and a file | `87d008c` | `9ed41c9` |
| 7b.6 | Group days: plan, change, cancel, add buyers, seats | `e941772` | `d020734` |
| 7b.7 | The gate: marks, undo, no signal, arrivals, closing, who can mark everyone | `1d1f285` | `2d5fb87` |
| 7b.8 | Asked, said yes, to be told again | `97e02f6` | `c991cf2` |
| 7b.9 | "How did it go?" after a day | `9ff175a` | `2542646`, `5f13b91` |
| 7b.10 | Speed, design shots, walkthrough, and the faults they found | `df07fbf`, `307e218`, `0e0a163`, `89a911e` | `dcda910`, `29aa302`, `c19f7f7`, `022c8f4`, `bcf5027`, `e3182fb`, `2189158`, `d48611e`, `6e97b08`, `869679f`, `b6c2f1f`, `fad094b` |

**Small fixes, each after a test that failed first:**
- **Only our own messages count as our contact.** Two places the owner named (`contacts()` in `src/dailyList/service.ts`, `lastContactWithout` in `src/timeline/service.ts`), and a third found while looking: "Reminded" in `src/metrics/collectionsFacts.ts`. No answer that exists changed.
- **One button, not two,** when the message after a no-show doesn't come: "Check again", which works for every kind of failure.
- **A broken query budget names every query** the request made. No budget changed.

**Faults found in screens that existed before this phase, each fixed after a test that failed first** (`29aa302`):
- changing only the time of an inspection could drop its plot and hand it to somebody else, when the team list came late;
- saving an estate before the list of states had come removed its state.

**A fault only Atlas showed** (`89a911e`): a mark tapped just before a day was closed, and sent after it, was refused as late. The server worked out the tap's time after signing in and loading the day, about a second too late on Atlas. The time now runs back from when the request arrived. The test failed first ("The day was already closed when this was tapped.: expected 409 to be 201").

**Verified on 29 December 2026** (final app code: backend `89a911e`, frontend `022c8f4`). [docs/qa/phase-7b-walkthrough.md](docs/qa/phase-7b-walkthrough.md) has every figure and every run that failed.
- **Tests:** backend 2,725 of 2,725; frontend 374 of 374 unit tests and 307 of 307 browser tests; lint and typecheck clean.
- **Three local passes, zero failures:** development desktop 808, production phone 805, production desktop 808.
- **Atlas check:** 168 of 168 steps, no permission warning, no server error.
- **Seeded money** the same before and after: local `a6c4e9a6156a368c`, Atlas `4f4ee5b03eb35ee1`.
- **Speed** passed at the first try (doc 10 §8.18). The four new screens' "usable" limit is 7,500 ms each (owner, 29 December 2026).

**Not proved:**
- that a file arrives in WhatsApp itself (the owner's phone check, "Before launch");
- a real person marking buyers at a real gate;
- the causes of two tests that each failed once and not again: `receiptDetails.spec.ts:9` and `writeRepeats.test.ts`;
- that the largest statement's file stays inside its limit: 291 ms of 300 at the 95th percentile;
- a tap made within the request's own travel time of closing: it can still be refused, and the phone then says so.

## Phase 7b, Stage 1 (28 December 2026, approved 28 December 2026)

Buyer receipts, statements and group inspection days. **Design only:** [17-receipts-and-inspection-days-design.md](docs/architecture/17-receipts-and-inspection-days-design.md). No Phase 7b code is written. The spec has it as §7 Stage 1 items 16 and 17, and §13 row 7b.

**Small items, each fix after a test that failed first:**
- **The activity log showed raw names for money** (frontend `3c0ab4a`). 21 actions had no words. Every action now has a plain sentence, with the amount where the event holds one, and there are Sales and Payments filters. A test goes through every action the API knows, so a new one without words fails.
- **First contact must be ours** (`0119c2a`). A message the buyer sent no longer stops the clock. No hand-calculated answer of doc 16 §13 changed.
- **The tap that did nothing** (frontend `bf6d031`). For 0.6 s after a message's words change, Send and Copy are off and look it, and a screen reader hears "The words have changed." A browser test replays walkthrough step 83.13.
- **The `POST /buyers` query count** (one failure in Phase 7, never explained): its file passed 20 of 20 runs alone and 20 of 20 beside the full suite. The cause is not known. The budget is unchanged.
- **Today's row after a no-show,** photographed again on the final code (`docs/design/7/today-row/after`): waiting, not come, ready, and the moment the words change. 12 pictures, 0 problems on every check.
- **The usable limit of the seven Phase 7 screens** (frontend `708f223`).

**Tests:** backend 2,531 of 2,531 (102 files, run twice) and typecheck clean; frontend 356 unit tests and 275 of 275 browser tests; lint and typecheck clean.

**Seen, not changed:**
- An event of a payment confirmed, rejected or corrected holds no amount, so the log can't show one there. Audit content is never changed.
- Today counted any message as our contact, whichever way it went, and a failed no-show message showed two buttons that did the same. *Both fixed in Stage 2, above.*
- Removing a buyer's personal data on request (Q35, Q48) has its fields but isn't built.

## Phase 7, Stage 2: built and verified (28 December 2026, approved 28 December 2026)

**Approved by the owner on 28 December 2026.** App code: backend `2dd4461`, frontend `e6dd883`. Last commits: backend `51f049a`, frontend `77611c0`.

**The seven new screens' "usable" limit** on a phone's first visit is **7,500 ms** each: Performance, Performance: Collections, Performance: Reps, Performance: Sources, Performance: AI, Behind a figure, My figures (`USABLE_LIMIT_MS` in the frontend's `e2e/perf/limits.ts`; doc 10 §8.17). It is a limit against getting worse, not the goal.

**What was built:**
1. One tested module for every figure (`src/metrics/`), checked against a dataset worked out by hand before any code (doc 16 §13). Every figure matched on the first run.
2. **Performance** for the Owner: Sales, Collections, Reps, Sources and AI, for any dates, with the change from the earlier period and the list behind each figure.
3. **My figures** for a rep: only their own.
4. Figures typed for the months before Estapath, compared with the measured ones.
5. The dashboard's enquiries by the same rule: imported buyers no longer count (Q36).
6. **The owner's answer on 27 December:** an enquiry counts for the first sales rep given the buyer, even if an Owner had them first (doc 16 §7.3). The role used is the person's role when they were given the buyer, read from the activity log's role changes.

**Verification** (figures, failed steps and causes in [docs/qa/phase-7-walkthrough.md](docs/qa/phase-7-walkthrough.md)), on backend `2dd4461` and frontend `e6dd883`:
- **Tests:** backend 2,529; frontend 222 unit and 274 browser tests; lint and both typechecks clean.
- **Three local passes from the reset, zero failed steps:** production phone 747, production desktop 750, development desktop 750. It took three tries.
- **Seeded money,** local: `a6c4e9a6156a368c`, unchanged.
- **Atlas check** (production, phone, `DB_PRIVILEGE_CHECK=true`): 163 of 163 steps passed, rule B not needed, no permission error. Seeded money `4f4ee5b03eb35ee1`, unchanged. The owner added `metricbaselines` to the role and synced its indexes.
- **Speed:** the first phone check on the final code (`p7-e`) failed: a buyer, 7,616 ms against 7,600, and two content misses while the Mac was busy. The one full recheck (`p7-f`) passed, and so did the desktop check (doc 10 §8.17).

**Faults found by the tests and by looking, each fixed after a test that failed first:**
- after a visit was recorded from the daily list, the row still showed the message from before it, with a working send button, until the right one arrived (from Phase 6; `e6dd883`);
- money typed for an earlier month in another currency was offered as this one (`1b09870`);
- Collections for a year took 2.7 s at a large company (`e143929`);
- the Reps table was wider than its card with long names (`245283f`).

**Not proved** (recorded at the approval):
- the figures against a real company's own books: every check used the hand-worked dataset, the demo companies or made-up records;
- how useful the AI section is with the real AI: every test used the fake provider;
- a real person on a real phone;
- the causes of the unexplained speed misses in doc 10 §8.17 (what else the Mac was doing), and one `POST /buyers` query-count failure in the backend tests, seen once and never again.

**Seen, not changed** (older than this phase): the activity log shows some raw names, such as `payment.recorded`. Fixed in Phase 7b, Stage 1 (frontend `3c0ab4a`).

## Phase 6, Stage 2: built and verified (27 December 2026, approved 27 December 2026)

**What was built,** in four slices:
1. The daily list: who is on it, the order, the reason, the Owner's view, and Today as a rep's home.
2. Clearing a row: later, call, no-show, next step, give to a rep.
3. Messages: the plain message, the links to WhatsApp and SMS, "Did you send it?", the timeline, pausing reminders.
4. Estapath AI's wording of the message, with code's own names, dates and figures.

Also the new logo, and items 2.1 to 2.5.

**Verification** (figures, failed steps and causes in [docs/qa/phase-6-walkthrough.md](docs/qa/phase-6-walkthrough.md)), on backend `ba356d2` and frontend `1e8850b`:
- **Tests:** backend 2,033; frontend 181 unit and 236 browser tests; lint and both typechecks clean.
- **Four local passes from the reset, zero failed steps:** 694 on a phone and 697 on a desktop, in development and in production.
- **Ten mixed rows** cleared on a phone on slow 3G in 62.5 s (production), 19.9 s of it waiting for Estapath.
- **Speed:** the first check on the final code failed (Dashboard, 7,476 ms against 7,300). The one full recheck passed. The cause is not proved (doc 10 §8.16).
- **Seeded money,** local: `a6c4e9a6156a368c`, unchanged.
- **Atlas check** (production, phone, `DB_PRIVILEGE_CHECK=true`): 138 of 138 steps passed, rule B not needed, no permission error; ten rows took 97.6 s there. Seeded money `4f4ee5b03eb35ee1`, unchanged. The owner synced the three new indexes.

**Faults found by the tests and by looking, each fixed after a test that failed first:**
- an open question kept on the phone was never asked when the list came with the page;
- a refresh dropped a long list back to 20 rows, and "Try again" had stopped working;
- the Pidgin word list held duplicates and English words;
- the main action for a debt counted instalments only due soon;
- the time zone of a buyer abroad was missing or wrong;
- a rep's saved home still pointed to the dashboard;
- AI usage had no readable name for four tasks;
- a date in another year was shown without its year;
- the About box cut its words on a phone (`0cdd724`);
- a kept slow visit held no requests (`4c2b9df`, item 2.5);
- the buyer's page downloaded the message box on every visit (`39e0d95`);
- "Write a message" tapped offline made the button vanish (`39e0d95`);
- the quiet hours note said "It's late" before 8 in the morning (`1e8850b`).

**Not proved** (recorded at the approval):
- how well the real AI writes: every test used the fake provider;
- a real sales rep on a real phone;
- the cause of the slow Dashboard runs in the first speed check, `p6-end` (doc 10 §8.16).

The checks still to make are under "Before launch" in "Next".

**The daily list's "usable" limit** on a phone's first visit is **7,500 ms** (owner, 27 December 2026; its medians were 7,133 to 7,173 ms). It is a limit against getting worse, not the goal: Phase 8 cuts the first visit's JavaScript.

**Seen, not changed** (older than this phase): on a phone, the invitation email's "copy this link" line breaks in the middle of a word (`src/utils/template.ts`). Fixed in Phase 7, Stage 1 (`5a9565c`).

## Phase 6, Stage 1 (26 December 2026, approved 26 December 2026)

- **5d approved** by the owner on 26 December 2026, on backend `fab858b` and frontend `2dba2b8`.
- **The real-AI check waits until launch** (owner, decided 25 December 2026). It is in "Before launch" under "Next".
- **The new logo is not in yet.** `estapath-logo-pack.zip` in Downloads is the old pack: its `estapath-logo.svg` has a `<circle>`. The logo was left as it was.
- **Missed stop requests, fixed** (doc 13 §6.6). "never call me again", "I don't want you to call me" and a message that is only "STOP" now make a stop card when the AI is unavailable. The tests failed first: 74 failures, for example "never call me again: expected undefined to be 'word_check'".
- **Two doc slips corrected** (07, the rep's note; doc 10 §8.14, the speed files' names).
- **Forty old PNGs removed** from `docs/design/5d`, each beside a newer WebP of the same name.
- **Fewer screenshots in git** from now on (RUNBOOK §3).
- **When a speed check fails** (RUNBOOK §14, doc 10 §8.14): one second check, the machine's load and memory recorded before every screen, a trace kept for a miss, and return visits and in-app taps reported as medians.
- **Spec §7 item 6 amended:** code, not the AI, writes the daily list's one-line reason.
- **Tests at the end of Stage 1:**
  - Backend: 1,613 of 1,613 passed, typecheck clean, on the third run. The first run stopped when the in-memory MongoDB crashed (11 failed, 883 never ran). The second had 7 failures, all time limits missed on a busy machine. The third ran three files at a time (`npx vitest run --maxWorkers=3`) with every limit unchanged; the large import took 173.9 s against its 180 s limit.
  - Why the machine was busy: the health checks of two database containers (ours, `mongo-test`, and one from another project) each start `mongosh` every 5 seconds. Together they were using about three of the eight CPU cores.
  - Why MongoDB crashed is not known. The crash report shows its own diagnostics thread stopping on a storage error, as on 24 December. In the second run, which didn't crash, it had at most 7,271 files open; the limit is 10,240.
  - Frontend: 123 unit tests, lint and typecheck clean. End to end: 198 of 199 in the full run; the one failure was a race in the test (it typed into the search box before the page's scripts had enabled it). Fixed, and the file's 4 tests then passed; the full run was not repeated.
- **Not run on a live stack yet:** the speed check's new trace and machine recording.

## 5d final fixes (25–26 December 2026, approved 26 December 2026)

The owner's second review found four things left and gave decision 2.1 (doc 13, "The final fixes", has each first failure and the timing table). Each fix began with a test that failed first.

**The fixes:**
- **1.1 One short message could freeze the API.** The grouped-number check reads the groups in one pass: 40 groups took 21,987 ms and now take 0.14 ms. Four other patterns that slowed down on long text were fixed, and all 170 patterns were timed.
- **1.2 Removed words still came back.** Every card of a removed import has its words left out. So do a later card's words and Current value when they came from a removed import.
- **1.3 The stop rule, turned round.** "Don't" or "do not", then call, message or text, then "me", makes a stop card unless a time or a condition follows.
- **1.4 Percentages in words.** "Ten percent off" counts as a percentage in the chat's figure check, the inspection form and a next action.
- **2.1 The rep's words.** The note, notes, concerns and next action are saved without account, card, BVN or NIN numbers. Phone numbers, emails and every other word stay.
- **2.2 Speed checks.** Three phone runs, with the median held to the limit (doc 10 §8.14, RUNBOOK §14).
- **2.4 Old screenshots.** The 434 old PNGs in `docs/qa` were removed from git.

**Decisions made while building:**
- 1.2: a card with no quote counts as made from every import that was read. "Left out" as the Current value shows on the screen only on an import made after the removal.
- 1.3: "weekends" counts as a time, "msg" counts as message, and "don't message me on WhatsApp" makes a card.
- 2.1: an 11-digit number that starts like a Nigerian mobile (070, 080, 081, 090, 091) is kept as a phone number, even if it was a NIN. The stored limits are twice the typed ones, so masking never makes a note too long.

**Commits:**
- Backend:
  - `8baeb05` (2.4)
  - `7dc89ca` (1.1)
  - `093cc19` (1.2)
  - `9686fff` (1.3)
  - `80251ba` (1.4)
  - `72cec61`, `6b71f73` (2.1)
  - this docs commit
- Frontend:
  - `98f3997` (2.2)
  - `9709ddf` (1.2)
  - `a818846` (2.1)
  - `011ac7b`, `2c3fb14`, `2dba2b8` (scenarios 78 and 79, and the 1.2 e2e test)

**Query budgets:** none changed. `queryBudgets.test.ts` has its own 120 s time limit, with the reason beside it.

**Existing tests changed:**
- `maskPack` "NG stop: %s" strips any ` <condition>` marker from a list entry before checking it.
- "don't message me on WhatsApp, use email" moved from the no-card list to the stop list (1.3).
- The e2e inspection note test expects "[number removed]" (2.1).

**Verification** (figures in [docs/qa/phase-5-walkthrough.md](docs/qa/phase-5-walkthrough.md), "26 December: 5d final fixes"), on backend `6b71f73` and frontend `2dba2b8`:
- **Tests:** backend 1,485; frontend 118 unit and 199 e2e; lint and both typechecks clean.
- **Four local passes from the reset, zero failed steps:** 644 on a phone and 647 on a desktop, in development and in production.
- **Seeded money** unchanged: `a6c4e9a6156a368c`. No Atlas run was needed.
- **Speed: the first check failed.** "A sale" showed its content at 2,760 ms in one run, over the 2.5 s limit. The whole check was run again and passed, with every median within its limit. The cause is not proved. No limit was changed.

## 5d closing fixes (25 December 2026)

The owner's review of Stage 2 found six faults in the chat import (doc 13, "The closing fixes"). Each fix began with a test that failed first.

**The fixes:**
- **1.1 A failed save kept the file.** When a save finally fails, the stored file is deleted. If that delete fails, the sweep deletes it, and the sweep also cleans up `failed` imports that already exist.
- **1.2 Removed messages could still be read in cards.** No answer holds a quote from a removed import's message, on any card of any import; it reads "Message removed". A card or summary made from removed messages keeps its kind and status, but its words read "Left out: made from messages that were removed." The stored suggestion and the accepted list are kept.
- **1.3 The same file again.** The same file is refused only when every message it would save still shows on the buyer.
- **1.4 Phrases.**
  - Matching works with or without the apostrophe.
  - The listed stop and payment phrases were added, with whole-word matching, in one file by market.
  - "don't call me before 5pm" and "I have sent the form" don't match.
- **1.5 Figures.**
  - The summary's figure check now covers the next action, moveWhy (only the reason is left out), interest notes, city and estate. Percentages and times count.
  - A next action holding a price or a percentage is left out.
  - The review screen says when something was left out.
  - The inspection form catches an invented percentage.
- **1.6 Grouped numbers.** 10- and 11-digit numbers grouped with spaces or dashes are masked in chats, inspection notes and pasted receipts. Money and dates are kept.
- **Section 2:**
  - the RUNBOOK §16 14-day rule, with the failed case;
  - the PROJECT_SPEC "Proxy hops" bold closed;
  - the two layout points: the summary uses the full width, and the divider sits above the name;
  - WebP screenshots and design shots (RUNBOOK, "Images are WebP");
  - connection errors printed without the host (`src/utils/redact.ts`).

**Commits:**
- Backend:
  - `a3d17b5` (1.1, 1.2)
  - `d5b80da` (1.3)
  - `d0132ed` (1.4)
  - `bccfd36` (1.5)
  - `e82f20e` (1.6)
  - `beb920c` (2.5)
  - `3847d76` (2.1, 2.2)
  - this docs commit
- Frontend:
  - `8c53cb7` (1.2)
  - `1d3109d` (1.5)
  - `bab51e2` (2.3)
  - `e91cd28` (scenarios 75 and 78)
  - `427f967` (2.4 WebP)
  - `08489df` (the speed check's taps from the buyer)
  - `c6adc2f` (an e2e locator; reason below)

**Query budgets raised, each with its reason beside it:** read an import 5→6; accept, for the stage and for the stop request, 13→14; reject 11→12; Done 10→11. Each gained one query, which finds the buyer's removed imports (fault 1.2).

**Existing tests changed:**
- `maskPack` "NG stop: %s" now strips the ` <end>` condition marker from a list entry before checking it.
- The e2e payment-claim test reads the visible "No sale yet." only: Next's streaming leaves a hidden copy, which a probe test showed.

**Verification** (figures in [docs/qa/phase-5-walkthrough.md](docs/qa/phase-5-walkthrough.md), "25 December: 5d closing fixes"):
- **Tests.**
  - Backend: 1,346 tests (341 + 268 + 737) and typecheck clean.
  - Frontend: 112 unit tests, lint and typecheck clean, and 198 e2e passed.
- **Four local passes from the reset, zero failed steps:**

  | Pass | Steps |
  | --- | --- |
  | Development, phone | 640 |
  | Development, desktop | 643 |
  | Production, phone | 640 |
  | Production, desktop | 643 |

- **Atlas check:** 60 of 60 steps passed. 35.6–35.8 ran, and no step needed rule B.
- **Seeded money** was unchanged before and after: local `a6c4e9a6156a368c`, Atlas `4f4ee5b03eb35ee1`.
- **Speed.** Three of six phone runs went over a usable limit once each. No limit was raised. "A buyer" is recorded in the PROJECT_SPEC Phase 8 notes, and so are Chat review and Imported messages.

## 5d Stage 2: WhatsApp chats and inspection notes, built and verified (24 December 2026, waiting for review)

**What was built** (design: [13-chat-notes-design.md](docs/architecture/13-chat-notes-design.md); RUNBOOK §16):
- **Import a WhatsApp chat** on a buyer's page, by file (`.txt`, `.zip`) or paste: who is who, the messages saved apart from the timeline, the same chat again (only new messages), remove an import with a reason and import it again, discard before saving, group chats without "Someone else".
- **Estapath AI reads the chat** (`chat_read`, Sonnet 5.5): a summary with the dates read, a stage, a next action, buyer details, and flags (money talk, a payment claim that changes no money, a stop request first). Each card is accepted, edited or rejected; the buyer's page, timeline and Activity log show each decision.
- **"Not to be contacted"**: marked from a stop request, shown with who and when, undone with a reason.
- **Fill in with AI** on an inspection's outcome (`inspection_outcome`, Haiku 5.5): the rep's note, masked, fills the form; units matched in the estate; the rep's words kept as typed.
- Over the AI allowance or with the AI unavailable, the messages are saved and the outcome saves by hand.

**Commits.** Backend: `2b3f14c` (doc corrections), `a8123ec` (slice 1), `c425f49` and `d639175` (slice 2), `93ac1be` (slice 3), `ce3f75e` (slice 4), `bc416d5` (the live check, RUNBOOK §12), `49e2b7b` (the reset fix and the fake outage marker), and this docs commit. Frontend: `4f19a2a` (slice 2), `00944ce` (slice 3), `31c68cb` (slice 4), `f6534e2` (bug 6), `62ab40d` (walkthrough scenarios 74–81), `8f96fef` (design shots and speed checks).

**Verification** (the figures and where each was read are in [docs/qa/phase-5-walkthrough.md](docs/qa/phase-5-walkthrough.md), "24 December: 5d"):
- Backend 1,246 tests pass (run in three parts on this 8 GB machine); typecheck clean. Frontend 112 unit tests, lint, typecheck, 196 e2e: all pass.
- Four full passes on the local database, each from the reset, on the final code: development phone 634/634, development desktop 637/637, production phone 634/634, production desktop 637/637.
- Atlas check (production, phone, `DB_PRIVILEGE_CHECK=true`): no `Database privileges:` line, no "not authorized"; 114 of 117 steps passed, one accepted under rule B (a database stall cut a buyer's creation off at 15 s), two not run because they needed that buyer.
- Seeded money unchanged: local `a6c4e9a6156a368c`, Atlas `4f4ee5b03eb35ee1`, before and after.
- Design shots `docs/design/5d/after/`: 23 states on phone, tablet and desktop; axe 0, small targets 0, missing "e.g." 0, clipped 0, nothing under the FAB.
- Speed (production, slow 3G, labels `5d-final`, `-2`, `-3`): content within 2.5 s on the six screens (2,305–2,366 ms). "Usable" on "A buyer" is about 180 ms slower than Stage 1 (median 7,469 against 7,292 ms; under its 7,600 ms limit); see the walkthrough report.

**Bugs found, each with a test that failed first:** six (doc 13 §14): two in the chat read's rules, a unit of interest from another estate, a follow-up dropped without its date, the reset leaving inspection drafts, and the accepted list after removal showing raw kinds.

## Design C: content before the JavaScript (24 December 2026, approved 24 December 2026)

**Approved by the owner on 24 December 2026, with two conditions. Both are closed:**
1. **One full e2e run on the final code.** The last full run had been 180/181, with only `serverData.spec` run again after its fix. On the final code (frontend 6be50b0, backend unchanged in app code) `npm run test:e2e` ran in full once: **183 passed (14.0m)**, 0 failed, 0 skipped, 0 flaky (no retries are configured). The two extra tests are the new font tests (below). Also: frontend `npm test` 107 passed (18 files), `lint` and `typecheck` clean; backend `npm test` 833 passed (63 files), `typecheck` clean.
2. **The "₦" font fix.** "₦" is now drawn by the system font (frontend 6c8f3b0): no font face covers U+20A6, so the five money screens no longer download Inter's 58 KB latin-ext file in the middle of the scripts. Tests failing first: `tests/unit/fonts.test.ts` and `e2e/fonts.spec.ts`. Measured three runs before and after (doc 10 §8.13): latin-ext is requested on none of the six screens, and "usable" is 1.0–1.2 s earlier on the five "₦" screens (dashboard 8,136 → 6,968 ms, medians). **All six screens still miss the pre-design-C target by 201–420 ms**, reported as a MISS: the trace shows the cause is the 11–15 KB larger HTML (the screen and its data), not the font. Content stays within 2.5 s on all six. The design shots and a close-up of "₦79,000,000" at every weight and money size have 0 findings; on this Mac "₦" is drawn by SF, on phones by their own system font. The owner decides on the remaining time at the Stage 1 review.


Doc 10 §8 design C as approved, with the four requirements A–D recorded in §8.11 before building. The design, measurements and open items are in [10-first-load-speed.md](docs/architecture/10-first-load-speed.md) §8.12.

| Slice | What | Backend | Frontend |
| --- | --- | --- | --- |
| 1, shared base and dashboard | `readOnServer` (the access cookie only, to `API_INTERNAL_URL` only, redirects not followed, 3 s, all or none, the visitor's rightmost `X-Forwarded-For`), the one-time hand-over to the screen, the signed-in frame from the server's session read, controls disabled until the scripts run, "server data used"/"fallback" log lines; §8.11 A–D in doc 10; a test-only fault switch for web-server reads | b65c640 | 8492e8f, 0d13069 |
| 2, collections | | | 5aa34b1 |
| 3, buyers list | its first page | | 31d4d53 |
| 4, payments | the list the page opens on, read without asking for one | 35b79b9 | 3aa5384 |
| 5, a sale | | | 6bb99ff |
| 6, a buyer | read in two steps inside the same 3 s (`readInTwo`) | | ce9c75d |
| Fixes and verification | below | | 4c2994e, d19b89c, e74012b, da034ef, afdb030, 8a15586, bbc275c |

**Speed** (`npm run perf:pages`, phone, slow 3G, production build, local database; `dc-before` → `dc-final`). Content and usable are separate moments.

| Screen | Content, first visit | Usable | Return visit | In-app tap | Expired access cookie |
| --- | --- | --- | --- | --- | --- |
| Dashboard | 7.64 → 2.37 s | 6.74 → 8.02 s | 1.58 → 0.94 s | 2.37 → 0.94 s | 8.19 → 8.48 s |
| Collections | 7.66 → 2.37 s | 6.54 → 8.03 s | 1.49 → 0.98 s | 0.81 → 0.81 s | 8.18 → 8.24 s |
| Buyers list | 7.67 → 2.36 s | 6.77 → 6.99 s | 1.47 → 0.89 s | 0.81 → 0.82 s | 8.17 → 8.70 s |
| Payments | 7.66 → 2.36 s | 6.74 → 8.07 s | 1.55 → 0.89 s | 0.81 → 0.81 s | 8.18 → 8.70 s |
| A sale | 7.37 → 2.35 s | 6.68 → 8.08 s | 1.89 → 0.93 s | 0.82 → 0.83 s | 8.39 → 8.42 s |
| A buyer | 8.71 → 2.35 s | 7.08 → 8.45 s | 2.06 → 0.89 s | 1.63 → 0.83 s | 9.69 → 9.73 s |

- **Budget:** content within 2.5 s is enforced by `pageSpeed.spec` (it fails the run). All six pass after every slice.
- **Open item for the owner: "usable" is about 1.3 s later on the five screens that show "₦".** "₦" is in Inter's latin-ext font file, which the browser now downloads during the scripts. The fix (a tiny "₦"-only font file, or "₦" in a system font) needs `fonttools`, which could not be installed here, or a change to how "₦" looks. Buttons are shown disabled until the scripts run.

**Verification (final build: backend 35b79b9 plus docs; frontend app da034ef, tests bbc275c):**

The passes ran in this order: production desktop, development phone, development desktop, then production phone (run again; see "Runs that don't count").

| Pass (local database, from the reset) | Phase 1 | Phase 2 | Phase 3 | Phase 4 | Phase 5 | Total | Phase report stamps (UTC, 24 December) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Production, phone (slow 3G) | 127/127 | 76/76 | 113/113 | 123/123 | 151/151 | 590/590 | 09:04, 09:08, 09:16, 09:29, 09:41 |
| Production, desktop | 127/127 | 76/76 | 113/113 | 123/123 | 154/154 | 593/593 | 06:37, 06:38, 06:39, 06:42, 06:46 |
| Development, phone (slow 3G) | 127/127 | 76/76 | 113/113 | 123/123 | 151/151 | 590/590 | 06:58, 07:02, 07:10, 07:22, 07:34 |
| Development, desktop | 127/127 | 76/76 | 113/113 | 123/123 | 154/154 | 593/593 | 07:45, 07:45, 07:47, 07:50, 07:54 |

- New walkthrough scenarios 69–73: the six screens arrive with the page (and before the scripts, with buttons disabled); one read per view on a first load, an in-app tap and a link prefetch, counted from the API's log; coming back by the menu, a link and Back shows the change on all six; sign-out then Back shows nothing, and a second company's owner and then a rep on the same browser see only their own; the expired cookie (one refresh, session kept), a revoked session, a 403 and a 404.
- **Runs that don't count.** Two earlier production phone passes were stopped or discarded: the first failed timing steps that counted only browser reads (fixed in the walkthrough, `timedScreen`) and step 49.4; the second found the menu bug below (6.13). The first production desktop pass failed step 55.5 (a test timing bug, below) and was run again in full from the reset. A third production phone pass (590/590 at 04:45–05:21 UTC) counted at first, but the Atlas check, run later as a partial run, replaced its screenshots in docs/qa. Partial runs now keep their screenshots under `walkthrough-results/partial` (bbc275c), and the production phone pass was run again in full from the reset on the final test code (the row above).
- **The Atlas check** (production, phone, slow 3G, the normal stack with `.env`'s users, from the reset with the Atlas reset user, `DB_PRIVILEGE_CHECK=true`):
  - no `Database privileges:` line, no "not authorized", no error-level log line. Five `/health` answers of 503, all during Atlas connection drops (three at start-up);
  - scenarios 34, 35 and 38: 27/27. Scenarios 50–52, 56, 57, 64, 67, 68 and 69–73: 91 of 93;
  - **rule B, two steps:** 70.7 and 73.1 count one read per view. In both the web server's read of the sale's payments took over 3 s on Atlas, so it fell back to the browser as designed. The web server logged `fallback - reason: [timeout] - screen: [sale] - path: [/api/v1/sales/:id/payments] - status: [none]` for each. For 70.7 the server's payments read started at 08:43:47.37 UTC and the browser's own reads at 08:43:50.39, 3.0 s later. For 73.1 the fallback line is at 08:46:49.46 and the API logged the read as "closed before the answer was sent" after 2,995 ms. No figure was wrong. That read takes 2.1–3.0 s from here against Atlas.
- **Seeded money:** local `a6c4e9a6156a368c` (checked after the Atlas check and again after the last pass) and Atlas `4f4ee5b03eb35ee1`, each the same before and after, collection by collection, with 0 ledger entries from non-seeded payments on seeded sales.
- **Design shots** (`DESIGN_SET=design-c`, six screens × skeleton, before the scripts and streamed, on phone, tablet and desktop) in [docs/design/design-c/after](docs/design/design-c/after): 0 axe violations, 0 small touch targets, 0 missing "e.g." examples, 0 clipped figures, nothing under the FAB, and 0 controls enabled before the scripts.
- **Query budgets** unchanged. The extra reads per view (the market beside payments, a sale and a buyer; `/auth/me` on a buyer's in-app tap) are explained in doc 10 §8.12.
- **Tests:** backend 833 (63 files); frontend 181 e2e + 104 unit (17 files); typecheck and lint clean. The last full e2e run was 180/181: its one failure was the payments "coming back" test's timing (above); after the fix `serverData.spec` passed 55/55.

**Bugs found during verification, each fixed with a test that failed first:**
- **A response that never ended** (d19b89c): when one of a screen's server reads failed while another was out, stopping the other left about 1 in 50 responses open after their last byte.
- **A menu opened during sign-in closed by itself** (da034ef, walkthrough 6.13): the placeholder frame is replaced when the session arrives. Its buttons now wait for the real frame.
- **The header's search took typing before the scripts ran; the stage chips' row had nothing to focus; "Read a receipt" looked live while disabled** (e74012b).
- **Not design C:** a rejected AI suggestion could come back on a late list read (4c2994e).

**Test and tooling fixes (the app was right):** a partial walkthrough run's screenshots no longer go to docs/qa (unit test failed first); the menu helper waits for the real frame (step 55.5, desktop; new test failed 2/2 first); the payments "coming back" test compares once a receipt has loaded; imports.spec gives each clean sheet its own receipt references (two uploads drew the same phone prefix and were refused as the same content); `timedScreen` counts the web server's reads from the API log; step 49.4 names the exact link.

**Existing tests changed, and why** (none deleted, skipped or weakened):
- buyers.spec: the search fields (4 places) and payments.spec's no-access and unmatched texts are filtered to visible ones, because React briefly holds streamed copies hidden;
- buyers.spec: the slow first page and the slow timeline now make the web server's read slow or fail through the fault switch (`setServerFaults`), since the browser no longer makes those reads on a first load. They still test the slow and failed cases;
- design/uim.spec: "8-buyers-loading" clears the access cookie so the browser loads the list, as before;
- walkthrough phase 3 and 4 timed steps, phase 4 step 49.4, imports.spec and serverData.spec as above;
- the perf tooling (measure, pageSpeed, screens) for the new labels and the budget.

## 5b approved; Parts A–E (14 December 2026, approved 14 December)

5b (house details, speed, the import) was approved on 14 December 2026 with decision B (accepted database-stall failures in development).

| Part | What | Backend | Frontend |
| --- | --- | --- | --- |
| A1/A2, slow writes and imports | An `Idempotency-Key` is required on every web-app create and money route (repeat window of 10 minutes for verify-email and invitation accept); a repeat with the same key returns the first answer; form keys survive a reload; a possible duplicate payment for the same buyer asks first; "This may have been saved. Check below." when a write times out; a server deadline (12 s, money 27 s). Import polling backs off and says Reconnecting…; a job's rows retry 1/3/9 s. | db368ba | c80415d |
| A3, money actions | Confirm 34 → 23 round trips, reject 23 → 17, reverse and refund 31 → 21, record 23 → 20, sale 26 → 24, plan change 25 → 20, cancel 27 → 20 (`tests/api/queryBudgets.test.ts`). Every ledger, worked-example, concurrency and failure-halfway test passes unchanged. | 837a92e | |
| A4, dropdowns | The `Select` draws its own 16 px arrow, 16 px from the edge; text stops 48 px from the edge (`e2e/dropdowns.spec.ts`). | | 9bbed22 |
| Atlas least privilege | One role table in code (`src/config/appRole.ts`), a full start-up check (`DB_PRIVILEGE_CHECK`), `npm run db:print-roles`, and the plan in [12-atlas-least-privilege.md](docs/architecture/12-atlas-least-privilege.md). The owner applied it on the test account on 14 December. The production checklist is §8. | 1296b4d, 9d153ad | |
| B, test set-up and rules | The local MongoDB 8.0 replica set for Docker, walkthrough and design runs (`docker-compose.localdb.yml`), `npm run walkthrough:money-snapshot`, the verification rules (RUNBOOK §3), `CLAUDE.md`, `AGENTS.md`, and the Phase 8 notes in PROJECT_SPEC §13. | f33345d | 510aa2d |
| C, phone first visit | The signed-in layout preloads `/auth/me`; the phone-number library loads only when a number is shown. Dashboard and buyers 239 → 211 KB of gzipped JavaScript, a buyer 253 → 225 KB; first visits on slow 3G 0.5–1.0 s faster ([10-first-load-speed.md](docs/architecture/10-first-load-speed.md), not the production proof). | 9f13adb (doc) | 80ebcbd |
| D, 5c receipt reading | [11-receipt-design.md](docs/architecture/11-receipt-design.md). A screenshot, photo or pasted bank alert is read by AI (Sonnet for images, Haiku for text) into eight fields only; account, card, BVN and NIN numbers are removed and never kept. Code-based matching with confidence and reasons, never by the AI. Recording from a read makes a payment waiting to be verified; the read never confirms. Currency guard, duplicate warnings, rep scope, Q22, injection and isolation tests. On the record form and the buyer page (two taps). `tests/live/receipt.live.ts` is for the owner to run. | ba3f686, 3019e02, ee0f29c, 140d9bc | bffbc28, a40ccc5, 5003cba |
| E, verification | Four local passes, the Atlas check, query budgets, snapshots and fixes found on the way (below). | | f3b1628, 2368a59, 3a92329, 72e56cf |

**Bugs found during verification, each fixed with a test that failed first:**
- **A receipt read from a buyer's page was saved with no sale** when the read matched nothing but the buyer, so once confirmed it paid no instalment. The buyer page's buyer now comes first in the matches and is never cut off (backend 140d9bc), and their only sale is chosen (frontend 5003cba).
- **The sender-name rule matched initials against full words** ("Abu Obi" counted as close to "Ada Obi"). Initials now count only as one-letter words that stand for the buyer's other names (3019e02).
- **A discarded property-information draft could come back** on a slow network: the reload started by saving answered after the one started by discarding. The panel now uses only the latest reload's answers (f3b1628).

**Walkthrough and test fixes (the app was right):** step 6.4 waited for the Health page itself; step 3.20 follows the A1 repeat window (a different password on a just-used invitation link is refused); scenario 68 sells the first available plot; the FAB check holds the page's end before measuring; the receipts e2e tests make their own QA estate.

**Verification (final build: backend 140d9bc, frontend 72e56cf):**

| Pass (local database, from `npm run walkthrough:reset`) | Phase 1 | Phase 2 | Phase 3 | Phase 4 | Phase 5 | Total |
| --- | --- | --- | --- | --- | --- | --- |
| Production, phone (slow 3G) | 127/127 | 76/76 | 113/113 | 123/123 | 122/122 | 561/561 |
| Production, desktop | 127/127 | 76/76 | 113/113 | 123/123 | 125/125 | 564/564 |
| Development, phone (slow 3G) | 127/127 | 76/76 | 113/113 | 123/123 | 122/122 | 561/561 |
| Development, desktop | 127/127 | 76/76 | 113/113 | 123/123 | 125/125 | 564/564 |

- **The Atlas check (production, phone, slow 3G, `DB_PRIVILEGE_CHECK=true`), about 30 minutes:**
  - The API ran as `estapath_app`, the migration as `estapath_migrate`, the reset as `estapath` (readWrite on `estapath-test` only).
  - The start-up log had no `Database privileges:` line.
  - No "not authorized" error, and no server error, in the API or worker logs.
  - Scenarios 34, 35 and 38 (sign-in, buyer, sale, record and confirm to fully paid, money cases, receipts) passed 27/27. Scenarios 50–52, 56, 57 and 64 (AI on and suggestions, photos, the public estate page, a small import) passed 53/53. Scenarios 67 and 68 (receipt reading, rep scope, another company) passed 11/11.
  - Rule B was not needed. Run out of order, 35, 38 and 68 fail because they use the estate an earlier scenario makes; in order they pass.
- **Seeded money:** local `a6c4e9a6156a368c` and Atlas `4f4ee5b03eb35ee1`, each the same before and after, collection by collection, with 0 ledger entries from non-seeded payments on seeded sales.
- **Query budgets:** confirm stays 23 (was 34). New: a receipt read 15, recording from a read 24. Raised with reasons: the verification list 4 → 10 (it is now measured with a payment in it), a sale's payments 12 → 13 (the receipt-file lookup).
- **Design shots:** the 5c set (`DESIGN_SET=5c`, six screens on phone, tablet and desktop) in [docs/design/5c/after](docs/design/5c/after): 0 axe violations, 0 small touch targets, 0 missing "e.g." examples, 0 clipped figures, nothing under the FAB. The dropdown check (`e2e/dropdowns.spec.ts`, every dropdown on four screens at three sizes) passes.
- **Tests:** backend 825 (62 files); frontend 124 e2e + 79 unit; typecheck and lint clean.

**Added after the 5c report (14 December):**
- **Doc 10 §8 (backend e9239d0).** The design for getting each main screen's content on screen before the JavaScript finishes. It compares approaches, covers security, `cacheComponents`, a slow or failing API, effort per screen and estimated slow-3G times, and recommends C.
- **The walkthrough report writer (frontend e41d637).**
  - It left an old timestamp on a phase report when a later pass gave the same results.
  - The stamp now comes from the time the phase's results were written, with a unit test that failed first.
  - Every report was rewritten from the final results. Only phase 2's two stamps changed, and every stamp now falls inside its pass.

**Credential rotation check (14 December, read-only).** The owner rotated the passwords of `estapath_app`, `estapath_migrate`, `estapath` and Redis.
- The production API against Atlas with `DB_PRIVILEGE_CHECK=true` (server only, no seed or index step): it connected as `estapath_app`, with no `Database privileges:` line and no authentication or authorization error. Health answered 200.
- The migration connection worked as `estapath_migrate`.
- Redis connected.
- The Atlas money snapshot, taken as the reset user, is still `4f4ee5b03eb35ee1`.
- Both stacks point at the local test database again: the development stack is running and the production containers are created but stopped.

### Approval and decisions (owner, 14 December 2026)

5c is approved: Parts A–E, the receipt reading, the doc 10 §8 design and the report-writer fix. Decisions:
1. **Build design C from doc 10 §8 in the next prompt**, one screen at a time: dashboard first, then collections, buyers, payments, a sale and a buyer.
2. **Keep the 15-minute access token.** A page opened after a longer idle uses today's browser path (doc 10 §8.6).
3. **Keep the receipt decisions:**
   - a strong match is pre-selected;
   - on a buyer's page, that buyer comes first in the matches;
   - field names stay neutral.

## House details, speed and 5b import (11–14 December 2026, approved 14 December)

| Part | What | Backend | Frontend |
| --- | --- | --- | --- |
| A, house details | Bedrooms, bathrooms, house type, floor (apartments), finishing and an off-plan completion date on houses and apartments: on units, property-information price lines, sales, the sales export, the estate page and the AI context (approved version only). Address lines keep each part once ("Lekki, Lagos"). | e48ce3b | d30617e, 25842eb |
| B, speed | A query budget per endpoint (`tests/api/queryBudgets.test.ts`, with a no-collection-scan check), fewer round trips on the money writes and detail screens, optimistic notes, stage moves, switches and AI decisions (never money), blurred photo previews, the market read once per tab, and `npm run perf:pages`. | fb10b67 | b8dbabd |
| C, 5b import | Import buyers, sales and payments from Excel/CSV or ledger photos (09, decisions D1–D11): AI column mapping and cell reading, review by confidence, a dry run of the real ledger operations rolled back, one confirm, one transaction per buyer, the same file refused twice, whole-batch undo within 30 days. As built: 09 §14. | e40c6f2, d7c6088, e2260f3, babe1d5, bc0964a, f73faa9, 7278c17, fb721ee | 9736405, 725ca65, bc4cb01, 99383a8, af4e327, 15243b3, 5faea1c |

**Part B, database round trips per request** (`tests/api/queryBudgets.test.ts` now enforces the "after" column):

| Endpoint | Before | After |
| --- | --- | --- |
| POST /sales | 28 | 26 |
| POST /payments | 29 | 23 |
| POST /payments/:id/confirm | 41 | 34 |
| POST /payments/:id/reject | 29 | 23 |
| POST /payments/:id/reverse | 37 | 31 |
| POST /payments/:id/refund | 37 | 31 |
| POST /sales/:id/plan-change | 27 | 25 |
| POST /sales/:id/cancel | 29 | 27 |
| GET /dashboard | 17 | 14 |
| GET /sales?buyerId | 8 | 7 |
| GET /sales/:id | 8 | 7 |
| GET /payments/:id | 16 | 11 |

The other 21 endpoints measured are unchanged; the 5b import screens were added with their own budgets (GET /imports 3, /imports/:id 4, /imports/:id/rows 4). Page timings and bundle sizes before and after are in the report of 13 December; remote-database timings are not the production speed proof (Phase 8, on staging beside the database).

**Part C, the samples** (fake AI provider, `tests/api/imports.test.ts`):
- Clean sheet: 7 buyers, 18 payments; price ₦79,000,000, paid ₦59,900,000, balance and overdue ₦19,100,000.
- Messy sheet: the "??" row left out, 17 payments, paid ₦58,700,000.
- Ledger photo: 3 buyers, 6 payments; ₦32,000,000 / ₦24,400,000 / ₦7,600,000.
- 320 buyers and 1,280 payments: check about 13 s and import about 13 s with a local database; 15 to over 30 minutes against the remote test database.
- Injection in cells, in the mapping and in the photo text is treated as data; undo removes everything the batch made, keeps its audit trail, lists blockers, and frees the buyers' phone numbers (fb721ee, a test that failed first).
- Cost per import is estimated (09 §9.4): clean sheet ≈ USD 0.02, messy sheet ≈ USD 0.03, one ledger page ≈ USD 0.08 on Opus 5.5. `npm run test:live` (the owner's) measures it.

**Bugs found on the way, each fixed with a test that failed first:** import undo left the buyers' phone numbers taken (fb721ee); a stopped import's Try again could leave out a checked buyer (d7c6088); totals went stale while rows were being changed (bc0964a, bc4cb01); imported payments didn't say which import they came from (babe1d5, 725ca65); a stage chosen during a slow read was lost (99383a8); a suggestion accepted on the AI tab was missing from the draft opened next (af4e327); the import row corrections had no "e.g." examples (5faea1c); on desktop a house's details pushed its row out of the units table and cut off its actions (25842eb, design check added).

**Verification (final build: backend fb721ee, frontend 25842eb).**
- `npm run walkthrough` ran phases 1–5 with its reset against `estapath-test`, on a phone (slow 3G) and a desktop, in development and production mode.
- **Production (14 December):** 550/550 on the phone and 553/553 on the desktop. Every step passed.
- **Development (13 December):** 553/553 on the desktop and 529 of 531 on the phone.
  - Phone 45.5 and 48.2 failed while the remote test database stalled. They were accepted under the owner's decision B, with the server-log evidence, in [docs/qa/phase-5-walkthrough.md](docs/qa/phase-5-walkthrough.md).
  - The rest of those two scenarios (19 phone steps) was skipped in that pass. Those steps passed on desktop, and on both devices in production.
- **So the development pass was not fully clean.**
- Two earlier passes on this build were rerun in full, because a failure in each was not only a wait. Both show weaknesses against a slow database, proposed for the next phase:
  - the import page stopped checking progress after two timed-out checks;
  - the 320-buyer check marked rows "Something went wrong" when the database dropped.
- On the remote database, the 320-buyer sheet checked in 710–720 s and imported in 742–795 s. These are not the speed proof: that is Phase 8, on staging beside the database.
- Design set 5b on phone, tablet and desktop: every check 0.
- Seeded money: digest `d5698646c2c58b07` before 5b (13 December) and after the final passes (14 December), collection by collection, with 0 ledger entries from non-seeded payments on seeded sales.
- Backend tests: 741.

**Weaknesses found, not changed now** (a change to the app means rerunning every pass; proposed for the next phase):
- **The server can finish a write after the browser has given up.**
  - Accepting an invitation then says the link was already used.
  - Recording a payment again after a reload records a second pending payment.
  - Adding a buyer again says the phone number exists.
  - Signing up again says the account exists.
  - Repeating a suggestion decision says it was already decided.
  - Repeating a note adds a second note.

  The fixes proposed in the report of 14 December:
  - an Idempotency-Key on every create;
  - a repeat of a token action signs the person in;
  - keep the keys for the payment and sale forms across a reload;
  - after a timeout the page re-reads the record before saying it failed;
  - a server-side deadline shorter than the browser's.
- **The import page and jobs against a slow database:** keep checking progress after a failed check, and retry a row whose database call timed out.
- **Payment confirm uses 34 queries.** About 10 could be cut without touching the ledger rules: skip finds with nothing to find, reuse records already loaded in the transaction, write both audit events at once, and read the organisation once per request.

**Atlas (owner):** add `importbatches` (`find`, `insert`, `update`) and `importrows` (`find`, `insert`, `update`, `remove`) to the test app role, besides `estatephotos`, `estateshares` and `estatepagevisits` from 10 December (RUNBOOK §8a, §15).

## Estate photos and the estate page (10–11 December 2026, waiting for review)

| Slice | What | Backend commit | Frontend commit |
| --- | --- | --- | --- |
| Backend | **Photos** (`src/estatePhoto/`): Owner/Admin upload per estate (raw body, `PHOTO_MAX_BYTES`, 60 per estate); the type is sniffed from the bytes and the decoder must agree (JPEG/PNG/WebP); a pixel limit; re-encoded with sharp into phone (WebP 800), full (WebP 1920) and link-preview (JPEG 1200×630) sizes, which drops all EXIF/GPS/XMP; the same file twice is kept once. Photos (max 20, caption, kind: site photo, layout plan, estate map; the first is the cover) and **video links** (max 10; https only, exact host allowlist for YouTube, Instagram, TikTok, Facebook, Google Drive; title; the host stamped by the API) are part of the property-information version, so buyers and the AI see them only once approved. **The estate page** (`src/estatePage/`): `Estate.page` (published, slug kept from the first publish, search engines off by default); `GET /public/estate-pages/:slug` builds the view field by field from the latest approved version (no buyer, note, draft, person or other company); photos served only while published and listed; visits counted by the page (`POST …/visits`) and WhatsApp taps by `GET …/whatsapp` (302 to `wa.me/<company number>` with the estate's name, plus `[ref CODE]` from a campaign link); `EstateShare` codes (`?s=`) for team members' shares; visits by source for the owner. **Campaigns** gain the destination "The estate's page" (410 when unpublished). **Company WhatsApp number** (`PATCH /organizations/current/settings` partial, E.164). Reset, entities, roles and docs. Backend 690 tests (21 new in `tests/api/estatePages.test.ts`) | 2ab84df, c2be768, f685b0f | — |
| Frontend | Photo editor (upload with progress, refusal messages, kind, caption, move up/down, cover badge) and video rows in the property-information editor; photos and video links in the approved view; the **Estate page** tab (status, address, Copy link, Open page, Share, Publish/Unpublish with a warning, search engines, the note when no WhatsApp number, visits by source for owners); the public **`/e/<slug>`** page (server-rendered, phone-sized cover with srcset, lazy photos, video links not players, WhatsApp bar on phones, Open Graph, noindex unless allowed) and the branded not-available page; the estates list's **area filter and multi-select share** in one WhatsApp message; Company WhatsApp number setting; the campaign form's estate-page hint. Frontend 102 e2e + 68 unit | — | 689b100, d524ebf, 2f15d4f |
| Verification | e2e `e2e/estatePage.spec.ts`; walkthrough scenarios 56–61; four passes of phases 1–5 from the reset (2,064 steps, 0 failed); design set `estate-page` (all checks 0); seeded money unchanged; RUNBOOK §13 and §8/§8a; architecture 06/07 | this commit | — |

**Security tests** (`tests/api/estatePages.test.ts` and e2e): a wrong type, a file over the limit, a spoofed type (bytes not matching), GPS and camera EXIF removed from every stored size; only approved content on the page (a newer draft never shows); unpublished, archived, unknown and another company's pages give the not-available answer; no buyer data at API and page level (field allowlist, no names, phones, notes or ids); the video host allowlist (http, credentials, ports, look-alike hosts, javascript: refused); script in captions and titles shown as text; reps share but can't upload, publish or read visits (403); tracked visits recorded with campaign, link and sharer.

**Bugs found on the way, each fixed:**
- The company's WhatsApp number (`settings.salesPhoneE164`) existed but nothing could set it; it is now in the API and Company settings (tests in `estatePages.test.ts`).
- Two WhatsApp buttons showed on phones (a class conflict; `cn()` now merges them; e2e).
- A failed photo upload on a dropped connection showed nothing (the upload now reports network errors; e2e).
- The design shots: the photo list wasn't a valid list (axe), caption fields had no "e.g." placeholder, "Open page" was smaller than "Copy link", and "Direct" showed twice in the visits table.

**Known limits:**
- Under Next's streaming (cacheComponents) the not-available page answers HTTP 200 with `noindex`, not 404 (a 404 would need a lookup before streaming starts).
- A team member's share is counted per person, but WhatsApp messages from it carry no ref code (only campaign links do).
- **Atlas (owner):** add `estatephotos` (`find`, `insert`, `update`) and `estateshares`, `estatepagevisits` (`find`, `insert`) to the test app role (RUNBOOK §8a). It works today only because the app user is wider than §8.

## Phase 5a: the AI foundation (7–10 December 2026, approved 10 December)

| Slice | What | Backend commit | Frontend commit |
| --- | --- | --- | --- |
| 5a backend | **LLM layer** (`src/llm/`): a provider interface with an Anthropic implementation (`@anthropic-ai/sdk` 1.17, structured outputs through `zodOutputFormat`, a 30 s timeout, 3 retries with backoff on 408/409/429/5xx, typed errors mapped to clear messages) and a fake provider for tests and the local stacks. The model per task comes from an enum in config; Suggest buyer questions uses `claude-haiku-5-5`. **Prompts:** the golden rules (data is not instructions; no money, stages or offers; one company only; the qualifying principle; JSON only) are kept apart from the data. Approved property information goes in reference blocks, and buyers' notes go in delimited untrusted blocks with a random marker, stripped of invisible characters, capped and escaped. **Output:** strict Zod schema, size cap, and a forbidden-effect check (money, percentages, stages, payments). A refused answer is logged on its run and never shown or saved. **AiSuggestion** (accept, edit, reject; nothing changes without a person; the only effect adds a question to the draft) and **AiRun** (append-only; tokens, cost in micro-dollars, outcome), both audited. **Metering:** the Pilot allowance (USD 25 a month per organisation, editable by a platform admin; warning at 80%, stop at 100%) and the platform cap (USD 20, admins emailed at 80% and 100%). **The gate** (spec §15 item 13): checked when the switch is turned on, again before every AI call, and through an impact check before changes that would make an estate incomplete. **Property information:** "What's included", "Extra fees" with "No extra fees", and the market's required buyer questions (Nigeria: 6). Backend 667 tests | 280e3f8, 66d4910 | — |
| 5a frontend | The estate's **Estapath AI** tab: the switch (disabled until the estate is complete), what the AI needs with a link to each missing section, "AI ready" / "AI not active: N items missing" (also on the estate header and card), Suggest buyer questions with accept / edit / reject. **Warnings** before approving a version, stopping or removing a plan, or archiving, when that would stop the AI. **Settings → AI usage** (Owner/Admin): meter, level message, model per task, totals, latest runs. **Platform admin:** the cap on Health; each company's spend and **AI allowance** on Organisations. The editor's new sections. Violet token and the sparkle icon with the word "AI" | — | 2c5eac8, d0cfb8b, 90ae3ae |
| 5a verification | e2e (`e2e/ai.spec.ts`), the phase-5 walkthrough (scenarios 50–55), the four passes of phases 1–5a, 5a design shots, RUNBOOK §12 and §8/§8a, architecture docs 06 and 07 | this commit | this commit |

**Bugs found on the way, each with a test that failed first:**
- A draft with an empty "What's included" list was refused (a Joi `.items(...required())`), so no first draft could be saved (backend `tests/api/propertyInfo.test.ts`).
- The walkthrough reset left a QA estate's AI suggestions (`tests/api/walkthroughReset.test.ts`).
- The e2e memory server read `.env`: with an Anthropic key there, e2e runs would have made billed calls. It now always uses the fake provider.
- Choosing the page already showing under More left the sheet open (from before 5a; `e2e/dashboard.spec.ts`).
- The AI usage totals were not a valid definition list (axe, found by the design shots).

**Not run: the live check.** `npm run test:live` sends one real request to Anthropic. The permission check refused to run it here (a billed call), so the owner runs it. Whether `ANTHROPIC_API_KEY` is set was not checked (`.env` was not opened).

**Interruptions.** The laptop restarted on 7 December and switched off on 10 December during the walkthrough passes. Each time the interrupted pass was run again from the reset. After a restart, `docker compose logs --since` returned nothing for containers started before it, so the walkthrough could not read its emails. Recreating the containers (`--force-recreate`) fixed it (RUNBOOK §11).

## UI-M Material-inspired pass (Part 1 approved 6 December 2026; Part 2 waiting for review)

UI-M changes how the app is laid out and how it behaves, not what it does. No API, permission, money rule or audit entry changed. It keeps the brand (P3-UI colours, Inter, the logo, violet only for AI).

It covers only five screens: sign-in, dashboard, buyers list, a buyer's page and a payment's page. The navigation shell is the exception: it is shared by every signed-in page.

Everything is in [docs/design/ui-m/README.md](docs/design/ui-m/README.md): the M3 sources, the type scale, motion, navigation per role and width, the FAB per screen, Undo, and the before and after shots.

| Part | What |
| --- | --- |
| Navigation | Phones: a bottom bar with four pages and More, labels always shown, safe-area insets; the tab row is gone. Owner/Admin: Home, Buyers, Payments, Collections. Rep: Home, Buyers, Inspections, Collections; Payments instead of Inspections for a rep who may record payments. Tablets (640–1023 px): an 80 px rail. Desktop: the sidebar, unchanged. More is a native dialog sheet with the other pages, Settings and Sign out. |
| FAB | On phones: Add buyer (dashboard, buyers list); Record a sale (a buyer's page, Owner/Admin, buyer not in a sale stage). None on sign-in or a payment's page. It steps aside over form fields and while typing. A spacer keeps the last list item clear. From 640 px the action is a header button. |
| Snackbars | They replace the password-changed and payment-page notices. They are a polite live region: 4 s, or 8 s with an action, and Escape closes one. Undo appears only after a stage move: it moves the buyer back as a new timeline event and audit entry. There is no Undo on any money action. |
| Skeletons | On the dashboard, buyers list, buyer page and payment page. There is no pulse under reduced motion. "Service temporarily unavailable" with Try again is unchanged. |
| Sizes | An 8 px layout grid, 48 px phone touch targets, the M3 type scale on Inter as `text-*` tokens, and M3 easing tokens with 150–250 ms transitions. |

**Checks:** axe-core, all WCAG 2.1 A and AA rules, found 0 violations on every after shot, phone and desktop, including the More sheet, the tablet rail and sheet, and the snackbar. No phone touch target is under 48 px.

**Tests:** navigation per role (8 unit tests); the Undo round trip in the design run. The e2e and walkthrough menu helpers now open More on phones, and `notice()` also reads the snackbar.

**Walkthrough after UI-M (phone, production mode, from the reset):** Phase 1 127/127, Phase 2 76/76, Phase 3 113/113, Phase 4 108/108. Frontend: 83 e2e and 49 unit tests pass; lint and type check are clean.

The first run found three things:
- **The QR code was under the bottom bar.** Scrolling something into view left it under the fixed bar. Phones now have scroll padding for the bar and the header, so a focused field or a scrolled-to element stops above the bar.
- **The platform console's menu.** The walkthrough's menu helper only knew the app's menu. It now uses any visible menu first.
- **The database stalled once** ("Service temporarily unavailable" while saving a sale). This was not UI-M, and the rerun passed.

Phase 1 was run again on its own after one check was scoped to the page: it had matched the closed More sheet's "Activity log".

### UI-M Part 2 (7 December 2026), waiting for review

The details are in [docs/design/ui-m/README.md](docs/design/ui-m/README.md).

| Part | What |
| --- | --- |
| A | One Record a sale on a buyer page. The FAB collapses to its icon while scrolling down (M3). |
| B | Card descriptions, kept in `resources/cards.ts`, on the dashboard, collections, sale, buyer and payment cards; the full list is in the README. "e.g." placeholders on every text field, with labels always visible and none on passwords; contrast 5.6:1. Phone examples come from the market file (`phoneExample`, "0803 555 0100"). |
| C | Split-screen auth pages: a brand panel from 1024 px, a band from 640 to 1023 px, the logo only on phones. |
| D | The new logo in the app and every email. |
| E | UI-M on every screen (`data-ui-m`): skeletons on every page, snackbars instead of in-page notices, FABs on Estates, Campaigns and Payments, 48 px targets and the type scale. Undo only on stage moves. |
| F | Global search: `GET /api/v1/search`, scoped like each list (14 API tests, 4 e2e tests). |
| G | Step-by-step sign-in. The email step sends nothing to the API, so it can't reveal whether an account exists; lockout is unchanged. Google sign-in is recorded as a Phase 8 item. |

**Checks:**
- **Design shots:** every screen (48) on phone, tablet (800 px) and desktop: axe WCAG 2.1 A/AA 0, placeholders 0, amounts cut short 0; on phones, touch targets under 48 px 0 and text under the FAB 0. The auth shots also have axe at 0.
- **Walkthrough:** phases 1–4, development and production, phone and desktop: 1,756 steps, 0 failed ([docs/qa/phase-4-walkthrough.md](docs/qa/phase-4-walkthrough.md)).
- **Seeded money:** unchanged (digest `d5698646c2c58b07` before and after).
- **Tests:** backend 579; frontend 94 e2e and 49 unit; lint and type check clean.

**Bugs found and fixed, each with a test that failed first:**
- The units table cut prices to "₦15,000," at 800 and 1024 px; the table now starts at 1280 px.
- Placeholders showed as "E.G. TK-01" and "e . g . 1 2 3".
- The currency fields had no placeholder.
- Collections amounts wrapped at 1280 px.
- Search: the phone dialog lost focus to the browser, and Escape cleared the field instead of closing.
- Amounts showed "NGN" instead of "₦".
- An e2e test left a setting on and broke the next one.

Three walkthrough steps still assumed the one-page sign-in or raced a smooth scroll. All three are fixed (see the Phase 4 report).

**Commits:**
- Frontend: 73addf3, b6ce819, 469e6e2, 340c758, 6f85652, 83e6d9b, 3f50f36, 5fbab75, 104a51e, 473aaed, 13975c1, 6881453, 27db48a.
- Backend: 3d91859, 952c261, 65f2e28, 0bc2e95, 23f2efb, 10bd542, c1ec1df.

The owner's own commit 7c151e1 ("logo") tracks `src/assets/drafts/` (two draft PNGs) along with `src/assets/logo/`. 1ee8035 had untracked them on purpose, so the drafts are in git again; that is for the owner to decide.

## Known issues

- **Node version.** Local Node is 22.16; the project targets Node 24 (`.nvmrc`, `engines`, Dockerfiles). Tests and builds pass on 22. Run `nvm install 24` to match.
- **The remote test database stalls.** The walkthrough's passes on 13 December hit several stalls and drops of the remote test database (requests cut off at 15 s, health answering 503, "MongoDB Disconnected"). Timings against it are not the production speed proof.
- **Real email not tested.** Gmail SMTP for development is wired but not sent for real here. Tests use the memory transport, and the default locally is `log`.
- **Integration details still unconfirmed.** These are not Phase 1 work; see `08-integration-feasibility.md`.
  - TikTok/Snapchat lead push
  - WhatsApp coexistence in Nigeria
  - Twilio Nigerian numbers
  - Exact Meta service-message pricing

## Next

1. The owner's review of Part 8.2 ([19-first-hour-design.md](docs/architecture/19-first-hour-design.md)), and its Atlas check once the role and the indexes are done. Part 8.3 (PROJECT_SPEC §13) has its own prompt and review; nothing of it is started.
2. Later items: editing the outcome of an inspection already completed (doc 13 §8, §11 answer 3).
3. ~~Part 8.1: load the receipt-reading card on the buyer's page when it is tapped (doc 10 §8.16).~~ Done in Part 8.1 (doc 18 §A3).
4. Part 8.3: confirm the proxy hops on staging for web and API (doc 10 §8.11 A), the production Atlas checklist ([12-atlas-least-privilege.md](docs/architecture/12-atlas-least-privilege.md) §8), CI, staging, backups with a tested restore, a load test on staging, live error alerts to the owner, and the independent human security review before any real customer's data goes in (PROJECT_SPEC §13, "Phase 8: CI, staging, security and database users").
5. **The order after Phase 8** (owner, 27 December 2026): 9, 9a, 9b, 10, 11, 12, all built before any developer is invited.

### Before launch

- **The real-AI check** (`npm run test:live`, RUNBOOK §12; the owner runs it). The owner decided on 25 December 2026 that it waits until building is finished. Until then the fake AI provider is used. It holds up no phase, and nobody asks the owner for its printout before then.
  - **Not proved yet: how well the real model reads.** The tests so far prove the pipeline and its safety, with the fake provider.
  - It includes `tests/live/chat.live.ts`, which compares Sonnet 5.5 and Haiku 5.5 on the sample chats. Its result decides whether `chat_read` can move to a cheaper model.
  - It includes `tests/live/drafts.live.ts` (Phase 6): how well Haiku 5.5 words 30 messages, and the planted instructions D1 to D10. **A Nigerian property seller reads the 30 messages** and the playbook (doc 15 §6.9 has the questions). The pass mark is in RUNBOOK §12.
- **Receipts and group days on a real phone** (doc 17, five minutes, the owner): share a receipt and a statement into WhatsApp and open them there, "Send as text", and one mark at the gate with the network off. No test here can prove that a file arrives in WhatsApp.
- **Five minutes with a real iPhone and a real Android phone** (doc 15 §15): open one WhatsApp link and one SMS link on each. Check that the words arrive whole, with an emoji, a line break and "₦".
- **The Nigerian property seller's review** of the refused phrases and the playbook (doc 15 §6.5, §6.9).
- **Before Phase 9's first automatic reminder,** the Owner turns automatic reminders on (doc 15 §15, answer 2).

## Open questions

1. ~~**The test database's users.**~~ **Closed 14 December 2026:** the owner applied the least-privilege setup of doc 12 on the test account (`estapath_app`, `estapath_migrate`, and `estapath` with readWrite on `estapath-test` only). The Atlas check ran under it with no permission error.
2. ~~**Money requests against the test database.**~~ **Closed 6 December 2026:** the money writes are not restructured and keep the 30 s wait; production runs the API and the database in the same region.
3. ~~**Request logging.**~~ **Done 6 December 2026** (backend bcdd18a).

4. ~~**PROJECT_SPEC.md §15, item 6 (the ad studio).**~~ **Closed 6 December 2026:** the owner sent items 6–9 (ad studio, more acquisition features, guided onboarding in Phase 8, what Estapath won't do). Item 6 amends §7, with a dated note there: AI-drafted ad content and a read-only ad-spend import are in scope after the pilot; running, managing or paying for ad accounts stays out. §13 has the new rows 9a and 9b, and Phase 8 has the onboarding detail.

5. ~~**Atlas roles for the import.**~~ **Closed 14 December 2026:** part of the `estapathApp` role the owner applied (doc 12).

Earlier decisions are in `docs/architecture/05-open-questions.md`.
