**File: `docs/architecture/06-folder-structure.md`**

# 06 — Folder structure

Q1 (decided 3 December 2026): **two separate git repositories**, side by side. The `estapath/` folder above them is only a local folder for arranging the projects; it is not a repository and nothing depends on it.

```
estapath/                        # local folder only, not a repo
├── estapath-backend/            # git repo 1: API, worker, shared project files, docker-compose.yml
└── estapath-frontend/           # git repo 2: Next.js app (keeps its original create-next-app history)
```

- Shared project files (`PROJECT_SPEC.md`, `PROGRESS.md`, `RUNBOOK.md`, `docs/`) live in the backend repo. The frontend's `README.md` points there.
- `docker-compose.yml` lives in the backend repo and starts MongoDB (single-node replica set), Redis, api and worker, and builds the web app from `${FRONTEND_PATH:-../estapath-frontend}`. `docker compose up` from `estapath-backend/` starts everything.
- Each repo has its own `.gitignore` (`.env*`, `*service-account*.json`, `*.pem` excluded before the first commit), `.env.example`, `.nvmrc` (24) and `Dockerfile`.
- Each slice is committed in both repos with the same message prefix (`P1-S2 sign-up`); `PROGRESS.md` records both commit hashes per slice.
- Shared enums are mirrored in the frontend's `src/utils/enum.ts` with `// Mirrors X in estapath-backend/src/<module>/enum.ts` comments.

## Backend (`estapath-backend/`, onaaga convention)

```
estapath-backend/
├── PROJECT_SPEC.md  PROGRESS.md  RUNBOOK.md   # shared project files (Q1)
├── docs/architecture/                # this package
├── docker-compose.yml                # mongo (replica set), redis, api, worker, web (from FRONTEND_PATH)
├── package.json  tsconfig.json  nodemon.json  Dockerfile  Makefile  .env.example  .nvmrc
├── vitest.config.ts
├── migrate-mongo-config.ts
├── migrations/                       # versioned schema/index migrations
├── config/markets/NG.json            # market config (spec §2a path), validated with Joi at startup
├── playbook/NG/*.md                  # (P10; read by AI from P5) sales playbook per market
├── playbook/examples/*.md            # example conversations for prompts and evals
├── evals/                            # (P10) scripted buyer conversations + runner
├── tests/                            # mirrors src modules: tests/auth/login.test.ts …
│   └── helpers/                      # replica-set DB, app factory, seed builders, two-org fixtures
└── src/
    ├── server.ts                     # connect DB/Redis, listen, graceful shutdown (as onaaga)
    ├── worker.ts                     # (P4+) BullMQ workers: reminders, AI jobs, imports, webhooks
    ├── app.ts                        # Express app, middleware, routers, 404/405/error handlers
    ├── config/
    │   ├── index.ts                  # getEnv + config object
    │   ├── db.ts  redis.ts
    │   ├── queue.ts                  # (P4) BullMQ queue definitions
    │   └── market.ts                 # loads and validates config/markets/*.json
    ├── middleware/
    │   ├── general.ts                # Helmet, rate limits, 405 (as onaaga)
    │   ├── is_auth.ts                # reads access cookie → req.userId, req.organizationId, req.role
    │   ├── is_verified.ts            # email verified, user active, organisation active
    │   ├── require_role.ts           # requireRole(Role.OwnerAdmin)
    │   ├── require_permission.ts     # requirePermission(Permission.VerifyPayments)
    │   ├── same_origin.ts            # rejects cross-site writes
    │   ├── idempotency.ts            # (P4) Idempotency-Key on money POSTs
    │   └── isPlatformAdminAuth.ts    # separate secret, as onaaga's isAdminAuth
    ├── plugins/
    │   ├── tenant.ts                 # organisation scoping guard for every tenant model
    │   ├── appendOnly.ts             # blocks update/delete on financial and audit models
    │   └── softDelete.ts             # deletedAt/deletedBy + default filter
    ├── utils/
    │   ├── index.ts  enum.ts  interface.ts  validator.ts      # as onaaga
    │   ├── auth.ts                   # hashing, JWT, token hashing, cookie options
    │   ├── loggin.ts                 # Logging with JSON output + mask()
    │   ├── transaction.ts            # transactionUtil.run(fn) with withTransaction retries
    │   ├── money.ts                  # minor units, ISO 4217 exponents, Intl formatting (replaces currency.ts)
    │   ├── phone.ts                  # libphonenumber-js, E.164 with org default country
    │   ├── date.ts                   # time zones, calendar due dates, quiet hours
    │   ├── email.ts  template.ts     # as onaaga
    │   ├── upload.ts                 # (P4) multer, MIME sniffing, size limits
    │   ├── storage.ts                # (P4) S3-compatible / local adapters, read only through the API
    │   └── secretBox.ts              # (P9) encrypt tokens at rest
    ├── scripts/
    │   ├── seed.ts                   # grows each phase (§11 seed complete from P4)
    │   ├── seedPlatformAdmin.ts
    │   └── sync_indexes.ts
    │
    │   ── modules (each: router, controller, service, validator, entity, interface, enum[, constants]) ──
    ├── auth/                 (P1) sign-up, verify email, login, refresh, logout, password reset; signUpBrowser.ts: the
    │                              cookie of the browser that signed up (P8.2)
    ├── googleSignIn/         (P8.2, design in 19-first-hour-design.md) client.ts (Google's answer and every check on
    │                              it), service.ts (the start and the return), finish.ts (the finishing page)
    ├── setup/                (P8.2) a new company's steps and checklist, worked out from its records
    ├── organization/         (P1) organisation settings, market defaults
    ├── user/                 (P1) team, roles, permissions, deactivate
    ├── session/              (P1)
    ├── invitation/           (P1)
    ├── platformAdmin/        (P1) platform login, organisations list, create org, system health
    ├── supportAccess/        (P1)
    ├── auditEvent/           (P1) write helper + Owner/Admin audit view
    ├── health/               (P1) /api/v1/health (DB, Redis, queue)
    ├── market/               (P1) public list of available markets for sign-up
    │                         (P2) GET /organizations/current/market (in organization/): the organisation's
    │                              regions, size units, title documents and payment methods for the estate screens
    ├── estate/  unit/  paymentPlan/  propertyInfo/                          (P2)
    ├── buyer/  buyerContact/  attribution/  campaign/  trackedLink/  timeline/  inspection/  counter/  export/   (P3)
    ├── sale/  schedule/  payment/  ledger/  storedFile/  idempotency/  collections/                        (P4)
    ├── llm/                  (P5a) provider interface + anthropic adapter + fake provider + promptBuilder
    │                              + golden rules + Zod schemas + output validation + pricing
    ├── ai/                   (P5a) the gate (readiness), limits and spend alerts, context, the runner,
    │                              and the /ai routes (estate switch, impact, suggest, suggestions, usage)
    ├── aiSuggestion/  aiRun/                                                (P5a)
    ├── estatePhoto/          (10 Dec) photo upload (sniff, strip metadata, phone/full/share sizes), read
    ├── estatePage/           (10 Dec) the public estate page view, visits, WhatsApp taps, shares, stats;
    │                              /public/estate-pages routes; propertyInfo/media.ts holds the video host allowlist
    ├── aiImport/             (P5b, design in 09-import-design.md)   receipt/ (P5c)   chatImport/ (P5d)
    │                         (5d, design in 13-chat-notes-design.md) chatImport/: parse.ts (the export formats),
    │                              zip.ts, mask.ts, pack.ts (what the model reads), read.ts (the code checks of
    │                              the answer), decide.ts (accept, edit, reject), phrases.ts (stop phrases by
    │                              market), jobs.ts (save and read in the worker); buyer/optOut.ts (marked and
    │                              undone); inspection/outcome.ts (Fill in with AI: masked note, checks, draft)
    ├── dailyList/            (P6, design in 15-daily-list-design.md) GET /daily-list and one buyer's row, worked out
    │                              live: rules.ts (reason, order, main action; pure), lines.ts (the reason in words),
    │                              brief.ts, followUp.ts; no collection of its own
    ├── buyerMessage/         (P6) the message for a buyer: message.ts (the plain one, from templates), draft.ts,
    │                              prompt.ts and checks.ts (Estapath AI's wording, checked by code), service.ts
    │                              ("Did you send it?" and "I didn't send this"); routes are under /buyers/:id
    ├── reminder/             (P6) eligibility.ts: whether an instalment may be reminded about (pure); P9 adds sending
    │                              buyer/contactGate.ts answers "may we contact this buyer?" for all of them
    ├── issuedReceipt/        (P7b, design in 17-receipts-and-inspection-days-design.md) the receipt we give a buyer:
    │                              number.ts, truth.ts (is it still true), layouts/v1.ts (the approved file),
    │                              words.ts (as text), telling.ts (told it is no longer valid)
    ├── buyerStatement/       (P7b) a buyer's statement as at a day, worked out live; no collection of its own
    ├── inspectionDay/        (P7b) a group day: marks.ts (Came, Didn't come, undo, closing), telling.ts (who must
    │                              be told), messages.ts; the visits themselves stay in inspection/
    ├── dashboard/  metrics/  baseline/                                      (P7, one aggregation module)
    ├── channel/              (P9) messaging adapter interface
    │   ├── whatsapp/  simulator/                                            (P9)
    │   ├── messenger/  instagram/  sms/                                     (P11)
    ├── leadSource/           (P9) lead-source adapter interface
    │   ├── metaLeadAds/                                                     (P9)
    │   ├── tiktok/  snapchat/                                               (P12)
    ├── webhook/  outboundMessage/  messageTemplate/  messageCost/  consent/  reminder/   (P9)
    ├── modeB/  handover/  qualification/                                    (P10)
    ├── contactMerge/                                                        (P11)
    └── telephony/            (P12) telephony adapter interface + provider adapter
```

## Frontend (`estapath-frontend/`, conversion-tool convention)

```
estapath-frontend/
├── README.md                         # points to the backend repo for the spec, progress and runbook
├── Dockerfile  .env.example  .nvmrc  # builds and deploys on its own
├── AGENTS.md  package.json  next.config.ts  tsconfig.json  eslint.config.mjs  postcss.config.mjs
├── playwright.config.ts              # phone viewport first
├── e2e/                              # end-to-end tests per slice: auth.spec.ts, buyers.spec.ts …
├── public/
└── src/
    ├── proxy.ts                      # signed-out redirect, security headers, cross-site write block
    ├── app/
    │   ├── layout.tsx  globals.css   # theme tokens (hex-named colours), fonts
    │   ├── (auth)/                   (P1) sign-up, sign-in, verify-email, forgot-password, reset-password, accept-invite
    │   ├── (app)/                    # signed-in shell: bottom navigation on phones, sidebar on md+
    │   │   ├── today/                (P6) rep home: daily action list
    │   │   ├── dashboard/            (P7) owner home  (P1: placeholder home per role)
    │   │   ├── settings/organization/  settings/team/  settings/security/    (P1)
    │   │   ├── estates/  estates/[id]/  property-info/                       (P2)
    │   │   ├── buyers/  buyers/[id]/  campaigns/  inspections/              (P3)
    │   │   │   buyers/[id]/chat-import/ and buyers/[id]/messages/        (5d) import, who is who, review; imported messages
    │   │   ├── sales/[id]/  payments/  payments/unmatched/  collections/    (P4)
    │   │   ├── suggestions/  imports/                                        (P5)
    │   │   └── channels/  templates/                                         (P9+)
    │   └── (platform)/platform/      (P1) platform admin: login, organisations, health
    ├── components/
    │   ├── shared/                   Button, Input, Modal, ErrorModal, RequestErrorModal, Money, PhoneInput, DateText, BottomNav …
    │   ├── layout/                   app shell, auth header
    │   ├── auth/  settings/  platform/                                       (P1)
    │   └── estates/  buyers/  sales/  payments/  suggestions/  actionList/  dashboard/  …  (later phases)
    ├── hooks/                        useHttp, useRequestError, useSession, useOrganization, feature hooks
    ├── lib/                          axios.ts (our own request layer over fetch: NEXT_PUBLIC_API_URL, cookies, time limits, one refresh), utils.ts (cn: clsx)
    ├── store/redux/                  index.ts (makeStore), session-slice, organization-slice, request-errors-slice, then one slice per feature
    ├── constants/                    auth.ts, organization.ts, user.ts … (API paths, routes, limits)
    ├── resources/
    │   ├── index.ts                  # picks the language from the organisation's locale
    │   └── en/                       auth.ts, settings.ts, shared.ts …
    ├── types/                        http.d.ts, shared.d.ts, auth.d.ts, organization.d.ts …
    └── utils/                        enum.ts (mirrors backend enums), auth.ts, format.ts (Intl money/date/phone)
```
