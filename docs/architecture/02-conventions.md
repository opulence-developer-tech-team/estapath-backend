**File: `docs/architecture/02-conventions.md`**

# 02 — Your conventions, mapped

Estapath follows two reference codebases. Every new module, route and screen is copied from the matching file in them.

| Side | Reference | Estapath folder |
| --- | --- | --- |
| Backend | `onaaga/onaaga-backend/src` (Express) | `estapath-backend/` |
| Frontend | `conversion-tool/src` (Next.js, client side only; its `lib/server` is not used because the API is a separate Express app) | `estapath-frontend/` |

Where a spec requirement forces a change to the convention, the change is listed in **§3 Deviations** and in the open questions (Q-numbers). Everything else is copied as is.

---

## 1. Backend convention (from onaaga-backend)

### 1.1 Project shape

| Item | Convention | Reference file |
| --- | --- | --- |
| Package manager | npm, `package-lock.json` | `package.json` |
| Language/module | TypeScript `strict`, CommonJS, `rootDir ./src`, `outDir ./dist` | `tsconfig.json` |
| Scripts | `dev: nodemon src/server.ts`, `build: npx tsc`, `start: node dist/server.js`, `seed:*: ts-node src/scripts/*.ts`, `db:sync-indexes` | `package.json` |
| Entry | `server.ts` connects the DB (and Redis), calls `app.listen`, handles graceful shutdown on SIGTERM/SIGINT with a 10 s timeout | `src/server.ts` |
| App | `app.ts` builds the Express app with no `listen`, so tests can import it: `trust proxy`, compression, Helmet, global rate limit, CORS with `credentials: true`, `express.json` with `rawBody` capture, malformed-JSON handler, request logging, routers under `/api/v1/<kebab-name>`, health check, 405 handler, 404 handler, global error handler (E11000 → 409; no stack traces in production) | `src/app.ts` |
| Config | `src/config/index.ts`: `dotenv`, `getEnv(key, default?)` throws when a variable is missing, one exported `config` object grouped by area (`app`, `db`, `jwt`, `mail`, `storage`, `redis` …), `AppEnvironment` enum | `src/config/index.ts` |
| Infra singletons | `config/db.ts` (`connectDB`), `config/redis.ts` (class with `connect/getClient/disconnect/healthCheck`, singleton + convenience exports) | `src/config/*.ts` |
| Docker | Multi-stage `Dockerfile` (node:20-alpine, `npm ci`, non-root user, `dumb-init`, HEALTHCHECK on `/api/v1/health`), `docker-compose.yml`, `Makefile` with `up/down/logs/test/health` | root files |
| Secrets | `.env` (git-ignored) + `.env.example` committed | `.env.example` |

### 1.2 Module layout

One folder per domain module, **camelCase** names (`bankAccount`, `refreshToken`, `notificationLog`). Each module has the files it needs, from this fixed set:

| File | Holds | Pattern |
| --- | --- | --- |
| `enum.ts` | String enums, PascalCase keys, snake_case values (`IncompleteOnboarding = "incomplete_onboarding"`) | `auth/enum.ts` |
| `interface.ts` | `IThing extends Document` for each entity (with `_id`, `createdAt`, `updatedAt`), input interfaces (`ICreateUserInput`), response shapes | `passenger/interface.ts` |
| `entity.ts` | `new Schema({...}, { timestamps: true })`, field options inline (`type, required, enum: Object.values(E), index, trim, lowercase, default`), compound indexes via `schema.index(...)` with a comment saying which query each serves, `mongoose.model<IThing>("Thing", schema)` | `passenger/entity.ts`, `transaction/entity.ts` |
| `validator.ts` | `class XValidator` whose methods are Express middleware: build a `Joi.object(...)` with custom `.messages({...})`, validate `req.body` / `req.query` / `req.params`, on error return `utils.customResponse({ status: 400, message: MessageResponse.Error, description: error.details[0].message, data: null })`, otherwise `next()`. Exported as a singleton `xValidator` | `auth/validator.ts`, `transaction/validator.ts` |
| `service.ts` | `class XService` with the database work only (create/find/update), takes an optional `ClientSession`; exported singleton `xService` | `passenger/service.ts` |
| `controller.ts` | `class XController`; each method `(req: CustomRequest, res: Response)` reads the body as a typed interface, calls services, returns `utils.customResponse({...})`. Multi-document writes use a Mongoose session. Exported singleton `xController` | `auth/controller.ts` |
| `router.ts` | `export const XRouter = Router()`; routes as `XRouter.post("/path", [middleware…, validator], utils.wrapAsync(xController.method.bind(xController)))`; `XRouter.use(isAuth, …)` above the protected routes; JSDoc `@route/@desc/@access` blocks | `transaction/router.ts`, `wallet/router.ts` |
| `constants.ts` | Display maps such as `Record<Enum, {title, subtitle}>` | `transaction/constants.ts` |

### 1.3 Shared code

| Item | Convention | Reference |
| --- | --- | --- |
| Responses | Always `{ message, description, data }` through `utils.customResponse({ res, status, message, description, data })`. `message` is a `MessageResponse` enum value (`success`, `error`, `verify_email`, `suspended`, …) that the frontend branches on | `utils/index.ts`, `utils/enum.ts` |
| Async errors | `utils.wrapAsync(fn)` forwards rejections to the global error handler | `utils/index.ts` |
| Request typing | `CustomRequest extends Request` with what the auth middleware attaches (`userId`, `userType`) | `utils/interface.ts` |
| Middleware | One file per guard in `src/middleware/` (`is_auth.ts`, `is_verified.ts`, `is_admin.ts`), each returning `customResponse` 401/403 or calling `next()`; `GeneralMiddleware` class for Helmet, rate limiting and 405 | `middleware/*.ts` |
| Utilities | Class singletons: `authUtil` (bcrypt hash/compare, JWT sign), `currencyUtil` (minor ↔ major units, display), `uploadUtil` (multer memory storage, type and size filters, clean 400 on multer errors), `commonValidator.objectId` | `utils/*.ts` |
| Email | `utils/email.ts`: Gmail SMTP in development, ZeptoMail HTTP API in production, Resend fallback; HTML templates in `utils/template.ts` with brand constants | `utils/email.ts`, `utils/template.ts` |
| Logging | `Logging.info/warn/error` static class | `utils/loggin.ts` |
| Money | Integer minor units (`amount: Number // Stored in Minor Units (Kobo)`), conversions only through `currencyUtil` | `transaction/entity.ts`, `utils/currency.ts` |
| Transactions | `const session = await mongoose.startSession(); session.startTransaction(); try { …; await session.commitTransaction() } catch { await session.abortTransaction(); throw } finally { session.endSession() }`; `Model.create([doc], { session })` | `wallet/service.ts` |
| Webhooks | Public routes declared **before** `Router.use(isAuth)`, raw body captured for signature checks, idempotency by looking up the reference inside the transaction | `wallet/router.ts`, `wallet/service.ts` |
| Auth tokens | Short-lived JWT access token + refresh token stored hashed in a `RefreshToken` collection with `expiresAt` (TTL index) and `revokedAt` | `refreshToken/*` |
| OTP flow | OTP + expiration + `lastOtpSentAt` on the user document, 30 s resend cooldown, "always succeed" response on password-reset requests (no email enumeration) | `auth/controller.ts` |
| Separate admin | Platform staff live in their own `Admin` collection with their own JWT secret and middleware (`isAdminAuth`, `isAdminVerified`), routes under `/api/v1/admin` | `admin/*`, `middleware/isAdminAuth.ts` |
| Seeds and index sync | `src/scripts/seed*.ts` connect, check for existing data, create, log credentials; `db:sync-indexes` script | `scripts/seedAdmin.ts` |

### 1.4 Naming in the database

- Model names: PascalCase singular (`Passenger`, `RefreshToken`).
- Fields: camelCase; references end in `Id` (`walletId`, `tripId`, `userId`) with `ref: "Model"`.
- Timestamps: `{ timestamps: true }`; append-only records use `{ timestamps: { createdAt: true, updatedAt: false } }` (as `Transaction` does).
- Enum fields: `enum: Object.values(SomeEnum)`.

---

## 2. Frontend convention (from conversion-tool)

### 2.1 Project shape

| Item | Convention | Reference |
| --- | --- | --- |
| Framework | Next.js 16 App Router, React 19, Tailwind v4 via `@tailwindcss/postcss` + turbopack loader, `cacheComponents` | `package.json`, `next.config.ts` |
| Path alias | `@/*` → `src/*` | `tsconfig.json` |
| Route groups | `(auth)`, `(dashboard)`, `(landing)` with their own `layout.tsx`; a page file only composes components (`<AuthFlow mode={AuthMode.SignIn} />`) | `src/app/(auth)/sign-in/page.tsx` |
| Edge guard | `src/proxy.ts` (Next 16's renamed middleware): redirects signed-out visitors from protected pages to sign-in with `redirectTo`, blocks cross-site writes, adds security headers | `src/proxy.ts` |
| Next.js docs | `AGENTS.md` requires reading `node_modules/next/dist/docs/` before writing code, since this Next.js version has breaking changes | `AGENTS.md` (already in estapath-frontend) |

### 2.2 Folder roles

| Folder | Holds | Pattern |
| --- | --- | --- |
| `components/<area>/<screen>/` | PascalCase `.tsx`, one component per file, `"use client"` only where needed | `components/dashboard/dashboard/*` |
| `components/shared/` | `Button`, `Input`, `Modal`, `ErrorModal`, `RequestErrorModal`, `Checkbox`, `DropdownInput`, `Shimmer`, `SmartImage`, `ClientProvider`… | `components/shared/*` |
| `components/layout/` | Headers, footers per route group | `components/layout/*` |
| `hooks/` | `useHttp` (wrapper of `lib/axios.ts`: `isLoading`, `error`, `sendHttpRequest({ requestConfig, successRes, errorRes })`, prepends `/api/v1`, 401 → save path in `sessionStorage` and redirect to sign-in), `useRequestError` (shows a failed request in the page's single error modal with "Try again"), feature hooks (`useConversions`) that load into Redux | `hooks/useHttp.ts` |
| `lib/` | `axios.ts` (one instance, timeout, `Accept: application/json`), `utils.ts` (`cn` = `clsx`). Since Phase 8.1 `axios.ts` is our own code over `fetch` with the same promises, and `tailwind-merge` is only a test's tool (18 §A3) | `lib/axios.ts`, `lib/utils.ts` |
| `store/redux/` | `makeStore()` per tab (never module-level), `combineReducers`, one folder per slice `<name>-slice/index.ts` exporting `xActions` and the slice; nothing persisted | `store/redux/index.ts` |
| `constants/` | API paths relative to `/api/v1` as `as const` objects (`AUTH_API.LOGIN`, `CONVERSION_API.DETAIL(id)`), routes, limits, storage keys, polling intervals | `constants/auth.ts`, `constants/conversion.ts` |
| `resources/` | All UI copy, typed (`authFormContent: Record<AuthMode, AuthFormContent>`, status label maps) | `resources/auth.ts`, `resources/dashboard.ts` |
| `types/` | `*.d.ts` per area: props interfaces, API payload types, slice state; `http.d.ts` has `HttpRequestConfigProps` and `ApiErrorBody` | `types/*.d.ts` |
| `utils/` | `enum.ts` (frontend enums, each backend mirror commented "Mirrors X in …"), small helpers (`auth.ts` redirect-after-login in `sessionStorage` with try/catch) | `utils/enum.ts`, `utils/auth.ts` |
| `assets/` | `icons/*.svg`, `images/`, imported as static images | `assets/icons/*` |

### 2.3 Style rules seen in the code

- Colours are Tailwind theme tokens named after their hex value (`--color-c0a0a0a` → `text-c0a0a0a`); fonts are utility classes (`font-nunito-500`).
- Mobile-first classes with `md:` overrides; `h-dvh` layouts.
- Forms read `FormData` on submit, validate instantly on the client "for feedback", and treat the API as the source of truth.
- Comments explain *why* in plain sentences above the line.
- Accessible markup: `aria-label`, `aria-busy`, `aria-live`, focus management.

---

## 3. Deviations the spec forces (each needs your approval)

| # | Convention | Spec requirement | Proposal | Q |
| --- | --- | --- | --- | --- |
| D1 | Two separate apps, npm | pnpm monorepo `apps/web`, `apps/api`, `packages/shared` | **Approved (Q1):** two separate git repositories, `estapath-backend` and `estapath-frontend`, npm in each. Shared project files (spec, progress, runbook, docs) and `docker-compose.yml` live in the backend repo; compose builds the web app from `FRONTEND_PATH` (default `../estapath-frontend`). Shared enums are mirrored in the frontend's `utils/enum.ts` with "Mirrors … in estapath-backend/…" comments. Adapters live in backend modules (`channel/`, `leadSource/`, `telephony/`, `llm/`) instead of `packages/shared/*`. Each slice is committed in both repos with the same message prefix | Q1 |
| D2 | Joi for input | Zod for every external input | Joi for HTTP bodies, queries and webhooks (your convention); Zod only for LLM outputs, where the spec's structured-output validation needs it | Q2 |
| D3 | Bearer JWT + refresh token in the body (built for mobile apps) | Secure sessions for a web app | Same two-token design, but both tokens are sent as `httpOnly`, `Secure`, `SameSite=Lax` cookies; the refresh token is stored as a SHA-256 hash so it can be looked up directly (onaaga's bcrypt hash only lets the newest token work, which breaks a second device) | Q11 |
| D4 | 4-digit OTP stored in plain text | Staff email verification, invitations, password reset | 6-digit OTP stored hashed, 5-attempt limit, 10-minute expiry, 30 s resend cooldown (kept). Invitations use a one-time link token (hashed), because the invitee has no password yet | Q12 |
| D5 | `Logging` prints coloured text to the console | Structured JSON logs, masked phone numbers, no message bodies or receipts at info level | Keep the `Logging.info/warn/error` API; output JSON in production with a `mask` helper; coloured output stays in development | Q8 |
| D6 | `startSession` / `startTransaction` / commit / abort | Every money operation in a transaction, safe under concurrency | A `transactionUtil.run(fn)` helper using `session.withTransaction(...)`, which retries transient write conflicts automatically; same call shape in services | — |
| D7 | Cloudinary uploads with public URLs | Private files in S3-compatible storage. Only our API reads them, and no link to storage is given out (owner, 29 December 2026, doc 18 §F2) | `storageUtil` with an S3-compatible adapter (private bucket) and a local-folder adapter for development | Q9 |
| D8 | Nigeria hard-coded (`NIGERIAN_PHONE_VALIDATOR`, `NIGERIAN_STATES`, `formatNairaForDisplay`) | Nothing country-specific hard-coded | `libphonenumber-js` with the organisation's country as default; states, title documents, payment methods from market config; currency formatting with `Intl.NumberFormat(locale, { currency })` and the currency's own decimal places | — |
| D9 | No tests in either codebase | Tests for every slice; transaction and tenant-isolation tests | Backend: Vitest + Supertest + `mongodb-memory-server` running a replica set (transactions work). Frontend: Playwright for end-to-end checks on a phone-sized viewport | Q10 |
| D10 | One `redis` client | BullMQ queues | BullMQ needs `ioredis`; queues and workers live in `src/queue/`, a separate `worker.ts` entry runs them | — |
| D11 | Copy in `resources/*.ts` | i18n layer, English first | `resources/en/<area>.ts` (same typed objects), `resources/index.ts` picks the language from the organisation's locale; numbers, money and dates through one `format` util using `Intl` | Q30 |
