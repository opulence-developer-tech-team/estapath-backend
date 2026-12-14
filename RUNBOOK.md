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
docker compose --profile production up --build -d --wait api-production worker-production web-production
```

Demo accounts come from `seed-test-accounts`, a one-off development-mode container that seeds the test database and exits before the production API starts; the production API itself never gets `SEED_PASSWORD`. Emails are logged (`MAIL_TRANSPORT=log`) so the walkthrough can read codes; production start-up refuses that transport unless `APP_URL` is `http://localhost…`. HSTS is sent only over HTTPS, so this mode can't pin your browser to HTTPS for localhost.

Stop it with `docker compose --profile production down`.

### Walkthrough runs

Each phase's walkthrough (`npm run walkthrough` in estapath-frontend) runs on this stack. Every scenario comes from one machine, so raise the per-IP limits for the run with shell variables (`.env` is not changed):

```bash
AUTH_RATE_LIMIT_PER_15_MINUTES=5000 RATE_LIMIT_PER_MINUTE=5000 docker compose up --build -d --wait
# production mode: the same variables, then the production command above, then
# WALKTHROUGH_MODE=production npm run walkthrough
```

`npm run walkthrough` runs each phase in its own Playwright process, in order (`e2e/walkthrough/run.mjs`); extra arguments pass through, e.g. `npm run walkthrough -- --project=phone`. A whole run takes about 40 minutes in development mode and an hour in production mode against the us-east-1 test database. Run nothing else against the stack meanwhile.

#### Starting from the same data: `npm run walkthrough:reset` (P3-FIX)

`npm run walkthrough` first runs `npm run walkthrough:reset` in estapath-backend, so every run starts from the same data. You can also run it on its own from estapath-backend:

```bash
npm run walkthrough:reset
```

What it does:

1. **Refuses** unless `WALKTHROUGH_RESET_MONGODB_URI` is set (its own database user `estapath`, §8a step 6; never `MONGODB_URI`), the database is exactly `estapath-test` and `NODE_ENV` is not `production`. It prints why and stops, and `npm run walkthrough` stops with it. It never runs anywhere else.
2. **Removes walkthrough and end-to-end records** from the two seeded demo companies (Demo Estates Ltd and Second Homes Ltd, created by the seed), and nothing from any other company. Walkthroughs, design shots and e2e runs name everything they create so it can be found:
   - buyers, campaigns and estates named `QA …`;
   - people and invitations with `qa+…@example.com` emails;
   - support-access grants whose reason starts `QA …`;
   - two markers used before P3-FIX, still cleared: buyers named `<img src=x onerror=alert(1)> …` (the Phase 3 script-name check) and the design shots' `design+…@example.com` invitations with `Design review …` grants.

   - Phase 4: sales for a QA buyer or on a QA estate's unit, and payments ever matched to a QA buyer or sale, recorded by a QA person, or with a `QA …` sender name or reference. The seed's payments (references `SEED-…`) are never removed.
   - Phase 4 receipts: every receipt in the demo companies that no remaining payment carries (a QA payment's receipt, or one uploaded and never used), the record and the file in `.data/uploads` both. Receipts on the seed's payments stay.
   - 10 December: a QA estate's photos (the record and every size's file in `.data/uploads`), and the estate-page shares and visits of QA estates or made by QA people.

   With them goes everything that hangs off them: a buyer's timeline, contacts, campaign touches and inspections; a campaign's tracked links and clicks; an estate's units, payment plans and property information; the people's sessions; a sale's schedule, instalments and cached figures; a payment's events, ledger lines, cached state and sender details; and the audit entries about any of these records. A unit a QA sale sold is available again. If a QA payment was recorded on a seeded sale, the seeded sale's cached figures are rebuilt from its remaining ledger lines, so they are exactly what they were before. **Seeded records are never removed**: anything whose key is in the seed data (the seed's emails, estate names, campaign codes and buyer phone numbers) is kept even if it was renamed `QA …`. Everything else stays as it is, including the Activity log's sign-in and export entries.
3. **Reruns the idempotent seed** (§5), which adds back anything seeded that is missing.

**The rule for every walkthrough, end-to-end test and design shot (Phase 4).** The reset can only undo QA records, so:
- **They may read** seeded sales and payments.
- **They never change one:** never record a payment on, confirm, reject, reverse, refund, re-match or re-allocate a seeded sale or payment, and never change or cancel a seeded sale.
- **Every money scenario creates its own** QA buyer, sale and payments.

It prints what it removed, by kind. Phase 1's sign-ups create their own `QA …` companies; those are other companies, so they stay.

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

- `tests/plugins`: tenant isolation (every Mongoose read and write path across two organisations), append-only, soft delete and the audit scope rule.
- `tests/utils`: transactions (rollback, retry, giving up with 409), market config, and the login dummy hash's cost.
- `tests/api`: sign-up, login and logout, refresh rotation, password reset, emailed-code attempt limits under concurrent guesses, team and roles, invitations, platform admin, support access, isolation over HTTP, seed logins for each role and the seeded estates; estates, units, payment plans and property information (Phase 2), with `tests/propertyInfo` for the AI read and the immutability hooks.
- `tests/ledger` (Phase 4): the nine worked examples of 04, one test each; the hand-calculated dataset (`fixtures/handCalculatedDataset.ts`, figures worked out by hand in its comments) today and as of past dates, plus rebuilding the caches; concurrency races with `Promise.all`; a failure halfway through every money operation; append-only and never-deleted models; schedule arithmetic; permissions and two-organisation isolation.
- `tests/static`: source rules. No `Model.collection.*` driver calls, no raw DB handles, and `process.env` only in `src/config/index.ts`.
- Security (P1-SEC): `tests/api/input.test.ts` (every route validates body, query and params; unknown keys and MongoDB operators are refused), `tests/api/throttle.test.ts` (per-email and per-IP limits), `tests/api/browserSecurity.test.ts` (CORS, cross-site writes, security headers, production cookies), `tests/utils/config.test.ts` (what production start-up refuses) and `tests/utils/email.test.ts` (emails escape what people type).

**Security checks** (results in `docs/qa/phase-1-security.md`):

```bash
npm audit                # in each repo; fix high and critical findings
npm run scan:secrets     # gitleaks over the repo's whole git history (brew install gitleaks)
```

Frontend end-to-end tests: see `estapath-frontend/README.md`.

### Reading emails in development and tests

With `MAIL_TRANSPORT=log` (the default locally), emails are written to the API log. With `MAIL_TRANSPORT=memory` and `ENABLE_TEST_OUTBOX=true` (set by `npm run dev:memory`), `GET /api/v1/test-support/outbox?email=<address>` returns the latest email's code or link. To send real emails in development, use `MAIL_TRANSPORT=gmail` with `GMAIL_USER` and a Gmail app password.

## 7. Indexes and migrations

- **Indexes** are declared on the schemas. `npm run db:sync-indexes` builds them and drops ones no schema declares. Run it at every deploy; `autoIndex` is off in production. Docker Compose runs it on start. The script loads the models from `src/scripts/entities.ts`: **every new `entity.ts` must be imported there**, or production runs without its indexes (unique ones included). A source-rules test fails when one is missing (added in P3-S7, when the seven Phase 3 models were found missing).
- **Data migrations** use migrate-mongo: `npm run db:migrate`, `npm run db:migrate:status`. Files live in `migrations/`. Migrations are the only code allowed to use driver calls (`Model.collection.*`).

## 8. Database users (production; correction 8)

Production uses three MongoDB users. Create them as an administrator in mongosh, with the database name `estapath`.

Production connects with exactly two connection strings: `MONGODB_URI` (`estapath_app`) and `MIGRATION_MONGODB_URI` (`estapath_migrate`). The walkthrough reset's user and `WALKTHROUGH_RESET_MONGODB_URI` exist only for the test database (§8a step 6). **The reset's login must never be set on a production server**, not even empty: production start-up refuses to run if `WALKTHROUGH_RESET_MONGODB_URI` is present at all, just as it refuses `SEED_PASSWORD`. The refusal names the variable, never its value. Remove the line from that server's environment and start again.

**1. `estapath_migrate`**: index sync and migrations only. Its connection string goes in `MIGRATION_MONGODB_URI`.

```js
use estapath
db.createUser({ user: "estapath_migrate", pwd: passwordPrompt(), roles: [{ role: "readWrite", db: "estapath" }, { role: "dbAdmin", db: "estapath" }] })
```

**2. `estapath_app`**: the API and the worker (`MONGODB_URI`). It can read, insert, update and delete in every collection except the append-only ones, where it can only read and insert. It cannot manage indexes or collections.

```js
use estapath
const appendOnly = [
  "auditevents",
  /* Phase 3 */ "timelineevents", "buyerattributions", "linkclicks",
  /* Phase 4: financial history */ "payments", "paymentevents", "ledgerentries", "instalments", "scheduleversions",
  /* Phase 5a: AI runs (tokens and cost) and spend alerts (one per level a month) */ "airuns", "aispendalerts",
  /* 10 December: estate-page shares (who shared which estates) and visits (expire after 400 days) */ "estateshares", "estatepagevisits",
];
// Updated but never removed (Phase 4): the sale (soft delete only), the two
// ledger caches (rebuilt, never deleted) and the sender details (anonymised).
// Receipts' records (storedfiles) stay when retention purges the file.
// Phase 5a: AI suggestions are accepted, edited or rejected, never removed.
// 10 December: estate photos (an approved version may point at them).
const neverRemoved = ["sales", "saleaccounts", "paymentstates", "paymentparties", "storedfiles", "aisuggestions", "estatephotos"];
const writable = [
  "organizations", "users", "sessions", "invitations", "platformadmins", "supportaccessgrants", "auththrottles",
  // Phase 2 (soft delete; never removed by the app, but the role may update them)
  "estates", "units", "paymentplans",
  // Never deleted by the app (drafts are discarded; approved versions are locked by a hook), but drafts are updated
  "propertyinfoversions",
  // Phase 3 (buyers and campaigns are soft-deleted; contacts are detached and
  // tracked links switched off, never removed)
  "buyers", "buyercontacts", "campaigns", "trackedlinks", "inspections",
  // Phase 4: idempotency keys (expire after 48 hours; a failed request's key is removed so it can be retried)
  "idempotencyrecords",
];
db.createRole({
  role: "estapathApp",
  privileges: [
    ...writable.map((c) => ({ resource: { db: "estapath", collection: c }, actions: ["find", "insert", "update", "remove"] })),
    ...neverRemoved.map((c) => ({ resource: { db: "estapath", collection: c }, actions: ["find", "insert", "update"] })),
    ...appendOnly.map((c) => ({ resource: { db: "estapath", collection: c }, actions: ["find", "insert"] })),
  ],
  roles: [],
});
db.createUser({ user: "estapath_app", pwd: passwordPrompt(), roles: ["estapathApp"] });
```

Each phase that adds a collection also adds it to the right list above, then runs `db.updateRole("estapathApp", …)`.

**3. Anonymisation** (Phase 9) runs as `estapath_app`. It only updates collections the app user can already update (`users`, buyers, payment parties). It never needs rights on append-only collections, so it has no user of its own.

### 8a. The test database on Atlas (`estapath-test`): steps for you

Atlas manages users and roles in its web console (mongosh `createUser` is refused on Atlas), so the same three-way split is set up there. Nothing here is done by the code or by Claude; do it once, by hand.

**1. A custom role for the app user.** Atlas → your project → Security → **Database Access** → **Custom Roles** → **Add New Custom Role**. Name it `estapathTestApp` and add these **Collection Actions**, one row per collection, each on database `estapath-test`:

| Collections | Actions |
| --- | --- |
| `organizations`, `users`, `sessions`, `invitations`, `platformadmins`, `supportaccessgrants`, `auththrottles` | `find`, `insert`, `update`, `remove` |
| Phase 2: `estates`, `units`, `paymentplans`, `propertyinfoversions` (never removed by the app, but the role may) | `find`, `insert`, `update`, `remove` |
| Phase 3: `buyers`, `buyercontacts`, `campaigns`, `trackedlinks`, `inspections` (never removed by the app, but the role may) | `find`, `insert`, `update`, `remove` |
| Phase 4: `idempotencyrecords` (keys of money requests; expire after 48 hours, and a failed request's key is removed so it can be retried) | `find`, `insert`, `update`, `remove` |
| Phase 4, updated but never removed: `sales`, `saleaccounts`, `paymentstates`, `paymentparties`, `storedfiles` (receipts' records: retention purges the file and keeps the record) | `find`, `insert`, `update` (no `remove`) |
| Phase 5a, updated but never removed: `aisuggestions` (accepted, edited or rejected by a person) | `find`, `insert`, `update` (no `remove`) |
| 10 December, updated but never removed: `estatephotos` (an approved version may show them) | `find`, `insert`, `update` (no `remove`) |
| Append-only: `auditevents`; Phase 3: `timelineevents`, `buyerattributions`, `linkclicks`; Phase 4: `payments`, `paymentevents`, `ledgerentries`, `instalments`, `scheduleversions`; Phase 5a: `airuns`, `aispendalerts`; 10 December: `estateshares`, `estatepagevisits` | `find`, `insert` only (no `update`, no `remove`) |

Add nothing else: no `createIndex`, `dropCollection` or any database-wide action. The Phase 4 collections (the nine of the ledger, `idempotencyrecords`, and from P4-S3 `storedfiles`) match the production role in §8 exactly. Later phases add their collections to this table and to §8 together.

At start-up in development (and in the production-mode walkthrough, `DB_PRIVILEGE_CHECK=true`) the API asks MongoDB what its user may do and logs a warning if it can delete from any append-only collection:

```
Database privileges: The app's database user can delete from append-only collections (…). The app user must have only find and insert there (RUNBOOK.md §8 and §8a).
```

The warning names collections only (no user, host or connection string). It never stops the API. If you see it, the app user's role is wider than this table: work through the checklist in step 7.

**2. Three database users.** Database Access → **Database Users** → **Add New Database User**, password authentication, and under *Restrict Access to Specific Clusters* pick only the test cluster:

| User | Privileges | Goes in `.env` as |
| --- | --- | --- |
| `estapath_app` | Custom role `estapathTestApp` | `MONGODB_URI` |
| `estapath_migrate` | Built-in roles `readWrite@estapath-test` and `dbAdmin@estapath-test` | `MIGRATION_MONGODB_URI` |
| `estapath` | Built-in role `readWrite@estapath-test` only | `WALKTHROUGH_RESET_MONGODB_URI` (step 6) |

Use generated passwords (Atlas's *Autogenerate Secure Password*). Keep them only in `.env`.

**3. Update `.env`.** All three connection strings use the same cluster address as now, with the database name in the path (`…mongodb.net/estapath-test?retryWrites=true&w=majority`):

```
MONGODB_URI=mongodb+srv://estapath_app:<password>@<cluster-host>/estapath-test?retryWrites=true&w=majority
MIGRATION_MONGODB_URI=mongodb+srv://estapath_migrate:<password>@<cluster-host>/estapath-test?retryWrites=true&w=majority
WALKTHROUGH_RESET_MONGODB_URI=mongodb+srv://estapath:<password>@<cluster-host>/estapath-test?retryWrites=true&w=majority
```

With `MIGRATION_MONGODB_URI` set, the API no longer builds indexes or collections itself (`autoIndex` and `autoCreate` are off); `docker compose up` runs the index sync as `estapath_migrate` before the API starts. Without Docker, run `npm run db:sync-indexes` once before `npm run dev`.

The demo seed (`SEED_PASSWORD`) runs as `estapath_app` when the API starts, and only inserts and updates. The walkthrough reset reruns it as `estapath` (step 6).

**4. Restrict Network Access to your IP.** Security → **Network Access**:
- Delete any `0.0.0.0/0` (Allow access from anywhere) entry.
- **Add IP Address** → **Add Current IP Address**. Docker containers reach Atlas through your machine's address, so this one entry covers them too.
- Your home or mobile IP can change. If the API can't reach Atlas (a timeout, see §11), add the new address and delete the old one.

**5. Check, then retire the old user.**
- Run `docker compose up --build -d --wait`, open http://localhost:4000/api/v1/health and check that the database shows `up`, then sign in as a demo account.
- To confirm the app user really can't change history: `mongosh "<MONGODB_URI>" --eval 'db.auditevents.deleteOne({})'` must fail with *not authorized*.
- Then delete the full-rights user that `.env` used before (Database Users → Delete), so no connection string with full rights is left anywhere.
- Rotate the Redis Cloud password too, as noted earlier: the old MongoDB and Redis connection strings were pasted into a chat.

**6. The walkthrough reset's own user: `estapath`.** `npm run walkthrough:reset` (§3) removes the records walkthroughs, design shots and end-to-end runs leave in the demo companies, including audit entries, timeline events and, from Phase 4, QA sales, payments and their ledger lines. Those are append-only for the app, so the reset connects as a separate user:

- **User:** `estapath`, built-in role `readWrite@estapath-test` only, restricted to the test cluster. No other database and no admin roles.
- **Connection string:** `WALKTHROUGH_RESET_MONGODB_URI` in `.env`, never `MONGODB_URI`.
- **The reset uses only this variable.** If it is empty, the reset refuses (*Refused: WALKTHROUGH_RESET_MONGODB_URI is not set…*) and `npm run walkthrough` stops before any test runs. It also refuses when the value is the same as `MONGODB_URI`. It never falls back to the app user.
- **Its other guards are unchanged:** the database must be exactly `estapath-test` and `NODE_ENV` must not be `production`. It touches only the two seeded demo companies, and only records marked QA (§3).
- **It also reruns the demo seed** with the same connection.
- **Nothing else uses this user:** not the API, the worker, the seed in Docker, or the index sync. `docker-compose.yml` never passes the variable to a container.
- **Never in production:** production start-up refuses to run if `WALKTHROUGH_RESET_MONGODB_URI` is set (§8).

**7. Checklist: make the app user exactly match this section.** In Atlas, Security → Database Access:

1. **Custom Roles → `estapathTestApp` → Edit.** Compare it row by row with the table in step 1:
   - [ ] every collection in the table has a row on database `estapath-test`;
   - [ ] the 13 append-only collections (`auditevents`, `timelineevents`, `buyerattributions`, `linkclicks`, `payments`, `paymentevents`, `ledgerentries`, `instalments`, `scheduleversions`, from Phase 5a `airuns`, `aispendalerts`, and from 10 December `estateshares`, `estatepagevisits`) have `find` and `insert` only;
   - [ ] `sales`, `saleaccounts`, `paymentstates`, `paymentparties`, `storedfiles`, from Phase 5a `aisuggestions`, and from 10 December `estatephotos`, have `find`, `insert` and `update`, with no `remove`;
   - [ ] the other collections (including `idempotencyrecords`) have `find`, `insert`, `update` and `remove`;
   - [ ] there is no row for the whole database (collection left empty) and no database or cluster action (`createIndex`, `dropCollection`, `dropDatabase`, …).
2. **Database Users → `estapath_app` → Edit.**
   - [ ] Its only role is `estapathTestApp`: no built-in role (`readWrite`, `readWriteAnyDatabase`, `atlasAdmin`, …) and no other custom role.
   - [ ] It is restricted to the test cluster.
3. **Database Users → `estapath` and `estapath_migrate`.**
   - [ ] `estapath` has only `readWrite@estapath-test`.
   - [ ] `estapath_migrate` has only `readWrite@estapath-test` and `dbAdmin@estapath-test`.
   - [ ] Both are restricted to the test cluster.
4. **`.env`.**
   - [ ] `MONGODB_URI` uses `estapath_app`.
   - [ ] `MIGRATION_MONGODB_URI` uses `estapath_migrate`.
   - [ ] `WALKTHROUGH_RESET_MONGODB_URI` uses `estapath`.
   - [ ] All three end in `/estapath-test`.
5. **Prove it.**
   - [ ] `docker compose up --build -d --wait`, then `docker compose logs api | grep "Database privileges"`. There should be no output.
   - [ ] `mongosh "<MONGODB_URI>" --eval 'db.payments.deleteOne({})'` must fail with *not authorized*.
   - [ ] So must `db.sales.deleteOne({})`.
   - [ ] `db.payments.updateOne({}, {$set: {x: 1}})` must also fail with *not authorized*.
   - [ ] Phase 5a: `db.airuns.deleteOne({})` and `db.aisuggestions.deleteOne({})` must fail with *not authorized*.

Atlas may take a minute to apply a role change. Restart the API before checking the log again.

## 9. Health

- `GET /api/v1/health` returns database and Redis status (public, and used by the Docker health check).
- `GET /api/v1/platform-admin/health` returns the same, for signed-in platform admins.

### Background jobs (worker)

The worker (`npm run dev:worker`, or the `worker` service in Docker) runs one daily job in Phase 1: **removing unverified sign-ups**.

- It checks every hour. A Redis lock (`estapath:job:unverified-cleanup`, about 24 hours) lets one run through per day, however many workers run. Without Redis it runs once a day in that process.
- Each run removes accounts left unverified for 7 days. It also removes each one's organisation if nobody else is in it and it came from self sign-up. Audit events are kept, and each removal is written to the platform log ("Removed an unverified sign-up…").
- Separately, a new sign-up may take over an email whose account has stayed unverified for more than 24 hours (`src/unverifiedAccount/`).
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
| Estapath AI calls fail with "not authorized", or platform health fails (Phase 5a) | The app user's role has no rows for `airuns`, `aispendalerts` and `aisuggestions` yet: add them as in §8a step 1, wait a minute, then restart the API |

## 12. Estapath AI (Phase 5a)

**The key.** `ANTHROPIC_API_KEY` in `.env` (Anthropic Console → API keys). Keep it only in `.env`; never in `docker-compose.yml`, a log or a commit. With a key and no `AI_PROVIDER`, the API uses Anthropic. Without a key it uses the **fake provider**, which makes up three questions and never calls out. Production start-up refuses the fake provider unless `APP_URL` is `http://localhost…`, and refuses `AI_PROVIDER=anthropic` without a key. Tests always use the fake provider. The local Docker stacks set `AI_PROVIDER=fake` and never pass the key into a container, so walkthroughs and design shots cost nothing.

**The live check.** `npm run test:live` sends one real request (a few hundred tokens on Claude Haiku 5.5, well under USD 0.01) and checks the answer passes the schema. It reads only `ANTHROPIC_API_KEY` from `.env`, and is skipped when the key is not set. Run it yourself after adding or rotating the key.

**Models per task** (`config.ai.models`): Suggest buyer questions → `claude-haiku-5-5`. Change a model only in config, then run the live check.

**Spending limit (Anthropic side).** In the Anthropic Console → Settings → Limits, set the organisation's monthly spend limit to the platform cap or a little above it. That is the hard stop if Estapath's own count were ever wrong.

**Pilot allowance (per organisation).** USD 25 a month by default (`AI_PILOT_MONTHLY_ALLOWANCE_USD`). A platform admin changes one organisation's allowance under Platform admin → Organisations → **AI allowance** (0 to 10,000; 0 pauses its AI), and the change is audited. At 80% the Owner/Admin sees a warning on **Settings → AI usage**, and one audit entry is written. At 100% the AI stops for that organisation until the 1st of next month (UTC), with "Your organisation has used this month's Estapath AI allowance…". Everything else keeps working.

**Platform cap (all organisations).** USD 20 a month by default (`AI_PLATFORM_MONTHLY_CAP_USD`). At 80% every active platform admin is emailed once that month. At 100% they are emailed again, and the AI stops for everyone until next month with "Estapath AI is unavailable right now…". The spend and level are on Platform admin → Health. To raise it, change the variable and restart the API.

**What is counted.** Every call is an `airuns` record: task, model, input and output tokens, cost in micro-dollars (rounded up), duration and outcome. That includes refused and failed calls, and blocked attempts (cost 0). `airuns` is append-only for the app user (§8) and expires after 400 days. Limits are checked before each call. Two calls started at the same moment near the limit can both go through, so a month can end a few cents over. The Anthropic spending limit is the hard stop.

**When Anthropic is down.** Each call times out after 30 s and is retried up to 3 times with backoff (on 408, 409, 429 and 5xx, including 529 overloaded). Then the user sees "Estapath AI is unavailable right now. Nothing was changed…", and the run is recorded with outcome `error`.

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

**Atlas (you).** Add `estatephotos` (`find`, `insert`, `update`) and `estateshares`, `estatepagevisits` (`find`, `insert`) to the `estapathTestApp` role (§8a). Until then the app works only because its current user is wider than §8 allows; the privilege check at start-up says so.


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

**Page speed.** With a Docker stack running (§3), `PERF_LABEL=<label> npm run perf:pages` in the frontend opens each main screen as the seeded owner, on a phone on slow 3G and on a desktop, and writes `perf-results/<label>-<project>.json`: time to main content, API calls and JavaScript per screen. Run it on the production-mode stack (`WALKTHROUGH_MODE=production`) for figures that mean anything.

**Optimistic screens.** Notes, stage moves, settings switches, AI suggestion decisions and import review choices show at once and are put back with the reason if the server refuses. Money never is: a payment, sale or refund shows only once the server has saved it.

## 15. Importing records (phase 5b)

**What it is.** Owner/Admin bring in buyers, sales and payments from an Excel (`.xlsx`) or CSV file, or from photos of a ledger book (up to 20 pages): **Import records** in the menu, or the button on an estate. Nothing is saved until the totals have been checked (the real operations, rolled back) and a person confirms. Design and decisions: [09-import-design.md](docs/architecture/09-import-design.md).

**The worker runs the jobs.** Reading the file, reading the rows, checking the totals, importing and undoing are jobs on the import itself (`importbatches.job`), claimed by the worker once a second, up to 3 at a time per worker. A job not heard from for 5 minutes (a worker that stopped) is taken over by the next one. The e2e server has no worker and sets `IMPORT_JOBS_IN_API=true`; never set it in production, where the API should answer requests only. If the worker is down, imports stay at "Reading the file…" and nothing else is affected.

**Files.** The uploaded sheet or photos are stored through the storage adapter (purpose `import_file`), so **the API and the worker must share the same storage**: with `STORAGE_DRIVER=local` both mount the same `STORAGE_LOCAL_DIR` (Docker Compose mounts `./.data/uploads` into both). Limits: a sheet up to `IMPORT_SHEET_MAX_BYTES` (5 MB), 60 MB once unzipped, 5,000 rows, 40 columns; photos up to `PHOTO_MAX_BYTES` each. `.xls` is refused; formulas are read as their saved results, never run.

**How long things are kept.** The import record and its totals: for good. The raw rows (personal data): 90 days after the import (D11), 7 days after an import is abandoned; a TTL index on `importrows.purgeAt` removes them. An import not touched for 7 days before confirmation is marked abandoned by the worker. Undo is offered for 30 days (D6) and refused once anything has happened to the imported records (a payment recorded by hand on an imported sale, a plan change, a cancelled sale, a refund or reversal).

**AI.** Mapping the columns (Sonnet 5.5), reading unclear cells (Haiku 5.5) and reading ledger photos (Opus 5.5) are metered like any AI call (§12): the organisation's allowance and the platform cap. Photos ask before reading when they would pass the allowance. Without the AI the columns are guessed from the headers, and the screen says so. The local stacks use the fake provider.

**Large files.** 320 buyers and 1,280 payments check in about 13 s and import in about 13 s with a local database; against the remote test database each takes about 15 minutes on a steady connection, and can pass 30 minutes when the connection stalls. The screen shows "Checking buyer 111 of 320" while it works.

**Database roles (you, §8a).** Add `importbatches` (`find`, `insert`, `update`) and `importrows` (`find`, `insert`, `update`, `remove`) to the `estapathTestApp` role. The app removes an abandoned import's rows; it never removes an import record.

**The walkthrough reset** removes imports into QA estates, their rows, files, and the buyers, sales and payments they created.
