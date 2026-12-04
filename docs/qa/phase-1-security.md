**File: `docs/qa/phase-1-security.md`**

# Phase 1 security audit (slice P1-SEC)

This covers everything built in Phase 1: sign-up, sign-in, teams, invitations, password reset, the platform console and support access. It records how each OWASP Top 10 risk is handled, the results of the dependency audit, the secret scan and the ZAP scan, and what is left for you.

Run on 4 December 2026, against both repos and the Docker stack in production mode (`docker compose --profile production`, RUNBOOK.md §3), using the `estapath-test` database.

## Summary

| Check | Result |
| --- | --- |
| OWASP Top 10 (2025) | Each item handled or listed under "Left for you" (below) |
| `npm audit` | Backend: 0 high or critical (2 moderate, development-only, below). Frontend: 1 critical fixed, now 0 |
| gitleaks, full history of both repos | 0 findings (backend 15 commits, frontend 18 commits) |
| OWASP ZAP baseline (web and API) | 0 high, 0 medium, 0 low after fixes (5 informational, explained below) |
| Phase 1 walkthrough, production mode and development mode | Phone (slow 3G) and desktop, 118 steps each: 116 passed, 0 failed, 2 with no screen (support-access and audit screens, coming in P1-QA2) |
| New tests | Backend: 34 more (170 in all). Frontend: 9 more end-to-end tests (25 in all) and 7 more unit tests (22 in all) |

## OWASP Top 10 (2025)

### A01 Broken Access Control

- **Tenant isolation is enforced below the code that uses it.** Every query on a company's data runs inside a request context, and the tenant plugin adds the company to every read and write. It refuses any query that names another company or has no company. There are 49 plugin tests across two companies, plus API isolation tests.
- **Roles and permissions** are checked on the server for every route (`requireRole`, `requirePermission`). The screens hide owner-only pages from reps (P1-QA), but the API is what enforces it.
- **Support access** is read-only, limited in time, granted to one named person, and recorded.
- **Platform sessions are separate.** Platform admins have their own cookies, tokens and secret, so a company session never opens the console, and the reverse.
- **CSRF.** The API refuses any write whose `Origin` is not the web app, and also any write marked `Sec-Fetch-Site: cross-site`. Cookies are `SameSite=Lax`.
  - Test: a signed-in owner's cookies sent from another origin can't change anything (`browserSecurity.test.ts`).

### A02 Security Misconfiguration

- **Web app headers** (`src/proxy.ts`, `src/lib/security.ts`):
  - A strict Content-Security-Policy with a fresh nonce for every request:
    - scripts need the nonce, and there is no `'unsafe-inline'` for scripts (development adds `'unsafe-eval'` for React's error overlay);
    - `connect-src` allows only this site and the API;
    - `frame-ancestors 'none'`, `object-src 'none'`.
  - Permissions-Policy turns off the camera, microphone, location, payment and USB.
  - Cross-Origin-Opener-Policy `same-origin`, X-Frame-Options `DENY`, nosniff, and `Referrer-Policy: no-referrer` (invitation links carry a token).
  - HSTS for one year, with subdomains, in production over HTTPS.
- **Every page is rendered per request, so it carries the nonce.**
  - A page prerendered at build time has no nonce, and the CSP blocks its scripts. That's why the root layout waits for the request, and the root `instant = false` turns off the static-shell check.
  - Side effect, found by the walkthrough: `/` had to become a real HTTP redirect in the proxy (a regression test is in `auth.spec.ts`).
- **API headers** (Helmet):
  - CSP `default-src 'none'; frame-ancestors 'none'` (the API serves JSON only);
  - X-Frame-Options `DENY`, nosniff, no `X-Powered-By`;
  - HSTS in production over HTTPS. A production-mode run on `http://localhost` sends no HSTS, so it can't pin your browser to HTTPS for localhost.
- **CORS.** Only the web app's own origin gets CORS headers. Any other origin gets none at all: the `cors` package used to send `Access-Control-Allow-Credentials` to every origin, and now it doesn't.
- **Production start-up refuses** each of these:
  - `SEED_PASSWORD`;
  - the test outbox;
  - in-memory email;
  - logged email on a real domain.

  `autoIndex` and `autoCreate` are off, internal errors return "Internal Server Error" with no stack, and logs are JSON. These rules are tested in `tests/utils/config.test.ts`.

### A03 Software Supply Chain Failures

- **Lockfiles.** Both repos commit `package-lock.json`, and the Docker images install with `npm ci`. The base image is `node:24-slim`.
- **`npm audit`:**

  | Repo | Before | After |
  | --- | --- | --- |
  | Frontend | 1 critical: `cross-spawn` 7.0.6 (command injection on Windows, through ESLint, development only) | 0 (`npm audit fix`, `cross-spawn` 7.1.2) |
  | Backend | 2 moderate: `nodemon` and its `minimatch` (development only) | Unchanged: the only fix npm offers is downgrading `nodemon` to 3.1.11. Not high or critical, and not in the production image (`npm prune --omit=dev`) |

- **Secret scan.** gitleaks 8.30.1 scanned each repo's whole git history and found nothing. To rerun it: `npm run scan:secrets` (install with `brew install gitleaks`).

### A04 Cryptographic Failures

- **Passwords** use bcrypt with cost 12. An unknown email is checked against a dummy hash of the same cost, so it takes as long as a wrong password.
- **Tokens:**
  - refresh and invitation tokens are 32 random bytes, stored as SHA-256;
  - emailed codes are stored as an HMAC with `HASH_SECRET`;
  - IP addresses are stored hashed;
  - the per-email limits store only an HMAC of the email.
- **JWTs** are signed with separate secrets for users and platform staff, from `.env`, and live 15 minutes.
- **Cookies** are `Secure` in production and `HttpOnly`, except the session hint cookie, which holds only "1". They're scoped to `COOKIE_DOMAIN`. This is tested by loading the cookie code with `NODE_ENV=production`.
- **Database.** The connection to Atlas uses TLS (`mongodb+srv`).

### A05 Injection

- **Every route validates its whole request (body, query and params) before its controller runs.** These parts used to be checked one at a time, so a route that took only a body never checked its query.
  - Unknown keys are refused everywhere, and a route that takes no input refuses any.
  - A route without a validator can't run: `wrapAsync` refuses it, and `tests/api/input.test.ts` walks Express's router and sends an unexpected key to every route.
- **Controllers read validated values** (`utils.input()`), never `req.query` or `req.params`.
- **MongoDB operators** such as `{"$gt": ""}` and `{"$ne": null}` are refused with 400 in every field of the auth, team, support and platform routes. So is `?search[$ne]=`. An operator as the email and password never signs anyone in. Mongoose `strictQuery` is on, and search text is escaped before it goes into a regular expression.
- **XSS:**
  - React escapes everything it shows, and there is no `dangerouslySetInnerHTML` anywhere.
  - Emails escape every value people type, and the invitation link too. That's tested for `<script>`, `onerror=` and `javascript:` values in every template.
  - In the browser, those values are typed into every text field (sign-up, company, invitation, support reason, platform company and owner name). Each comes back as plain text, no dialog opens and no element is created (`e2e/security.spec.ts`).
  - The nonce CSP is a second barrier.

### A06 Insecure Design

- Codes allow 5 attempts each, counted atomically before the comparison, and they expire.
- Reuse of a refresh token is detected: the session is ended and recorded.
- A company can never lose its last Owner/Admin, even when two owners change roles at the same moment.
- Reset and resend give the same answer whether or not an account exists.
- **Brute force has two layers:**
  - **Per IP address:** 100 auth requests per 15 minutes. It was 30; offices and mobile networks share addresses.
  - **Per email:** 10 failed sign-ins (staff sign-ins too), 10 code requests (sign-up and resend) or 10 reset requests in 15 minutes lock that email for 15 minutes, with "Too many … for this email. Please try again in 15 minutes."
  - The per-email lock applies whether or not an account exists, so it reveals nothing, and a successful sign-in clears the count. Tests: `tests/api/throttle.test.ts`.

### A07 Authentication Failures

- Passwords need at least 8 characters, with upper and lower case and a number.
- Sessions:
  - "Sign out everywhere", deactivation and password reset end every session at once;
  - signing out clears the forms (P1-QA);
  - Back after signing out shows nothing private.
- **Forms can't be sent before the page's JavaScript has loaded.** ZAP saw that the auth forms, sent by the browser itself, would put the email and password in the address. On slow 3G someone can tap the button that early. Submit buttons now stay disabled until the page is ready, and so does Enter (`e2e/security.spec.ts`).

### A08 Software or Data Integrity Failures

- The audit log is append-only. The plugin refuses updates and deletes, and the database user steps below withhold those rights too.
- Nothing deserialises untrusted data except JSON bodies, which are limited to 1 MB and must be objects.
- Scripts load only with the nonce, and the chunks they load come from the same site (`'strict-dynamic'`).

### A09 Security Logging and Alerting Failures

- **What's recorded.** Sign-ins, sign-outs, resets, team changes, support access and company suspensions are written to the audit log.
- **What request logs leave out.** They record method, path, status and time, never bodies. Emails and phone numbers are masked in log lines.
- **Logged email.** The log transport prints emails, codes included. Production start-up refuses it except on `http://localhost`.
- **No alerting yet.** Nothing raises an alarm on repeated lockouts or token reuse. See "Left for you".

### A10 Mishandling of Exceptional Conditions

- A global error handler returns a generic 500 in production. Malformed JSON gets a clear 400, and duplicate keys get 409.
- Tenant and append-only violations fail closed (500, logged).
- Team changes run in transactions and roll back as a whole.

## OWASP ZAP baseline

ZAP 2.17.1 ran a baseline scan (spider and passive scan; no attacks) against the production-mode stack: the web app on :3000 (87 URLs found by the spider, plus every page) and the API on :4000. ZAP ran from its standalone package with a baseline automation plan (requestor, spider, passive scan); ZAP itself was not added to either repo.

**Found and fixed:**

| Risk | Finding | Fix |
| --- | --- | --- |
| Low | `X-Content-Type-Options` missing on Next's static files and `/favicon.ico` (the proxy skips them) | Set in `next.config.ts` `headers()`; tested in `e2e/security.spec.ts` |
| Medium | "Absence of Anti-CSRF Tokens", reported after a first fix gave the auth forms `method="post"` | That first fix was replaced (next row): the forms have no method again. They never post to the server; the API's CSRF defence is the Origin check and `SameSite=Lax` (A01) |
| Informational, but real | "Sensitive information in URL": a sign-in form submitted by the browser itself (before the page's JavaScript loads) sends a GET with the password in the address | Submit buttons stay disabled until the page is ready, which also blocks Enter; tested with JavaScript off |

**Final scan (informational only, no action):**

| Finding | Why it's fine |
| --- | --- |
| Authentication Request Identified | ZAP noting where sign-in forms are |
| Content-Type Header Missing (5) | Redirect responses (307) with no body |
| Information Disclosure - Sensitive Information in URL | ZAP's own crawler built `?email=…&password=…` URLs from the form fields; the app never sends such a request (buttons disabled until ready, see above) |
| Modern Web Application | ZAP noting a JavaScript app |
| User Controllable HTML Element Attribute | The same crawler URLs; query values aren't written into the page (React escapes, and the forms ignore the query) |

## Production mode

`docker compose --profile production up --build -d --wait api-production worker-production web-production` runs the stack with `NODE_ENV=production`:
- the production web build;
- Secure cookies, checked over HTTP above;
- `autoIndex` off (the index sync runs first);
- JSON logs;
- `SEED_PASSWORD` and the test outbox refused.

Demo accounts come from `seed-test-accounts`, a one-off development-mode container that seeds the test database and exits before the production API starts. The production API never receives `SEED_PASSWORD` and would refuse to start with it.

The Phase 1 walkthrough passed in this mode (`WALKTHROUGH_MODE=production npm run walkthrough`): phone at slow 3G and desktop, 118 steps each, 116 passed, 0 failed, 2 with no screen. It found one regression on the way: once every page was rendered per request (for the nonce), `/` redirected inside the page instead of with HTTP 307, and signing in from there went back to the sign-in form. The proxy now redirects `/` itself, and the normal end-to-end suite runs against a production build so it would catch this (`auth.spec.ts`).

## Left for you

1. **Apply the Atlas steps in RUNBOOK.md §8a.** They create `estapath_app` and `estapath_migrate`, put `estapath_app` in `.env` instead of the full-rights user, and restrict Network Access to your IP. Then retire the full-rights user. I haven't changed Atlas.
2. **Rotate the MongoDB and Redis Cloud passwords.** Both connection strings were pasted into a chat earlier.
3. **Replace the placeholder secrets in your `.env`.** `JWT_SECRET`, `JWT_SECRET_PLATFORM_ADMIN` and `HASH_SECRET` in your local `.env` are still the placeholder values from `.env.example`, which is public in the repo, so anyone could sign tokens for your test stack. Give each its own random value (`openssl rand -base64 48`). Existing sessions and emailed codes stop working, which is fine on a test database. Every real environment must have its own values.
4. **Multi-factor sign-in for platform staff.** They can read any company's team under a grant and suspend companies. A second factor (authenticator app) is the main remaining gap for staff accounts. Which phase?
5. **Lockouts can be used to annoy.** Anyone who knows an email can lock it for 15 minutes by failing 10 times. This is the usual trade-off of a per-account limit, and the account can still reset its password. Acceptable, or should a lockout also email the owner?
6. **Breached passwords.** New passwords aren't checked against known-breached lists (for example, the k-anonymity range API of Have I Been Pwned). Add it?
7. **Alerting.** Repeated lockouts, refresh-token reuse and tenant violations are recorded but alert no one. Monitoring comes with the deployment work: where should alerts go?
8. **HSTS preload.** HSTS is sent without `preload`. Submitting the domain to the browser preload list is a one-way door, so it should wait until the production domain is final.
9. **`nodemon` (moderate, development only).** The only fix npm offers is a downgrade, so it's left until a fixed version is released.
