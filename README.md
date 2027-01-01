**File:** `estapath-backend/README.md`

# estapath-backend

**Estapath: the AI sales and collections assistant for property developers.**

This is its API (Express 5, Mongoose 9) and the home of the project's documents. The web app is in **estapath-frontend**; clone both side by side.

- [PROJECT_SPEC.md](PROJECT_SPEC.md): what Estapath is, its phases and decisions
- [PROGRESS.md](PROGRESS.md): what is built
- [RUNBOOK.md](RUNBOOK.md): how to run, test, seed and check it
- [docs/architecture/](docs/architecture/README.md): the designs

## Start

```bash
nvm use              # Node 24
npm ci
npm run dev:memory   # the API on :4000 with demo accounts; no Docker, no database to set up
```

Then start the web app (its README). `docker compose up` runs everything together (RUNBOOK §3).

## Checks

```bash
npm run typecheck
npm test
```
