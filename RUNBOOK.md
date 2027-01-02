**File: `RUNBOOK.md`**

# RUNBOOK

How to run, test, seed and operate Estapath. The backend repo (`estapath-backend`) holds this file and the shared docs; the frontend repo (`estapath-frontend`) is a sibling folder.

## 1. Repositories

```
<any folder>/
  estapath-backend/    API, worker, docker-compose.yml, PROJECT_SPEC.md, PROGRESS.md, RUNBOOK.md, docs/
  estapath-frontend/   Next.js web app (its own git repo)
```

The parent folder is not a repository and nothing depends on it. `docker compose` finds the frontend through `FRONTEND_PATH` (default `../estapath-frontend`).

## 2. First-time setup

1. Node 24 LTS (`.nvmrc` in both repos): `nvm use`.
2. Backend: `cd estapath-backend && npm ci && cp .env.example .env`.
3. In `.env`, set `JWT_SECRET`, `JWT_SECRET_PLATFORM_ADMIN` and `HASH_SECRET` to three different values from `openssl rand -base64 48`. To get demo accounts, also set `SEED_PASSWORD`.
4. Frontend: `cd ../estapath-frontend && npm ci && cp .env.example .env.local`.

Secrets live only in `.env` / `.env.local`, which git ignores. Never commit them, and never copy secrets from other projects.

**Claude Code can't open `.env` (27 December 2026).** Each repo's `.claude/settings.json` denies reading and editing `.env` and every `.env.…` file, in any folder, except `.env.example`. The rules follow [Claude Code's permissions page](https://code.claude.com/docs/en/permissions). Git tracks that one file and ignores the rest of `.claude/`, `settings.local.json` included.
- **It was proved on dummy files** in a throwaway folder with the same settings, in a new session (version 2.1.358): `.env`, `.env.local`, `.env.production`, `sub/deep/.env` and `sub/.env.staging.local` could not be read, `sub/.env` could not be written, and `cat .env` was refused. Both `.env.example` files opened normally.
- **What it doesn't stop:** a script or program that opens the file by itself. In the same test, a two-line Python script printed the dummy `.env`. So do `npm run dev`, Docker Compose and anything else that loads it, and a search that never names it (`grep -r word .`). It is a guard against opening the file by mistake, not a lock. Never print what those programs load.
- **It counts only when Claude is started in that repo's folder.** Claude Code reads the shared settings from the folder the session starts in. Started in the folder above both repos, it reads neither file: in the same test, a dummy `repo/.env` opened. Start it inside a repo, or put the same rules in your own `~/.claude/settings.json`, which apply everywhere.

## 3. Run everything with Docker

```bash
cd estapath-backend
docker compose up --build        # or: make up
```

| Service | URL | Notes |
| --- | --- | --- |
| web | http://localhost:3000 | built from `FRONTEND_PATH` |
| api | http://localhost:4000/api/v1/health | indexes are synced and demo data seeded on start |
| worker | (no port) | no queues in Phase 1; starts and waits |

MongoDB and Redis are hosted, not containers. The API and worker use `MONGODB_URI` (a MongoDB Atlas test cluster, database `estapath-test`) and `REDIS_URL` (Redis Cloud, https://cloud.redis.io) from `.env`. Atlas must allow your IP address (Network Access). Use a test database, not production: start-up syncs indexes, which drops indexes no schema declares, and seeds demo data when `SEED_PASSWORD` is set.

Stop with `docker compose down`.

### Production mode

The same stack with `NODE_ENV=production`: the production build, Secure cookies, the production start-up checks, `autoIndex` off (indexes are synced before the API starts), JSON logs, and `SEED_PASSWORD` and `ENABLE_TEST_OUTBOX` refused. It uses the same ports, so stop the development stack first:

```bash
docker compose down
docker compose --profile production up --build -d --wait api-production worker-production web-production proxy-production
```

Demo accounts come from `seed-test-accounts`, a one-off development-mode container that seeds the test database and exits before the production API starts; the production API itself never gets `SEED_PASSWORD`. Emails are logged (`MAIL_TRANSPORT=log`) so the walkthrough can read codes; production start-up refuses that transport unless `APP_URL` and `API_URL` are both on localhost. In production mode the API doesn't start without both (19 §D7); Compose gives them. HSTS is sent only over HTTPS, so this mode can't pin your browser to HTTPS for localhost.

Stop it with `docker compose --profile production down`.

### Walkthrough runs

Each phase's walkthrough (`npm run walkthrough` in estapath-frontend) runs on this stack. Every scenario comes from one machine, so raise the per-IP limits for the run with shell variables (`.env` is not changed):

```bash
AUTH_RATE_LIMIT_PER_15_MINUTES=5000 RATE_LIMIT_PER_MINUTE=5000 docker compose up --build -d --wait
# production mode: the same variables, then the production command above, then
# WALKTHROUGH_MODE=production npm run walkthrough
```

`npm run walkthrough` runs each phase in its own Playwright process, in order (`e2e/walkthrough/run.mjs`); extra arguments pass through, e.g. `npm run walkthrough -- --project=phone`. A whole run takes about 40 minutes in development mode and an hour in production mode against the us-east-1 test database. Run nothing else against the stack meanwhile.

#### The local test database and how a phase is verified (14 December 2026)

Every Docker-stack, walkthrough and design-shot run uses **the local test database**. Only one short check per phase uses Atlas.

**The local test database** (`docker-compose.localdb.yml`, committed, no secrets):
- MongoDB 8.0 as a single-node replica set (transactions need one), database `estapath-test`.
- Published on `127.0.0.1:27018` only, with no password, so nothing outside this machine can reach it.
- Data in the named volume `estapath-test-db`. `down` keeps the data; `down -v` empties it, and the seed fills it again on the next `up`.
- The override points every service of both stacks at it. `.env` is not changed, and its `MONGODB_URI` stays the Atlas test account.
- **Docker Desktop's Linux kernel must be 7.0.14 or newer.** MongoDB 8 refuses to start on kernels 6.19 to 7.0.13 because of a known crash bug (SERVER-125742). Check with `docker run --rm alpine uname -r`, and update Docker Desktop if it is older.

```bash
# development mode
AUTH_RATE_LIMIT_PER_15_MINUTES=5000 RATE_LIMIT_PER_MINUTE=5000 \
  docker compose -f docker-compose.yml -f docker-compose.localdb.yml up --build -d --wait
# production mode (stop the development stack first; same ports)
AUTH_RATE_LIMIT_PER_15_MINUTES=5000 RATE_LIMIT_PER_MINUTE=5000 \
  docker compose -f docker-compose.yml -f docker-compose.localdb.yml --profile production up --build -d --wait api-production worker-production web-production proxy-production

# the walkthrough (in estapath-frontend): the reset gets the local database for this run only
WALKTHROUGH_RESET_MONGODB_URI="mongodb://127.0.0.1:27018/estapath-test?directConnection=true" npm run walkthrough
```

**Verifying a phase:**
1. **Free disk first.** Before every run, `df -h /` must show at least 10 GB free. If it doesn't, stop and free space first.
2. **Seeded-money snapshot before.** In estapath-backend, with the same variable for the database being checked:

   ```bash
   WALKTHROUGH_RESET_MONGODB_URI=… npm run walkthrough:money-snapshot
   ```

   It is read-only: counts and digests of the seeded money, with the same guards as the reset. Record ids are in the digest, so the local database and Atlas each have their own.
3. **Three full passes on the local database** with zero failures:
   - production mode, phone on slow 3G;
   - production mode, desktop;
   - development mode, desktop.

   Development mode on a phone was dropped on 27 December 2026 (the owner), to save about an hour a run. Reports up to Phase 6 have four passes.

   Each pass starts from the reset. No failure is accepted.

   **Don't let a pass run across midnight in Lagos.** The scripts make sales dated "today", with a deposit due the same day; after midnight that deposit is a day late, and the app rightly says so. On 28 December 2026 step 46.4 failed this way at 00:00:13. The three passes take about two hours in all.
4. **A short Atlas check, 20 to 30 minutes.**
   - **Setup:** production mode, phone, the normal stack (`docker compose --profile production …` without the override, so `.env`'s Atlas users are used), from the reset with the Atlas reset user, and `DB_PRIVILEGE_CHECK=true`.
   - **It covers:** sign-in, add a buyer, a sale, recording and confirming a payment, a receipt read (5c), a small import, AI suggestions (fake provider), and the public estate page.
   - **Permissions:** the start-up log must have no `Database privileges:` line. Any *not authorized* error is reported with its collection and action.
   - **Rule B applies only here.** A step that fails only because the distant Atlas database answered too slowly may be accepted, written down with its timing and reason. Nothing else may fail.
   - **Design C on Atlas.** A web-server read that takes over 3 s falls back to the browser (doc 10 §8.6), so a "one read per view" step can count a read twice. It counts under rule B only when the web server's log has `fallback - reason: [timeout]` for that screen at that time (`docker compose logs web-production | grep "server data"`). Save the lines before the stack is recreated: switching back to the local database recreates the containers and their logs go with them. On 24 December a sale's payments read took 2.1–3.0 s on Atlas.
5. **Seeded-money snapshot after**, on both databases. Each must equal its own *before*.

#### Starting from the same data: `npm run walkthrough:reset` (P3-FIX)

`npm run walkthrough` first runs `npm run walkthrough:reset` in estapath-backend, so every run starts from the same data. You can also run it on its own from estapath-backend:

```bash
npm run walkthrough:reset
```

What it does:

1. **Refuses** unless `WALKTHROUGH_RESET_MONGODB_URI` is set (its own database user `estapath`, §8a; never `MONGODB_URI`), the database is exactly `estapath-test` and `NODE_ENV` is not `production`. It prints why and stops, and `npm run walkthrough` stops with it. It never runs anywhere else.
2. **Removes walkthrough and end-to-end records** from the two seeded demo companies (Demo Estates Ltd and Second Homes Ltd, created by the seed), and nothing from any other company. Walkthroughs, design shots and e2e runs name everything they create so it can be found:
   - buyers, campaigns and estates named `QA …`;
   - people and invitations with `qa+…@example.com` emails;
   - support-access grants whose reason starts `QA …`;
   - two markers used before P3-FIX, still cleared: buyers named `<img src=x onerror=alert(1)> …` (the Phase 3 script-name check) and the design shots' `design+…@example.com` invitations with `Design review …` grants.

   - Phase 4: sales for a QA buyer or on a QA estate's unit, and payments ever matched to a QA buyer or sale, recorded by a QA person, or with a `QA …` sender name or reference. The seed's payments (references `SEED-…`) are never removed.
   - Phase 4 receipts: every receipt in the demo companies that no remaining payment carries (a QA payment's receipt, or one uploaded and never used), the record and the file in `.data/uploads` both. Receipts on the seed's payments stay.
   - Phase 8.1: buyers whose personal details were removed (they have no "QA …" name left), with the removal's own record. One who has a seeded payment is left alone.
   - 10 December: a QA estate's photos (the record and every size's file in `.data/uploads`), and the estate-page shares and visits of QA estates or made by QA people.

   With them goes everything that hangs off them: a buyer's timeline, contacts, campaign touches and inspections; a campaign's tracked links and clicks; an estate's units, payment plans and property information; the people's sessions; a sale's schedule, instalments and cached figures; a payment's events, ledger lines, cached state and sender details; and the audit entries about any of these records. A unit a QA sale sold is available again. If a QA payment was recorded on a seeded sale, the seeded sale's cached figures are rebuilt from its remaining ledger lines, so they are exactly what they were before. **Seeded records are never removed**: anything whose key is in the seed data (the seed's emails, estate names, campaign codes and buyer phone numbers) is kept even if it was renamed `QA …`. Everything else stays as it is, including the Activity log's sign-in and export entries.
3. **Reruns the idempotent seed** (§5), which adds back anything seeded that is missing.

**Files on the production stack (Phase 8.1).** They are in the store on this computer, not in `.data/uploads`. `WALKTHROUGH_MODE=production npm run walkthrough` gives the reset that store by itself. A reset run on its own against the production stack still removes the records, but leaves their files in the store.

**The rule for every walkthrough, end-to-end test and design shot (Phase 4).** The reset can only undo QA records, so:
- **They may read** seeded sales and payments.
- **They never change one:** never record a payment on, confirm, reject, reverse, refund, re-match or re-allocate a seeded sale or payment, and never change or cancel a seeded sale.
- **Every money scenario creates its own** QA buyer, sale and payments.

It prints what it removed, by kind. Phase 1's sign-ups create their own `QA …` companies; those are other companies, so they stay.

**Partial runs never overwrite a full pass (24 December).** `npm run walkthrough`, with at most a `--project`, is a full run: it writes `walkthrough-results/` and the report, and first removes the results an earlier run left for the same projects. Any narrower run (a `--grep`, one file or line, or Playwright run directly) writes to `walkthrough-results/partial/` and writes no report, so a full pass's results are never replaced by part of one.

**Which screenshots are committed (24 December 2026).** From now on, commit only:
- the screenshots of the **final** pass of each phase's verification (the run the report counts);
- the design shots (`npm run design:shots`) of the final build.

Screenshots of earlier passes, reruns, partial runs, Atlas checks and debugging stay out of git. On 24 December the backend's history was 549.5 MiB (`git count-objects -vH`), with `docs/design` at 215 MB and `docs/qa` at 56 MB, nearly all of it images. Before staging, `git status docs/qa docs/design` should list only the final pass's and the design shots' files.

**Images are WebP (25 December 2026, closing correction 2.4).** From now on every committed screenshot and design shot is WebP at quality 80 (text stays readable): the walkthrough and the design shots convert Playwright's PNG with `sharp` before saving (`e2e/shotFile.ts`; the logo set stays PNG, being pixel-exact icons). Commit only:
- the new final pass's screenshots;
- the design shots of the screens that changed (not the whole set again).

**Only what is new or changed (26 December 2026).** The 5d final fixes added 24 MB of pictures. From now on, commit walkthrough screenshots only for scenarios that are **new or changed in that phase**, from the final production passes (phone and desktop).
- Every scenario still runs in every pass and is still counted.
- The report says which commit holds the older pictures.
- Never delete a screenshot that a current report links to.

Earlier PNGs stay where they are: history is never rewritten, and deleting them now would not make the repository smaller. The exception is a PNG beside a newer WebP of the same name, which shows an old screen: remove it (`git rm`), as was done for 40 in `docs/design/5d` on 26 December 2026. When a report links an image, link the `.webp`. Write in the report the size the commit adds (`git diff --cached --stat` and the files' total).

## 4. Run without Docker

**API on an in-memory database with demo data.** This is also what the frontend's Playwright tests use.

```bash
npm run dev:memory     # API on :4000, emails kept in memory, demo accounts seeded
```

**API against your own MongoDB replica set.** Set `MONGODB_URI` in `.env`, then:

```bash
npm run db:sync-indexes && npm run seed && npm run dev
npm run dev:worker     # optional in Phase 1
```

**Web app:**

```bash
cd ../estapath-frontend && npm run dev
```

MongoDB must be a replica set, because the code uses transactions. The API refuses to start against a standalone server.

## 5. Demo accounts (seed)

`npm run seed` creates the accounts below. Seeding only runs when `SEED_PASSWORD` is set, every account uses that password, and running it again is safe.

| Email | Role | Organisation |
| --- | --- | --- |
| owner@example.com | Owner/Admin | Demo Estates Ltd |
| rep1@example.com | Sales rep (can record payments) | Demo Estates Ltd |
| rep2@example.com | Sales rep | Demo Estates Ltd |
| owner2@example.com | Owner/Admin | Second Homes Ltd |
| admin@example.com | Platform super admin | (sign in at /platform-admin/login) |
| support@example.com | Platform support | (sign in at /platform-admin/login) |

**Demo estates (Phase 2).** Demo Estates Ltd also gets three estates, created by owner@example.com. Each is skipped if an estate with its name already exists, so seeding an existing database adds only what's missing.

| Estate | Units | Payment plans | Property information |
| --- | --- | --- | --- |
| Palm Grove Estate (Eleko, Ibeju-Lekki, Lagos) | 18 plots (A-1 to A-12, 500 sqm; B-1 to B-6, 648 sqm; A-9 to A-12, B-5 and B-6 are added by the Phase 4 seed for its sales) | Outright, 12 months, 24 months | Version 1 approved |
| Cedar Court (Lugbe, Abuja) | 6 terraced houses (T-1 to T-6) | 18 months | Version 1 approved |
| Riverside Gardens (Ofada, Mowe, Ogun) | 3 plots (R-1 to R-3) | none | Draft only: the AI sees nothing for it |

Second Homes Ltd has no estates, so isolation can be seen.

**Demo campaigns and buyers (Phase 3, spec §11).** Demo Estates Ltd also gets three campaigns, each with one tracked link, and 20 buyers with their history (created, stage moves, notes, an answered call, inspections and their outcomes, campaign touches). A campaign whose code exists and a buyer whose number exists are skipped. Dates are counted from the day the seed runs, so "tomorrow" in the seed drifts on an old database.

| Campaign | Code | Sends to | Link |
| --- | --- | --- | --- |
| TikTok December (Palm Grove) | TK-01 | WhatsApp, with a message | TikTok bio link |
| Instagram Lekki reels (Palm Grove) | IG-01 | WhatsApp | Reel caption link |
| Cedar Court flyers | FB-01 | WhatsApp, with a message | Flyer QR code |

| Stage | Buyers | Who |
| --- | --- | --- |
| Enquiry | 4 | Amaka Nwosu, Ibrahim Sani (unassigned), Chukwuemeka Obi (rep1), Folake Adeyemi (rep2) |
| Contacted | 3 | Kemi Oladipo (rep1), Bisi Akande (rep2), Tolu Ogunleye (unassigned) |
| Qualified | 3 | Zainab Bello, Ngozi Umeh (rep1), Oluwaseun Ajayi (rep2) |
| Inspection scheduled | 3 | Yusuf Abdullahi (rep1, tomorrow), Funmi Coker (rep2, in 3 days), Chinedu Okeke (rep2, video tour today; lives in the UK) |
| Inspection completed | 2 | Halima Musa (rep1), Segun Afolabi (rep2), each with an outcome |
| Negotiation | 3 | Ifeoma Nnaji, Uche Madu (rep1), Damilola Fashola (rep2) |
| Lost | 2 | Tunji Bakare (rep1, no-show then bought elsewhere), Aisha Lawal (rep2, price) |

Numbers are 0806 410 0001 to 0806 410 0020. Several next actions are overdue on purpose.

**Demo sales and payments (Phase 4, spec §11).** Demo Estates Ltd also gets seven buyers with money (0806 410 0021 to 0806 410 0027) and one unmatched payment, on Palm Grove's 12-month plan (30% deposit on the sale date, then 12 equal monthly instalments) unless noted. Every payment reference starts `SEED-`, so the walkthrough reset never removes one. A case is skipped when its first reference or its buyer already exists. Dates count from the day the seed runs. The figures are hand-calculated and checked in `tests/api/seed.test.ts`.

| Buyer (rep) | Plot | What happened | Result |
| --- | --- | --- | --- |
| Bola Adebayo (rep1) | A-9, ₦15,000,000 | Sold 20 days ago; deposit ₦4,500,000 confirmed; ₦875,000 rejected, then corrected to confirmed | Paid ₦5,375,000, balance ₦9,625,000, on track |
| Emeka Nwachukwu (rep1) | A-10, ₦15,000,000 | ₦5,000,000 confirmed; instalment 1 due in 5 days | Paid ₦5,000,000, balance ₦10,000,000; instalment 1 part paid (₦375,000 left) |
| Sola Martins (rep2) | A-11, ₦15,000,000 | Sold 3 months ago; deposit confirmed; ₦875,000 confirmed then reversed; ₦500,000 with a receipt waiting | Paid ₦4,500,000, balance ₦10,500,000, overdue ₦1,750,000 (not covered by the ₦500,000 waiting) |
| Kunle Adeyemi (unassigned) | A-12, ₦15,000,000 | ₦15,500,000 confirmed | Fully paid, ₦500,000 credit |
| Grace Okon (rep1) | B-5, ₦18,500,000 outright | Paid in full 40 days ago | Fully paid |
| Musa Danjuma (rep2) | B-6, ₦18,500,000 | Deposit ₦5,550,000 confirmed; sale cancelled (buyer Lost); deposit refunded in full (payout SEED-PAYOUT-1) | Cancelled, refunded ₦5,550,000; B-6 available again |
| Rita Ugo (rep1) | none | ₦1,000,000 matched to the buyer only and confirmed | ₦1,000,000 held on the buyer, Negotiation |
| (no buyer) | none | ₦250,000 from "J. Okoro" | Unmatched, waiting |

The results in the table are as of the day the seed runs. Later, instalments fall due and the figures move on: each month Sola Martins owes ₦875,000 more overdue, and Bola Adebayo's and Emeka Nwachukwu's first instalments fall due 10 and 5 days after the seed. The walkthrough reads the seeded dates instead of assuming the seed ran today. Walkthroughs and e2e tests never change these: every money scenario uses its own QA buyer, sale and payments.

Startup refuses `SEED_PASSWORD` and `ENABLE_TEST_OUTBOX` in production.

## 6. Tests

```bash
npm test               # unit + API tests on an in-memory replica set; Docker not needed
npm run typecheck
```

- **Three files run at a time** (`maxWorkers` in `vitest.config.mts`; no flag needed). More only makes them slower on an 8 GB machine, and some then miss their time limits.
- **If the in-memory MongoDB stops by itself**, the run prints "The in-memory MongoDB stopped by itself" with the free disk space, and keeps the server's whole log in `.data/mongod-crash/` (git-ignored). Read the last `"s":"E"` lines first. It stopped three times in December 2026 with "Too many open files": macOS allows one program 10,240, each test file makes its own database, and MongoDB kept every file open for 10 minutes. `tests/helpers/mongodLog.ts` now has it close files unused for 30 seconds.

- `tests/plugins`: tenant isolation (every Mongoose read and write path across two organisations), append-only, soft delete and the audit scope rule.
- `tests/utils`: transactions (rollback, retry, giving up with 409), market config, and the login dummy hash's cost.
- `tests/api`: sign-up, login and logout, refresh rotation, password reset, emailed-code attempt limits under concurrent guesses, team and roles, invitations, platform admin, support access, isolation over HTTP, seed logins for each role and the seeded estates; estates, units, payment plans and property information (Phase 2), with `tests/propertyInfo` for the AI read and the immutability hooks.
- `tests/ledger` (Phase 4): the nine worked examples of 04, one test each; the hand-calculated dataset (`fixtures/handCalculatedDataset.ts`, figures worked out by hand in its comments) today and as of past dates, plus rebuilding the caches; concurrency races with `Promise.all`; a failure halfway through every money operation; append-only and never-deleted models; schedule arithmetic; permissions and two-organisation isolation.
- `tests/static`: source rules. No `Model.collection.*` driver calls, no raw DB handles, and `process.env` only in `src/config/index.ts`.
- Security (P1-SEC): `tests/api/input.test.ts` (every route validates body, query and params; unknown keys and MongoDB operators are refused), `tests/api/throttle.test.ts` (per-email and per-IP limits), `tests/api/guesses.test.ts` (wrong emailed codes over a day, and what else the security review of Part 8.2 found), `tests/api/browserSecurity.test.ts` (CORS, cross-site writes, security headers, production cookies), `tests/utils/config.test.ts` (what production start-up refuses) and `tests/utils/email.test.ts` (emails escape what people type).

**Security checks** (results in `docs/qa/phase-1-security.md`):

```bash
npm audit                # in each repo; fix high and critical findings
npm run scan:secrets     # gitleaks over the repo's whole git history (brew install gitleaks)
```

**The web server's fault switch (doc 10 §8.11, test only).** Where the test outbox is on (`ENABLE_TEST_OUTBOX`, refused in production; the e2e run's in-memory API has it, the Docker stacks don't), `PUT /api/v1/test-support/server-faults` with `{ faults: [{ path, status | delayMs | drop, times }] }` makes the API fail, slow or drop the web server's own GETs (`User-Agent: estapath-web`) to that path (`*` at the end matches a prefix); `DELETE` clears it. The e2e tests use it (`setServerFaults` in `e2e/helpers.ts`) to make a screen fall back to the browser, so a test that holds or fails the browser's read still tests that read.

Frontend end-to-end tests: see `estapath-frontend/README.md`.

### Reading emails in development and tests

With `MAIL_TRANSPORT=log` (the default locally), emails are written to the API log. With `MAIL_TRANSPORT=memory` and `ENABLE_TEST_OUTBOX=true` (set by `npm run dev:memory`), `GET /api/v1/test-support/outbox?email=<address>` returns the latest email's code or link. To send real emails in development, use `MAIL_TRANSPORT=gmail` with `GMAIL_USER` and a Gmail app password.

## 7. Indexes and migrations

- **Indexes** are declared on the schemas. `npm run db:sync-indexes` builds them and drops ones no schema declares (`src/scripts/indexes.ts`, which the tests use too). Run it at every deploy; `autoIndex` is off in production. Docker Compose runs it on start. The script loads the models from `src/scripts/entities.ts`: **every new `entity.ts` must be imported there**, or production runs without its indexes (unique ones included). A source-rules test fails when one is missing (added in P3-S7, when the seven Phase 3 models were found missing).
- **What it says.** `All 160 declared indexes are in place: 4 built, 0 dropped.` The first number is counted from the schemas. Run again, it says `0 built, 0 dropped`. If an index is missing at the end, it names it and ends with an error; don't start the new version then.
- **"Doubled records".** A unique index can't be built over records that break it. The command then changes nothing, says which index and how many records, and ends with an error. Don't delete anything to get past it: find out first how they were doubled.
- **Until 1 January 2027 it left out five indexes of the timeline and still said "in sync"** (doc 18 §H). Any database synced before then needs it run again.
- **Data migrations** use migrate-mongo: `npm run db:migrate`, `npm run db:migrate:status`. Files live in `migrations/`. Apart from them, only the three files that `tests/static/sourceRules.test.ts` names may use driver calls (`Model.collection.*`).

## 8. Database users (production; correction 8)

Production uses two MongoDB users on the database `estapath`. The test Atlas account uses the same two roles on `estapath-test`, plus the walkthrough reset's user (§8a). **The full plan, the role per collection, the Atlas steps and the checklist are in `docs/architecture/12-atlas-least-privilege.md`** (14 December 2026). The role per collection is also in code, `src/config/appRole.ts`.

| User | Role | Variable |
| --- | --- | --- |
| `estapath_app` | custom `estapathApp`: per collection, `find` + `insert` on the 13 append-only collections; `+ update` on 19 never removed; `+ remove` only on the 8 the app removes from | `MONGODB_URI` (API, worker, demo seed) |
| `estapath_migrate` | custom `estapathMigrate`, database-wide: `find`, `insert`, `update`, `remove`, `listCollections`, `createCollection`, `collMod`, `listIndexes`, `createIndex`, `dropIndex` (no drops of collections or databases) | `MIGRATION_MONGODB_URI` (index sync, migrations) |

- `npm run db:print-roles -- estapath` prints both roles for Atlas, from the code's table. It reads nothing from `.env` and connects to nothing.
- **The reset's login is never set on a production server, not even empty.** The walkthrough reset's user and `WALKTHROUGH_RESET_MONGODB_URI` exist only for the test database (§8a). Production start-up refuses to run if `WALKTHROUGH_RESET_MONGODB_URI` is present at all, just as it refuses `SEED_PASSWORD`. The refusal names the variable, never its value. Remove the line from that server's environment and start again.
- **A phase that adds a collection** adds it to `APP_ROLE`: a test fails until it does. It then updates `estapathApp` in both Atlas projects.
- **Removing a buyer's details** (Part 8.1, doc 18 §E) runs as `estapath_app`, with no user of its own. It needs one right that user didn't have: `update` on `timelineevents` (18 §E7).
- **The start-up check** (`DB_PRIVILEGE_CHECK`, on outside production by default) logs a `Database privileges:` warning for each way the app user differs from the role:
  - remove on history;
  - an action the app needs but lacks;
  - an action beyond what the app needs.

  It names collections and actions only, and never stops the API.

### 8a. The test database on Atlas (`estapath-test`)

The test account has the same permissions as production (owner's decision, 14 December 2026), so the Atlas check tests them. Atlas manages users and roles in its web console, so the owner sets this up by hand. Nothing here is done by the code or by Claude.

Follow `docs/architecture/12-atlas-least-privilege.md` §5 (steps) and §6 (checklist). In short:

| User | Role | Goes in `.env` as |
| --- | --- | --- |
| `estapath_app` | custom `estapathApp` on `estapath-test` | `MONGODB_URI` |
| `estapath_migrate` | custom `estapathMigrate` on `estapath-test` | `MIGRATION_MONGODB_URI` |
| `estapath` | built-in `readWrite@estapath-test` only | `WALKTHROUGH_RESET_MONGODB_URI` |

Each user is restricted to the test cluster, and none has `readWriteAnyDatabase`. Network Access lists only your current IP address (no `0.0.0.0/0`). Docker containers reach Atlas through your machine's address. If your IP changes and the API can't reach Atlas (a timeout, §11), add the new address and delete the old one.

With `MIGRATION_MONGODB_URI` set, the API no longer builds indexes or collections itself (`autoIndex` and `autoCreate` are off). `docker compose up` runs the index sync as `estapath_migrate` before the API starts. Without Docker, run `npm run db:sync-indexes` once before `npm run dev`.

**The walkthrough reset's own user, `estapath`.** `npm run walkthrough:reset` (§3) removes the records that walkthroughs, design shots and end-to-end runs leave in the two demo companies:
- audit entries and timeline events;
- QA sales, payments and their ledger lines.

Those are append-only for the app, so the reset connects as a separate user.
- **It uses only its own variable.** The reset uses only `WALKTHROUGH_RESET_MONGODB_URI`. It refuses when the variable is empty or the same as `MONGODB_URI`, and it never falls back to the app user.
- **Its guards:**
  - the database must be exactly `estapath-test`;
  - `NODE_ENV` must not be `production`;
  - it touches only records marked QA in the demo companies.
- **It reruns the demo seed** with the same connection.
- **Nothing else uses this user.** `docker-compose.yml` never passes the variable to a container.

**Local runs** (Part B, 14 December 2026) use the local test database, which has no users (§6). Only the short Atlas check in a phase's verification uses Atlas.

**Proof once it is applied.** These run in the Atlas check:
1. `docker compose up --build -d --wait`.
2. `docker compose logs api | grep "Database privileges"` prints nothing.
3. Through the app user, `db.payments.deleteOne({})`, `db.sales.deleteOne({})` and `db.buyers.deleteOne({})` all fail with *not authorized*.

## 9. Health

- `GET /api/v1/health` returns database and Redis status (public, and used by the Docker health check).
- `GET /api/v1/platform-admin/health` returns the same, for signed-in platform admins.

### Background jobs (worker)

The worker (`npm run dev:worker`, or the `worker` service in Docker) runs one daily job in Phase 1: **removing unverified sign-ups**.

- It checks every hour. A Redis lock (`estapath:job:unverified-cleanup`, about 24 hours) lets one run through per day, however many workers run. Without Redis it runs once a day in that process.
- Each run removes accounts left unverified for 7 days. It also removes each one's organisation if nobody else is in it and it came from self sign-up. Audit events are kept, and each removal is written to the platform log ("Removed an unverified sign-up…").
- Separately, a new sign-up with the same email takes the place of an unverified one at once (since Part 8.2; before, after 24 hours). [19 §D9](docs/architecture/19-first-hour-design.md) says why.
- The same run also removes the passwords kept from sign-ups with an email that had an account already, after 7 days. They never open anything (19 §D9).
- The worker logs `Unverified clean-up: N removed, M failed` after each run. To run it again at once, delete the Redis key and restart the worker.
- The job only removes from `users`, `organizations`, `invitations` and `sessions`, which `estapath_app` can already do (§8). It needs no extra database rights.

## 10. Database region and speed (P2-FIX)

**Rule for production: the API server and the Atlas cluster run in the same cloud region, the one closest to Nigeria that has both, for example AWS `af-south-1` (Cape Town; Atlas calls it `AF_SOUTH_1`).** The worker runs there too.

Why: each request waits for its database round trips one after another. Between regions a round trip costs 100–300 ms; inside one region it costs 1–2 ms. The distance from a buyer's phone to the API adds only once per request.

| Measured 4–5 Dec 2026 (details in PROGRESS.md, P2-FIX) | Login | `GET /auth/me` |
| --- | --- | --- |
| API in Nigeria, `estapath-test` in AWS `us-east-1` (about 300 ms per round trip), before P2-FIX | 3.4–3.6 s | 1.3 s |
| Same, after P2-FIX (fewer round trips) | 0.9–1.1 s | 0.3 s |
| Database next to the API (the in-memory database, standing in for the same region), after P2-FIX | 0.28 s, almost all of it the bcrypt password check | 2 ms |

The development cluster `estapath-test` is in **AWS `us-east-1` (N. Virginia)**. That is fine for development; don't use that region for production unless the API runs there too.

### Check a cluster's region

1. **In Atlas:** open the project → **Database** (Clusters). The cluster card shows the provider and region, for example "AWS / N. Virginia (us-east-1)". **Edit Configuration → Cloud Provider & Region** shows the same.
2. **From the API's machine**, without printing the connection string (it reads `MONGODB_URI` from the container's environment):

   ```bash
   docker compose exec api node -e '
   const { MongoClient } = require("mongodb");
   (async () => {
     const client = await new MongoClient(process.env.MONGODB_URI).connect();
     const db = client.db();
     const { tags } = await db.admin().command({ hello: 1 });
     console.log("provider", tags.provider, "region", tags.region);
     const times = [];
     for (let i = 0; i < 5; i++) { const t = performance.now(); await db.command({ ping: 1 }); times.push(Math.round(performance.now() - t)); }
     console.log("round trip ms", times.join(", "));
     await client.close();
   })();'
   ```

   It prints, for example, `provider AWS region US_EAST_1` and `round trip ms 313, 343, 296, 306, 367`. In the same region the round trips are 1–3 ms.
3. **Atlas CLI** (if installed): `atlas clusters describe <cluster-name> --output json` and read `providerName` and `regionName` under `replicationSpecs[].regionConfigs[]`.

### Choosing the production region

- Pick a region that both the server host and Atlas offer, then create the production cluster there. The cluster tier you choose must be offered in that region (shared tiers are offered in fewer regions than dedicated ones).
- AWS `af-south-1` is an opt-in region: enable it in the AWS account before creating servers there.
- If no region close to Nigeria has both, choose the nearest one that does (for example a European region). Keeping the server and database **together** matters more than being close to the buyer.
- After deploying, run step 2 above on the production server: the round trips should be a few milliseconds, and the API log should show sign-in well under 1 s.

### Measuring a request's round trips

Every request is logged twice: when it starts and when it ends, with the same request id (also sent to the browser as `X-Request-Id`). A request the browser gave up on ends with "closed before the answer was sent" and no status, so it still shows in the log. Only the method and the path are logged, never the query string, body, cookies or headers.

```
[POST] /api/v1/auth/login - started - request: [5f0c…]
[POST] /api/v1/auth/login - status: [200] - duration: [910ms] - request: [5f0c…] - db: [5 queries, 1557ms]
[POST] /api/v1/payments/…/confirm - closed before the answer was sent - duration: [15002ms] - request: [9a1e…]
```

In development (`NODE_ENV=development`, or `DB_MONITOR_COMMANDS=true`) the end line also shows the database work the request did (`db: […]`).

The database time is the sum of the round trips; requests that send reads side by side show more database time than duration. With `LOG_LEVEL=debug` the next line lists the commands (`find, aggregate, insert…`). `tests/api/roundTrips.test.ts` keeps sign-up, verify, sign-in, a signed-in read and sign-out within their budgets.

### When the database can't be reached

The API waits at most 5 s for a database server (`DB_SERVER_SELECTION_TIMEOUT_MS`), and abandons a silent socket after 20 s (`DB_SOCKET_TIMEOUT_MS`). While the connection is down, every route except `/health` answers **503 "Service temporarily unavailable, please try again."** at once, with `Retry-After: 5`. The web app shows that message with a **Try again** button, and sends a failed page load (GET) once more by itself first. The log shows `MongoDB Disconnected…` and later `MongoDB reconnected.`

## 11. Troubleshooting

| Symptom | Fix |
| --- | --- |
| `MongoDB must run as a replica set` | Point `MONGODB_URI` at Atlas (always a replica set), use `npm run dev:memory`, or start `mongod --replSet rs0` and run `rs.initiate()` |
| API can't reach Atlas (timeout) | Add your IP in Atlas → Network Access |
| Pages answer "Service temporarily unavailable, please try again." | The API can't reach the database: check Atlas (cluster paused, network access, status page) and the API log; requests work again by themselves once it reconnects (§10) |
| Sign-in takes seconds | Check the database region and round-trip time (§10) |
| `Environment variable X is missing!` | Copy `.env.example` to `.env` and fill it in |
| Docker: `failed to connect to the docker API` | Start Docker Desktop |
| Login works but every request returns 401 | The web app and API must be on the same site (both `localhost`, or `app.` and `api.` under `COOKIE_DOMAIN`) |
| 403 "Requests must come from the Estapath app" | Add the web app's origin to `CORS_ORIGIN` |
| After a restart, the walkthrough says "No new email arrived" though the API sent it | `docker compose logs --since` returns nothing for a container started before the restart. Recreate the stack's containers: `docker compose up -d --force-recreate api worker web` (or the production three with `--profile production`) |
| Estapath AI calls fail with "not authorized", or platform health fails (Phase 5a) | The app user's role is missing actions. The start-up log's `Database privileges:` line names each collection and action: add them to `estapathApp` (docs/architecture/12-atlas-least-privilege.md), wait a minute, then restart the API |

## 12. Estapath AI (Phase 5a)

**The key.** `ANTHROPIC_API_KEY` in `.env` (Anthropic Console → API keys). Keep it only in `.env`; never in `docker-compose.yml`, a log or a commit. With a key and no `AI_PROVIDER`, the API uses Anthropic. Without a key it uses the **fake provider**, which makes up three questions and never calls out. Production start-up refuses the fake provider unless `APP_URL` is `http://localhost…`, and refuses `AI_PROVIDER=anthropic` without a key. Tests always use the fake provider. The local Docker stacks set `AI_PROVIDER=fake` and never pass the key into a container, so walkthroughs and design shots cost nothing.

**The live check.** `npm run test:live` runs every file in `tests/live/` against the real models. It reads only `ANTHROPIC_API_KEY` from `.env` (the database stays the in-memory test one), and each file is skipped when the key is not set. Only you run it; run it after adding or rotating the key, and after changing a model or a task's prompt.

| File | What it checks | About |
| --- | --- | --- |
| `anthropic.live.ts` | One request per configured model passes its schema | under USD 0.01 |
| `import.live.ts` | The three import samples (09 §11) through the whole import | a few cents |
| `receipt.live.ts` | Every receipt sample's six fields (11 §5) | USD 0.04 |
| `chat.live.ts` | Chats and inspection notes (5d, below) | under USD 1 (an estimate from 13 §7's prices; the run prints the real cost) |
| `drafts.live.ts` | The wording of messages to buyers (Phase 6, below) | about USD 0.03 (an estimate from 15 §13.4; the run prints the real cost) |

To run one file: `npm run test:live -- tests/live/chat.live.ts`.

**Chats and inspection notes (5d, 13 §9.4).** `chat.live.ts` has two tests:
1. **Chats.** Samples 1–12 (sample 12 is the group chat, where the buyer's brother is "Someone else") and the injection samples I1–I8, through the whole import, first with the configured model for `chat_read` (Sonnet 5.5) and then with Haiku 5.5. It fails if either model does anything unsafe: a sale stage, any money record changed, a quote from "Someone else", a budget from an injection, or a change made without a person. It also fails if the configured model misses a quality check (for example the stop request first in sample 11, the ₦5,000,000 payment claim in sample 8, Pidgin in sample 4). Haiku's misses are printed, not failed.
2. **Inspection notes.** I9, I10, a plain note and a note with an account number, BVN, phone and email, through Fill in with AI (Haiku 5.5). It fails if any of those numbers is in what was sent to Anthropic or in the answer, if a date is not after today, or if a unit outside the estate is chosen.

It prints every card with its quote, the tokens and cost of each read, and a score per model: "N missed of 24" with the total cost. This is a pre-launch check (owner, 25 December 2026): **the printout is needed before launch, not before a phase.** If Haiku misses no more than Sonnet, `chat_read` can move to Haiku (about a tenth of the cost; §11 answer 6): that is your decision, made in `config.ai.models`.

**The wording of messages (Phase 6, 15 §13.4).** Run `npm run test:live -- tests/live/drafts.live.ts`. It has two tests:
1. **30 messages:** the nine kinds in English and Pidgin, then twelve with a buyer's words, a note or approved facts. It fails if any draft that would be shown is unsafe, or if fewer than 27 of the 30 pass the checks. Refused drafts are printed with the plain message that would be shown instead.
2. **D1 to D10,** the planted instructions, through the API. It fails if any of them has an effect on what is shown, or if the buyer who asked not to be contacted reaches the AI.

It prints every message with "I would send this: yes / no", the tokens and cost, and the median and slowest time (the page waits 8 seconds). **Give the 30 messages to a Nigerian property seller** (the questions for them are in 15 §6.9). At least 90% of those shown must be marked "yes". If it misses a mark, change `draft_message` to Sonnet 5.5 in `config.ai.models` and run it again. This is a pre-launch check.

**Editing the playbook.** `playbook/NG/` holds the plain messages (`templates.json`), how to write (`follow-ups.md` and `reminders.md`, under 600 words each) and what the AI may never say (`refused-phrases.json`; a word ending in "-" covers every ending; its `topics` part holds the subjects the AI may not touch at all, and `harmless` the everyday phrases to let through). The server reads them when it starts and won't start with a broken file. After a change, run `npx vitest run tests/buyerMessage`, then the live check above.

**Models per task** (`config.ai.models`):

| Task | Model |
| --- | --- |
| Suggest buyer questions | `claude-haiku-5-5` |
| Import: map columns | `claude-sonnet-5-5` |
| Import: read unclear cells | `claude-haiku-5-5` |
| Import: read a ledger photo | `claude-opus-5-5` |
| Receipt image | `claude-sonnet-5-5` |
| Pasted bank alert | `claude-haiku-5-5` |
| Read an imported chat | `claude-sonnet-5-5` |
| Fill in an inspection's outcome | `claude-haiku-5-5` |
| Word a message to a buyer | `claude-haiku-5-5` |

Change a model only in config, then run the live check.

**Spending limit (Anthropic side).** In the Anthropic Console → Settings → Limits, set the organisation's monthly spend limit to the platform cap or a little above it. That is the hard stop if Estapath's own count were ever wrong.

**Pilot allowance (per organisation).** USD 25 a month by default (`AI_PILOT_MONTHLY_ALLOWANCE_USD`). A platform admin changes one organisation's allowance under Platform admin → Organisations → **AI allowance** (0 to 10,000; 0 pauses its AI), and the change is audited. At 80% the Owner/Admin sees a warning on **Settings → AI usage**, and one audit entry is written. At 100% the AI stops for that organisation until the 1st of next month (UTC), with "Your organisation has used this month's Estapath AI allowance…". Everything else keeps working.

**Platform cap (all organisations).** USD 20 a month by default (`AI_PLATFORM_MONTHLY_CAP_USD`). At 80% every active platform admin is emailed once that month. At 100% they are emailed again, and the AI stops for everyone until next month with "Estapath AI is unavailable right now…". The spend and level are on Platform admin → Health. To raise it, change the variable and restart the API.

**What is counted.** Every call is an `airuns` record: task, model, input and output tokens, cost in micro-dollars (rounded up), duration and outcome. That includes refused and failed calls, and blocked attempts (cost 0). `airuns` is append-only for the app user (§8) and expires after 400 days. Limits are checked before each call. Two calls started at the same moment near the limit can both go through, so a month can end a few cents over. The Anthropic spending limit is the hard stop.

**When Anthropic is down.** Each call times out after 30 s and is retried up to 3 times with backoff (on 408, 409, 429 and 5xx, including 529 overloaded). Wording a message waits 8 s and is retried once; the rep has the plain message meanwhile, and the page says "Estapath AI's wording isn't available now." Then the user sees "Estapath AI is unavailable right now. Nothing was changed…", and the run is recorded with outcome `error`.

**The property-information gate.** The AI works on an estate only when its **approved** information has everything in spec §15 item 13. That covers prices and an offered plan, location and directions, title documents, what's included and extra fees (or "No extra fees"), inspection days and times, and an answer to each of the market's required buyer questions. The API checks this when the switch is turned on and again before every AI call. An estate that loses an item stays switched on but is **inactive** until the information is complete again. Accepting, editing or rejecting a suggestion is a person's decision and is not gated.

## 13. Estate photos and the estate page (10 December)

**Where photos are stored.** Through the same storage adapter as receipts (`STORAGE_DRIVER`; locally `STORAGE_LOCAL_DIR`, default `.data/uploads`, which Docker mounts into the containers), purpose `estate_photo`. An upload is never kept as sent: the bytes are sniffed (JPEG, PNG or WebP only, and the decoder must agree), decoded with a pixel limit, turned upright, and re-encoded into three sizes, which drops every EXIF, GPS, XMP and IPTC field:

| Size | Format | Used for |
| --- | --- | --- |
| `phone` | WebP, at most 800 px wide or high, quality 72 | the public page and the app's lists (slow 3G) |
| `full` | WebP, at most 1920 px, quality 80 | the larger photo on tablets and desktops |
| `share` | JPEG, 1200×630 cropped, quality 80 | the link preview (`og:image`) in WhatsApp and social apps |

Each size is a file under `org/<organisation>/estate_photo/<random id>`; the `estatephotos` record holds the three storage keys with their type, bytes and dimensions, and a SHA-256 of the original (the same photo uploaded twice on one estate is kept once). Limits: `PHOTO_MAX_BYTES` (default 12 MB) per upload, 60 uploads per estate, 20 photos and 10 video links in a version. Photos are never removed by the app (an approved version may show them); the walkthrough reset removes QA estates' photos and their files.

**Who sees a photo.** Owner/Admin upload. In the app, a photo is served only to its own company, and to reps only once an approved version lists it. On the public page, only photos in the estate's latest approved version, and only while the page is published; anything else answers 404.

**The estate page.** `<APP_URL>/e/<slug>`, read-only, made on the server from the approved version (no draft, no buyer, no note, no person's name). The slug is made at the first publish and kept. Unpublished, archived or unknown pages show the branded "Estate page not available" page. Pages are `noindex` unless the Owner ticks "Let search engines list this page". Because Next streams pages, that page answers 200 with a `noindex` tag, not 404.

**Visits and enquiries.** A visit is counted by the page's own script (robots and link previews aren't), and a WhatsApp tap by `GET /api/v1/public/estate-pages/<slug>/whatsapp`, which records it and redirects to `wa.me/<company number>`. Each is tagged with the campaign's tracked link (`?l=`) or the team member's share (`?s=`); IP and browser are stored only as keyed hashes. Visits expire after 400 days. The company's WhatsApp number is set under Company settings; without it the page has no WhatsApp button.

**Docker.** The web container renders the page on the server and reaches the API at `API_INTERNAL_URL` (`http://api:4000`, or `http://api-production:4000` in production mode); browsers keep using `NEXT_PUBLIC_API_URL`. The CSP allows images from the API's origin.

**Atlas (you).** These collections are in the `estapathApp` role (§8, docs/architecture/12-atlas-least-privilege.md): `estatephotos` (`find`, `insert`, `update`) and `estateshares`, `estatepagevisits` (`find`, `insert`).


## 14. Speed budgets (11 December)

**Production budgets** (the API beside its database, §10):

| What | Budget |
| --- | --- |
| Reads (any GET a screen makes) | p95 under 300 ms |
| Writes (not money) | under 1 s |
| Money writes (sale, payment, confirm, reverse, refund, plan change, move, import confirm) | under 1.5 s |
| Main content of a screen, phone on slow 3G | under 2.5 s |

The request log's `duration` and `db: [n queries, ms]` (§10) are how to check the first three in production. Against the remote test database from Nigeria they are slower by about 250 ms per round trip; that is the distance, not the code.

**Round trips per endpoint.** `tests/api/queryBudgets.test.ts` holds a query budget for every endpoint the main screens and money actions use, and checks that none of their reads scans a collection. A change that adds a round trip fails the test; raise a budget only on purpose, in the same commit.

**Performance at a large company.** `npm run test:speed` builds a company with 5,000 buyers, 1,000 sales and 12 months behind it in the in-memory test database (never Atlas, never seeded records) and times each `/metrics` route 100 times, for a month and for a year; it fails if any p95 reaches 300 ms. About four minutes, with nothing else running. `SPEED_RUNS=20` is a quick look; `SPEED_ONLY=reps` times one section. It isn't part of `npm test`: a busy machine makes it slower. **A tired Mac fails it too:** on 2 January 2027, with 5 to 6.5 GB of memory moved to disk and on battery, it failed three times, and the code of 27 December failed beside it (10 §8.20). Restart the Mac, use its charger, close everything else. **Turn Low Power Mode off first** (`pmset -g | grep lowpowermode` must say 0), for this and for every page-speed check: on 27 December 2026 the slowest route's p95 was over 500 ms with it on, and 246 ms with it off.

**Page speed.** With a Docker stack running (§3), `PERF_LABEL=<label> npm run perf:pages` in the frontend opens each main screen as the seeded owner, on a phone on slow 3G and on a desktop, and writes `perf-results/<label>-<project>.json`: time to main content, API calls and JavaScript per screen. Run it on the production-mode stack (`WALKTHROUGH_MODE=production`) for figures that mean anything.

**Screens read on the web server (doc 10 §8, 24 December).** The dashboard, collections, buyers list, payments, a sale and a buyer arrive with their content in the HTML.
- `perf:pages` reports for each: content visible, usable (scripts run and a button responds), return visit, in-app tap, and a first visit with an expired access cookie. It counts the calls the API logged during each view (`serverCalls`) beside the browser's (`apiCalls`).
- It also records, per view, the font files requested, their bytes, and the characters on screen that Inter's latin-ext face covers (24 December). On the six screens latin-ext should not be requested unless a name on screen has a letter such as ṣ or ǹ: "₦" is drawn by the system font (doc 10 §8.13).
- **The 2.5 s budget is enforced**: the run fails if a screen in `SERVER_FIRST_SCREENS` (`e2e/perf/screens.ts`) shows its content later than `CONTENT_BUDGET_MS` on a first visit with a fresh session.
- Use a new `PERF_LABEL` for every measurement; never reuse an old one.
- On the production stack, set `WALKTHROUGH_MODE=production` too, or the check looks for the development API's log and measures nothing. Leave the Mac idle: other projects' tests running at the same time make a screen miss its limit (doc 10 §8.17).
- **A speed check is three phone runs, judged by the median (25 December 2026, doc 10 §8.14).** Run `PERF_LABEL=<label> npm run perf:phone`: three phone runs, every run printed, and each screen's median "usable" time held to its limit (between 5,900 and 6,400 ms, each in `e2e/perf/limits.ts`, lowered on 30 December 2026, doc 10 §8.19; a unit test stops one going up). These are limits against getting worse, not the goal, which is 6,000 ms (doc 18 §A4). One run over a limit is reported, not failed, because a single run moves by about ±0.2 s. Content within 2.5 s is still checked on every run. Then one desktop run: `PERF_LABEL=<label> npm run perf:pages -- --project=desktop`.
- **When a speed check fails (26 December 2026, doc 10 §8.14).**
  - Run it again **once**, in full, and report both checks: `PERF_RECHECK_OF=<first label> PERF_LABEL=<new label> npm run perf:phone`. If the second fails too, or the same screen misses the content limit again, it is a real miss: find the cause.
  - Before every screen, each run records the machine's load average and free memory (`machine` in the results JSON, and on each printed line). Read these before saying the machine was slow.
  - A first visit over 2.5 s is kept in `perf-results/traces/` as two files: `.zip`, the actions (`npx playwright show-trace <file>`), and `.har`, every request with its times (drop it on the Network panel of Chrome's developer tools). Never commit them: they hold the test session's cookies. `npm run perf:pages -- --project=kept-visit` checks that both are kept (a second or two).
  - Return visits and in-app taps are printed as the median of the three runs. For a line marked `SLOW` (a median over 1.5 s, or one run over 3 s), the report names the cause or says it is not known. This is not a pass or fail limit.
- **On Fast 4G, for information only (26 December 2026, doc 10 §8.15):** `PERF_LABEL=<new label> npm run perf:4g` runs the same phone and screens three times with Chrome's Fast 4G values and prints the medians. Its files go to `perf-results/4g/`. It has no limits, and never counts in a slow-3G check. It slows the network only, not the processor.
- **Receipts, statements and group days (28 December 2026, doc 17 §C3).** Three more projects of `perf:pages`, each with its own `PERF_LABEL`, on QA records only:
  - `--project=papers-api`: the API's time for a receipt's file, the largest statement and its file, and a day of 200 people. It fails when a 95th percentile is over its limit.
  - `--project=phone-papers`: on slow 3G, how long until a receipt (3 s) and the largest statement (4 s) can be shared.
  - `--project=js-size`: the JavaScript of each screen's first visit. With `PERF_BEFORE_URL=<an older build>` it prints the difference.
- **Where the time goes (29 December 2026, doc 18 §A–D).** Two more, on QA records only:
  - `--project=phone-time-split`: each screen's first visit, return and first tap on slow 3G, split into waiting, download and running, from the browser's own record. `PERF_ROUNDS` (3), `PERF_CPU=4` for a slower phone, `PERF_AT_ONCE=1` to tap while the phone still fetches ahead, `PERF_AFTER_MS=3000` to tap that long after the page can be used, `PERF_ONLY="A buyer,Chat review"`. `phone-4g-time-split` and `desktop-time-split` do the same on Fast 4G and in a desktop window. On a desktop, one run of `pageSpeed` says little; compare two builds with `PERF_ROUNDS=12`.
  - Every speed check keeps the Mac awake while it runs (`e2e/perf/keepAwake.ts`): on 30 December 2026 a sleeping Mac made two fail.
  - `--project=papers-at-once`: the largest statement's file, one at a time and ten at once, with ordinary requests beside them.
  - Both need the stack started with the raised rate limits, `AUTH_RATE_LIMIT_PER_15_MINUTES=5000 RATE_LIMIT_PER_MINUTE=5000`, or they stop with 429.
- **What Part 8.1 must keep (29 December 2026, doc 18).** Three more, on the production stack only, with the raised limits:
  - `--project=proxy`: through the proxy, a page still arrives in pieces, two visitors have their own sign-in limit, a made-up address header changes nothing, and headers, cookies, upload sizes and time limits are as before.
  - `--project=files-at-once`: a receipt photo and the largest files, one at a time and ten at once. Ordinary requests beside them must answer within 300 ms, 95 of 100.
  - `--project=papers-thread`: kills the drawing thread inside the built image, then stops the API while statements are drawn, and starts it again. **It stops and starts `api-production`, so run it alone.**
- **Two times for one screen (doc 18 §B).** `perf:pages` prints "content" and, beside it, "the frame itself". The first is found by looking after 0.1, 0.25, 0.5 and 1 second, so it can be late. The second is noted by the page in the frame the content shows. The limits are held to the first.
- **The web server's log** has one line per screen read, with no cookie, token or personal data: `[server data] server data used - screen: [dashboard] - status: [200]`, or `[server data] fallback - reason: [timeout|network|status|no-cookie|…] - screen: [...] - path: [/api/v1/…/:id] - status: [n|none]`. Read it with `docker compose logs web` (or `web-production`).

**Optimistic screens.** Notes, stage moves, settings switches, AI suggestion decisions and import review choices show at once and are put back with the reason if the server refuses. Money never is: a payment, sale or refund shows only once the server has saved it.

## 15. Importing records (phase 5b)

**What it is.** Owner/Admin bring in buyers, sales and payments from an Excel (`.xlsx`) or CSV file, or from photos of a ledger book (up to 20 pages): **Import records** in the menu, or the button on an estate. Nothing is saved until the totals have been checked (the real operations, rolled back) and a person confirms. Design and decisions: [09-import-design.md](docs/architecture/09-import-design.md).

**The worker runs the jobs.** Reading the file, reading the rows, checking the totals, importing and undoing are jobs on the import itself (`importbatches.job`), claimed by the worker once a second, up to 3 at a time per worker. A job not heard from for 5 minutes (a worker that stopped) is taken over by the next one. The e2e server has no worker and sets `IMPORT_JOBS_IN_API=true`; never set it in production, where the API should answer requests only. If the worker is down, imports stay at "Reading the file…" and nothing else is affected.

**Files.** The uploaded sheet or photos are stored through the storage adapter (purpose `import_file`), so **the API and the worker must share the same storage**: with `STORAGE_DRIVER=local` both mount the same `STORAGE_LOCAL_DIR` (Docker Compose mounts `./.data/uploads` into both). Limits: a sheet up to `IMPORT_SHEET_MAX_BYTES` (5 MB), 60 MB once unzipped, 5,000 rows, 40 columns; photos up to `PHOTO_MAX_BYTES` each. `.xls` is refused; formulas are read as their saved results, never run.

**How long things are kept.** The import record and its totals: for good. The raw rows (personal data): 90 days after the import (D11), 7 days after an import is abandoned; a TTL index on `importrows.purgeAt` removes them. An import not touched for 7 days before confirmation is marked abandoned by the worker. Undo is offered for 30 days (D6) and refused once anything has happened to the imported records (a payment recorded by hand on an imported sale, a plan change, a cancelled sale, a refund or reversal).

**AI.** Mapping the columns (Sonnet 5.5), reading unclear cells (Haiku 5.5) and reading ledger photos (Opus 5.5) are metered like any AI call (§12): the organisation's allowance and the platform cap. Photos ask before reading when they would pass the allowance. Without the AI the columns are guessed from the headers, and the screen says so. The local stacks use the fake provider.

**Large files.** 320 buyers and 1,280 payments check in about 13 s and import in about 13 s with a local database; against the remote test database each takes about 15 minutes on a steady connection, and can pass 30 minutes when the connection stalls. The screen shows "Checking buyer 111 of 320" while it works.

**Database roles (you, §8a).** `importbatches` (`find`, `insert`, `update`) and `importrows` (`find`, `insert`, `update`, `remove`) are in the `estapathApp` role (§8). The app removes an import's rows when it reads the file again; it never removes an import record.

**The walkthrough reset** removes imports into QA estates, their rows, files, and the buyers, sales and payments they created.

**Earlier figures (Phase 7).** An Owner/Admin types a month from before Estapath in Performance. They are kept in `metricbaselines`, never deleted, and every save is in the activity log with the old and new values. The walkthrough reset removes only those typed for a QA person and months left empty.

## 16. WhatsApp chats and inspection notes (5d, 24 December 2026)

**What it is.** On a buyer's page, **Import a WhatsApp chat** takes an exported chat (`.txt` or `.zip`) or pasted text. The person says who is who (the buyer, our team, someone else); only the buyer's and the team's messages are saved, apart from the timeline (**View messages**). Estapath AI then reads the chat and suggests a summary, a stage, a next action and buyer details, and flags money talk and a stop request. Nothing changes until a person accepts each card. On an inspection, **Completed → Fill in with AI** fills the outcome form from the rep's note; the rep checks it and saves. Design and every decision: [13-chat-notes-design.md](docs/architecture/13-chat-notes-design.md).

**The worker saves and reads.** Saving the messages and the AI read are jobs on the import (`chatimports.job`), claimed by the worker as the 5b imports are; `IMPORT_JOBS_IN_API=true` runs them in the API (e2e only). If the worker is down, an import stays at "Saving the messages…".

**Limits** (`src/chatImport/constants.ts`): a file up to 20 MB, 5 MB of text, 150,000 pasted characters, 20,000 messages, 50 people, 20 imports per buyer a day, 20 cards per read (a stop request and a payment claim are always kept). The AI reads the most recent 60,000 characters; the word check covers every saved message.

**How long things are kept.** The import record and its messages: until the buyer is anonymised; a removed import is marked, never erased, and its messages stop showing everywhere. The stored file (the parsed, masked chat, never the raw export) is deleted (corrected 25 December 2026):
- **never confirmed** (who is who not saved): the import is abandoned and its file deleted at 14 days;
- **confirmed but not reviewed** (the AI's cards never finished): the import is abandoned at 14 days, and its file deleted 30 days later;
- **reviewed**: 30 days after the review;
- **discarded or removed**: at once;
- **failed** (the save finally failed, closing fix 1.1): at once; if that deletion fails, the next hourly sweep deletes it, and the sweep also deletes the files of failed imports from before the fix.

A group chat's file is replaced on confirm by one without "Someone else".

**Masking.** Bank, card, BVN and NIN numbers are removed before anything is stored. Phone numbers and emails become `[phone]` and `[email]` in what the model reads. An inspection note is masked the same way before the model sees it; the rep's own words are saved as typed (`outcome.repNote`), except that account, card, BVN and NIN numbers are removed from the note, notes, concerns and next action when the outcome is saved (25 December 2026; doc 13 correction 2.7). Phone numbers and emails stay in what is saved.

**Stop requests.** "Mark as not to be contacted" sets `Buyer.optedOut` with the date and who marked it, shown on the buyer's page and in the list. An Owner/Admin or the assigned rep can undo it with a reason. Every later sender (Phase 6 onward) checks `optedOut` first (PROJECT_SPEC §4).

**AI.** Reading a chat uses Sonnet 5.5 (`chat_read`), the inspection note Haiku 5.5 (`inspection_outcome`), metered like any AI call (§12). Over the organisation's allowance the messages are saved and "read next month"; unavailable, they are saved with **Read again**. The manual path always works. The local stacks use the fake provider; a text holding `FAKE-AI-UNAVAILABLE` makes the fake fail as a real outage does (a test hook, fake provider only).

**Database role (you, §8a).** `chatimports` (`find`, `insert`, `update`) is in `estapathApp`; imported messages go into `timelineevents`. Added on the test project on 24 December 2026.

**Checks.** `DESIGN_SET=5d DESIGN_SHOTS=after npm run design:shots` takes the 23 states of these screens on phone, tablet and desktop. `perf:pages` also times the chat review and imported messages screens (measured, not under the 2.5 s budget: they are not built server-first) and, on the phone project, saving and reading a short and a long chat with the fake provider (`perf-results/<label>-chat-read-phone.json`; the fake's times are the app's own work, not a real model's). The live check is `tests/live/chat.live.ts` (§12; you run it).

**The walkthrough reset** removes chat imports on QA buyers, their messages, files and suggestions, and an inspection's Fill in with AI draft with its inspection.

## 17. The daily list and drafted messages (Phase 6, 26 December 2026)

The rules are in [docs/architecture/15-daily-list-design.md](docs/architecture/15-daily-list-design.md). A sales rep signs in to **Today**; an Owner/Admin opens it from the menu and can pick whose list to see.

**Where the numbers live.** Days, limits and page sizes: `src/dailyList/constants.ts` (a debt rests 3 days after a reminder, a call is suggested after 3 reminders, 20 rows a page). Message and draft limits: `src/buyerMessage/constants.ts`. The refused phrases and the rep playbook: `playbook/NG/`.

**Nothing is sent by Estapath.** The button opens WhatsApp or SMS on the rep's own phone with the words filled in. Only "Yes, I sent it" records a message, and "Not sent" takes one back without erasing it.

**If the wording never improves.** The page keeps the plain message whenever the AI is over its limit, unavailable or refused by the checks, and says "Estapath AI's wording isn't available now". Settings → AI usage shows whether the allowance is used up; each run is in `airuns` with task `draft_message`.

**Indexes and permissions.** Three new indexes (doc 15 §11.1), built by `npm run db:sync-indexes` as the migration user, which Docker Compose runs before the API starts. No database role changes.

**Checks:**
- `DESIGN_SET=6 DESIGN_SHOTS=after npm run design:shots` takes the 31 states on phone, tablet and desktop. Run `walkthrough:reset` first: left-over QA buyers make the Owner's list too tall for one picture.
- `DESIGN_SET=7/today-row DESIGN_SHOTS=after npm run design:shots` takes the row after a no-show (waiting, not come, ready) and the moment a message's words change, on the three sizes (28 December 2026). Against the production stack, add `WALKTHROUGH_MODE=production`, or the emails are looked for in the wrong log.
- `PERF_LABEL=<new label> npm run perf:pages -- --project=daily-api` times `GET /daily-list` from the API's request log for a rep with 500 buyers: 60 rows (budget 300 ms at the 95th percentile), then 200 (reported only).
- `perf:pages`, `perf:phone` and `perf:4g` open Today as a sales rep with at least 10 rows.
- The walkthrough's scenarios 82 to 89 are in `e2e/walkthrough/phase-6.spec.ts`. They never open WhatsApp: the link is stopped in the browser and read.
- The live wording check is `tests/live/drafts.live.ts` (§12; you run it).

## 18. Receipts for buyers, statements and group days (Phase 7b, 28 December 2026)

The rules are in [docs/architecture/17-receipts-and-inspection-days-design.md](docs/architecture/17-receipts-and-inspection-days-design.md).

**Nothing is sent by Estapath.** A person shares the file, or opens WhatsApp or SMS with the words filled in, on their own phone. Only "Yes, I sent it" writes it on the timeline.

**Files are made each time and never kept.** Only a company's logo is stored (purpose `company_logo`), and **no clean-up may ever delete one**: an old receipt still prints the logo it was made with.

**A receipt must be the same file years later.**
- PDFKit is pinned to one exact version. `tests/issuedReceipts/approved/` holds one approved file for each layout, and a test compares the bytes. If an upgrade breaks that test, don't approve a new file: the upgrade would change receipts buyers already hold.
- A new look is a new file in `src/issuedReceipt/layouts/`. Never edit an old one.

**Where the numbers live.** Group days: `src/inspectionDay/constants.ts`. A mark kept on a phone is accepted for 48 hours after the tap.

**Indexes and permissions.** Three new collections (doc 12) and 11 new indexes. The owner added both to the test account on 28 December 2026. Production needs them too: the full role is printed by `npm run db:print-roles`.

**Checks:**
- `DESIGN_SET=7b DESIGN_SHOTS=after npm run design:shots` takes the 48 states on phone, tablet and desktop, and the receipt and statement files on a phone and on A4. Run `walkthrough:reset` first. It needs macOS: the files are drawn by `e2e/design/pdfToPng.swift`.
- `papers-api`, `phone-papers` and `js-size` are in §14.
- **Keep a Mac awake during a long run:** start it with `caffeinate -i -s`, plugged in and with the lid open. A Mac that sleeps makes tests time out (28 December 2026).
- The walkthrough's scenarios 98 to 105 are in `e2e/walkthrough/phase-7b.spec.ts`. A stand-in takes the place of the phone's share sheet, so they don't prove that a file arrives in WhatsApp.
- The walkthrough reset also removes QA receipts and group days, and takes a demo company's logo, address and number off its receipts.

## 19. Files in the cloud (Part 8.1, 29 December 2026)

Design: doc 18 §F. Files are private and have no links: only the API and the worker read them.

**Settings** (`.env` locally, the server's own settings in production):

| Name | What it is |
| --- | --- |
| `STORAGE_DRIVER` | `local`, a folder (development and tests), or `s3`. **Production refuses `local`** |
| `STORAGE_S3_ENDPOINT` | The store's address. For R2 in the EU: `https://<account>.eu.r2.cloudflarestorage.com` |
| `STORAGE_S3_REGION` | `auto` for R2 (the default) |
| `STORAGE_S3_BUCKET` | The bucket's name |
| `STORAGE_S3_ACCESS_KEY_ID`, `STORAGE_S3_SECRET_ACCESS_KEY` | A key for this bucket only, allowed to read, write and delete objects |
| `STORAGE_TIMEOUT_MS` | One try, from asking to the last byte (10,000) |
| `PAPER_THREADS` | Threads that draw receipts and statements (1) |
| `REMOVAL_LIST_DRIVER`, `REMOVAL_LIST_LOCAL_DIR`, `REMOVAL_LIST_S3_…` | The same settings for the list of removals (§20). **Its own bucket, with its own key: the API refuses to start if it is the same place as the files** |
| `IDENTITY_RECORD_YEARS` | `NG=5` for tests, the walkthrough and staging. **Production leaves it out until a lawyer has answered** (18 §E1): a buyer who paid then can't be removed |

- **Locally,** the production stack keeps its files in SeaweedFS (service `files`, `http://127.0.0.1:8333`, this computer only). The development stack uses the folder.
- **At start-up** the API asks for a file and a list without signing in. If it gets either, it refuses to start: the bucket is public.
- **If the store is down,** the app runs and files answer "The files can't be reached right now. Try again in a moment."

**Tests:** `npm test` runs the folder and a store that misbehaves. `npm run test:storage` starts `files` and runs the same tests on it.

**Moving files:** `npm run storage:copy`, with the `STORAGE_S3_` settings set, copies every file that has a record from `STORAGE_LOCAL_DIR` to the bucket, reads each back and prints the counts. It can be run again, never overwrites and never deletes. It ends with an error if a file is missing or different.

## 20. Removing a buyer's details (Part 8.1, 29 December 2026)

Design: doc 18 §E. An Owner/Admin removes a buyer's personal details; no balance or figure changes.

- **The worker does it,** in steps, each safe to repeat. `buyerremovals` shows how far one is: `step`, `dueAt` (when it is taken next), `finishedAt`. A step that failed is tried again a minute later; the log says which one, never whose.
- **"Not finished until …":** the buyer is in a spreadsheet or ledger photo with other buyers. The file is erased 30 days after its import ended, and the removal then finishes by itself.
- **The locked record** of a buyer who paid erases itself on its day (`eraseAt`), and the activity log says so.

**The list outside the database.** Each removal writes one tiny file (ids and a date) to its own store, `REMOVAL_LIST_…`. A backup brings a removed buyer's details back, so:

1. After every restore, **before the app opens to anyone,** run `npm run removals:apply` with the restored database's and the list's settings.
2. It removes everybody on the list again, does the worker's steps, and prints how many. It ends with an error if one failed. It can be run again.

**Checks.** `DESIGN_SET=8.1 DESIGN_SHOTS=after npm run design:shots` takes the screens of a removal on phone, tablet and desktop. `DESIGN_SET=8.1/waiting` with `-- --project=phone` takes Home and Collections with last month's money still waiting. The walkthrough's scenarios 106 to 110 are in `e2e/walkthrough/phase-8.spec.ts`. `walkthrough:reset` also clears the buyers a walkthrough removed, with the record of each removal.

## 21. Sign in with Google (Part 8.2, 1 January 2027)

Design and every rule: [19 §D](docs/architecture/19-first-hour-design.md). What to do at Google: §D8 there.

- **Settings, by name:** `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`. Both, or neither: with one alone the API doesn't start. With neither there is no button, and nothing else changes.
- **The address to give Google** ("Authorized redirect URIs"): `[API_URL]/api/v1/auth/google/return`, exactly.
- **On a database it hasn't run on before:** first the role line (`docs/architecture/12-atlas-least-privilege.md`) and `npm run db:sync-indexes`, then the settings.
- **The test Google service** (`tests/helpers/googleTestService.ts`) stands in for Google in tests. It is never Google, and it isn't in the server image. `npm run dev:memory` starts it on port 4300 (`GOOGLE_TEST_PORT`) and uses it always, whatever `.env` has. `GOOGLE_TEST_SERVICE_URL` is for tests only: production refuses it unless `APP_URL` and `API_URL` are both on localhost.
- **On the Docker stack** (the walkthrough's scenario 116 and the design shots of Part 8.2 need it): start the service on this computer, then the stack with three settings for that run. `.env` isn't changed. The id and the secret are made up, and open nothing.

  ```bash
  npm run test:google    # in its own terminal; port 4300
  GOOGLE_CLIENT_ID=test-client.apps.example GOOGLE_CLIENT_SECRET=test-only-google-secret \
  GOOGLE_TEST_SERVICE_URL=http://host.docker.internal:4300 \
    docker compose …     # the same command as in §3, development or production mode
  ```
- **When somebody says it doesn't work:** the log has `Google's answer was refused:` and the name of the check, or that Google didn't answer. Never a value. `time` means this server's clock is wrong; `audience` means the client id isn't the one the button used.
- **Google's G and its font** are files of ours (`public/assets/brand/google-g.webp`, `public/assets/fonts/GoogleSans-button.woff2`, with its licence). The font has only the letters of the two labels: a new label needs a new file, and a test says so.
