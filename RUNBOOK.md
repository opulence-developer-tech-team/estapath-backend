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

Stop with `docker compose down`. Add `-v` to also delete the database volume.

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

Startup refuses `SEED_PASSWORD` and `ENABLE_TEST_OUTBOX` in production.

## 6. Tests

```bash
npm test               # unit + API tests on an in-memory replica set; Docker not needed
npm run typecheck
```

- `tests/plugins`: tenant isolation (every Mongoose read and write path across two organisations), append-only, soft delete and the audit scope rule.
- `tests/utils`: transactions (rollback, retry, giving up with 409), market config, and the login dummy hash's cost.
- `tests/api`: sign-up, login and logout, refresh rotation, password reset, emailed-code attempt limits under concurrent guesses, team and roles, invitations, platform admin, support access, isolation over HTTP, and seed logins for each role.
- `tests/static`: source rules. No `Model.collection.*` driver calls, no raw DB handles, and `process.env` only in `src/config/index.ts`.

Frontend end-to-end tests: see `estapath-frontend/README.md`.

### Reading emails in development and tests

With `MAIL_TRANSPORT=log` (the default locally), emails are written to the API log. With `MAIL_TRANSPORT=memory` and `ENABLE_TEST_OUTBOX=true` (set by `npm run dev:memory`), `GET /api/v1/test-support/outbox?email=<address>` returns the latest email's code or link. To send real emails in development, use `MAIL_TRANSPORT=gmail` with `GMAIL_USER` and a Gmail app password.

## 7. Indexes and migrations

- **Indexes** are declared on the schemas. `npm run db:sync-indexes` builds them and drops ones no schema declares. Run it at every deploy; `autoIndex` is off in production. Docker Compose runs it on start.
- **Data migrations** use migrate-mongo: `npm run db:migrate`, `npm run db:migrate:status`. Files live in `migrations/`. Migrations are the only code allowed to use driver calls (`Model.collection.*`).

## 8. Database users (production; correction 8)

Production uses three MongoDB users. Create them as an administrator in mongosh, with the database name `estapath`.

**1. `estapath_migrate`**: index sync and migrations only. Its connection string goes in `MIGRATION_MONGODB_URI`.

```js
use estapath
db.createUser({ user: "estapath_migrate", pwd: passwordPrompt(), roles: [{ role: "readWrite", db: "estapath" }, { role: "dbAdmin", db: "estapath" }] })
```

**2. `estapath_app`**: the API and the worker (`MONGODB_URI`). It can read, insert, update and delete in every collection except the append-only ones, where it can only read and insert. It cannot manage indexes or collections.

```js
use estapath
const appendOnly = ["auditevents" /* Phase 4 adds: "ledgerentries", "paymentevents", … */];
const writable = ["organizations", "users", "sessions", "invitations", "platformadmins", "supportaccessgrants"];
db.createRole({
  role: "estapathApp",
  privileges: [
    ...writable.map((c) => ({ resource: { db: "estapath", collection: c }, actions: ["find", "insert", "update", "remove"] })),
    ...appendOnly.map((c) => ({ resource: { db: "estapath", collection: c }, actions: ["find", "insert"] })),
  ],
  roles: [],
});
db.createUser({ user: "estapath_app", pwd: passwordPrompt(), roles: ["estapathApp"] });
```

Each phase that adds a collection also adds it to the right list above, then runs `db.updateRole("estapathApp", …)`.

**3. Anonymisation** (Phase 9) runs as `estapath_app`. It only updates collections the app user can already update (`users`, buyers, payment parties). It never needs rights on append-only collections, so it has no user of its own.

## 9. Health

- `GET /api/v1/health` returns database and Redis status (public, and used by the Docker health check).
- `GET /api/v1/platform-admin/health` returns the same, for signed-in platform admins.

## 10. Troubleshooting

| Symptom | Fix |
| --- | --- |
| `MongoDB must run as a replica set` | Point `MONGODB_URI` at Atlas (always a replica set), use `npm run dev:memory`, or start `mongod --replSet rs0` and run `rs.initiate()` |
| API can't reach Atlas (timeout) | Add your IP in Atlas → Network Access |
| `Environment variable X is missing!` | Copy `.env.example` to `.env` and fill it in |
| Docker: `failed to connect to the docker API` | Start Docker Desktop |
| Login works but every request returns 401 | The web app and API must be on the same site (both `localhost`, or `app.` and `api.` under `COOKIE_DOMAIN`) |
| 403 "Requests must come from the Estapath app" | Add the web app's origin to `CORS_ORIGIN` |
