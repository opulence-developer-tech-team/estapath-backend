import dotenv from "dotenv";
import path from "path";
import { LogFormat, LogLevel, MailTransport, StorageDriver } from "../utils/enum";
import { AiModel, AiTask, LlmProviderName } from "../llm/enum";

export enum AppEnvironment {
  PRODUCTION = "production",
  DEVELOPMENT = "development",
  TEST = "test",
}

const envFile = path.resolve(process.cwd(), `.env`);

// Tests take their settings from vitest.config.mts only, never from a
// developer's .env.
if (process.env.NODE_ENV !== AppEnvironment.TEST) {
  dotenv.config({ path: envFile, quiet: true });
}

const getEnv = (key: string, defaultValue?: string): string => {
  const value = process.env[key] || defaultValue;
  if (!value) {
    throw new Error(`Environment variable ${key} is missing!`);
  }
  return value;
};

// Optional settings (mail provider keys, Redis in Phase 1): empty when unset.
const getOptionalEnv = (key: string): string => process.env[key] ?? "";

// Whether a variable is present at all, even empty: for settings that must
// not exist on a production server.
const isEnvPresent = (key: string): boolean => process.env[key] !== undefined;

// "NG=5,GH=0": years by country (18 §E1). Unset is not the same as 0.
const getYearsByCountry = (key: string): Record<string, number> =>
  Object.fromEntries(
    getOptionalEnv(key)
      .split(",")
      .map((part) => part.trim())
      .filter(Boolean)
      .map((part) => {
        const match = /^([A-Z]{2})=(\d{1,2})$/.exec(part);
        if (!match) throw new Error(`${key} must look like NG=5 (a country and a whole number of years).`);
        return [match[1], Number(match[2])];
      })
  );

// "true"/"false" (any case) from the environment.
const getBoolEnv = (key: string, defaultValue: boolean): boolean => {
  const value = process.env[key];
  if (value === undefined || value === "") return defaultValue;
  return value.toLowerCase() === String(true);
};

const env = getEnv("NODE_ENV", "development") as AppEnvironment;
const isProduction = env === AppEnvironment.PRODUCTION;
const isTest = env === AppEnvironment.TEST;
const appUrl = getEnv("APP_URL", "http://localhost:3000");
const apiUrl = getEnv("API_URL", "http://localhost:4000");
// This Mac: the app and the API are both on localhost. Only such a
// production-mode run (our own walkthrough) may have the fake AI, logged
// emails and the test Google service (19 §D7, correction 6).
const isLocal = [appUrl, apiUrl].every((url) => /^http:\/\/localhost(:\d+)?$/.test(url));
const anthropicApiKey = getOptionalEnv("ANTHROPIC_API_KEY");

const config = {
  app: {
    port: Number(getEnv("PORT", "4000")),
    env,
    brandName: "Estapath",
    // The web app, the API and the short-link host (Q3). Subdomains of one
    // domain in production (app., api., go.); localhost ports in development.
    appUrl,
    apiUrl,
    // Strict-Transport-Security: production over HTTPS only.
    hsts: isProduction && apiUrl.startsWith("https://"),
    shortLinkUrl: getEnv("SHORT_LINK_URL", "http://localhost:4000/l"),
    corsOrigins: getEnv("CORS_ORIGIN", appUrl)
      .split(",")
      .map((o) => o.trim())
      .filter(Boolean),
  },
  cookies: {
    // The parent domain shared by app. and api. in production (".example.com").
    // Empty in development: localhost cookies are shared across ports anyway.
    domain: getOptionalEnv("COOKIE_DOMAIN") || undefined,
    secure: getBoolEnv("COOKIE_SECURE", isProduction),
  },
  db: {
    uri: getEnv("MONGODB_URI"),
    // The migration user (RUNBOOK.md): index sync and migrations only. Falls
    // back to MONGODB_URI locally, where there is one user.
    migrationUri: getOptionalEnv("MIGRATION_MONGODB_URI") || getEnv("MONGODB_URI"),
    // Indexes and collections are built by `npm run db:sync-indexes` (as the
    // migration user) at deploy in production, and whenever a separate
    // migration user is configured: the app user may not create them
    // (RUNBOOK.md §8).
    autoIndex: !isProduction && !getOptionalEnv("MIGRATION_MONGODB_URI"),
    // The walkthrough reset's own user (estapath, readWrite on
    // estapath-test only; RUNBOOK.md §8a.3). The reset connects with this
    // and nothing else: no fallback to MONGODB_URI.
    walkthroughResetUri: getOptionalEnv("WALKTHROUGH_RESET_MONGODB_URI"),
    // At start-up, warn when the app's database user may remove documents
    // from an append-only collection (RUNBOOK.md §8). On in development;
    // the production-mode walkthrough turns it on too.
    privilegeCheck: getBoolEnv("DB_PRIVILEGE_CHECK", !isProduction),
    // A database that can't be reached fails a request within about 5
    // seconds (answered 503) instead of hanging (P2-FIX).
    serverSelectionTimeoutMs: Number(getEnv("DB_SERVER_SELECTION_TIMEOUT_MS", "5000")),
    // A query whose socket goes quiet this long is abandoned. Longer than
    // any real query, short enough that a dead connection doesn't hold a
    // request for minutes.
    socketTimeoutMs: Number(getEnv("DB_SOCKET_TIMEOUT_MS", "20000")),
    // Per-request query count and database time in the request log
    // (development only: it adds a listener to every command).
    monitorCommands: getBoolEnv("DB_MONITOR_COMMANDS", env === AppEnvironment.DEVELOPMENT),
  },
  redis: {
    // Optional in Phase 1 (no queues yet); the health check reports it.
    url: getOptionalEnv("REDIS_URL"),
  },
  jwt: {
    secret: getEnv("JWT_SECRET"),
    platformAdminSecret: getEnv("JWT_SECRET_PLATFORM_ADMIN"),
    accessExpiresIn: getEnv("JWT_ACCESS_EXPIRES_IN", "15m"),
  },
  auth: {
    refreshTtlDays: Number(getEnv("REFRESH_TTL_DAYS", "30")),
    // Two tabs refreshing at the same moment both send the old token; the
    // second one inside this window is not treated as theft (07 Session).
    refreshGraceSeconds: 30,
    bcryptRounds: isTest ? 4 : 12,
    otpLength: 6,
    otpTtlMinutes: 10,
    otpMaxAttempts: 5,
    otpResendCooldownSeconds: 30,
    invitationTtlDays: 7,
    // A token action sent again this soon after it succeeded (the answer
    // was lost: a timeout, a reload) signs the person in instead of saying
    // the code or link was used (A1, 14 December 2026).
    repeatWindowMinutes: 10,
    // QA2 answer 7: the daily job removes sign-ups left unverified this long.
    // (A new sign-up replaces one at once: 19 §D9, 1 January 2027.)
    unverifiedRetentionDays: 7,
    // The soonest answers, so the time tells nobody whether an email has an
    // account (19 §D9). Zero in tests, which sign up thousands of times; one
    // test sets them.
    signUpAnswerMs: isTest ? 0 : 1000,
    codeAnswerMs: isTest ? 0 : 400,
    supportGrantDefaultHours: 72,
    supportGrantMaxHours: 30 * 24,
    // Hashes IP addresses in sessions so they are useful for matching but
    // not stored in the clear.
    hashSecret: getEnv("HASH_SECRET"),
  },
  google: {
    // "Sign in with Google" (19 §D). Both or neither: without them the
    // button isn't shown.
    clientId: getOptionalEnv("GOOGLE_CLIENT_ID"),
    clientSecret: getOptionalEnv("GOOGLE_CLIENT_SECRET"),
    // The test Google service, which stands in for Google in our tests.
    testServiceUrl: getOptionalEnv("GOOGLE_TEST_SERVICE_URL").replace(/\/+$/, ""),
    // Everything asked of Google for one person, together.
    timeoutMs: 10_000,
  },
  mail: {
    transport: getEnv("MAIL_TRANSPORT", isProduction ? MailTransport.ZeptoMail : MailTransport.Log) as MailTransport,
    from: getEnv("EMAIL_FROM", "no-reply@estapath.local"),
    supportEmail: getEnv("SUPPORT_EMAIL", "support@estapath.local"),
    gmailUser: getOptionalEnv("GMAIL_USER"),
    gmailPass: getOptionalEnv("GMAIL_PASSWORD"),
    zeptomailApiKey: getOptionalEnv("ZEPTOMAIL_API_KEY"),
    resendApiKey: getOptionalEnv("RESEND_API_KEY"),
  },
  logging: {
    // Tests stay quiet unless asked (LOG_LEVEL=debug npm test).
    level: getEnv("LOG_LEVEL", isTest ? LogLevel.Error : LogLevel.Info) as LogLevel,
    format: getEnv("LOG_FORMAT", isProduction ? LogFormat.Json : LogFormat.Pretty) as LogFormat,
  },
  rateLimit: {
    globalPerMinute: Number(getEnv("RATE_LIMIT_PER_MINUTE", "500")),
    // Per IP address. Offices and mobile networks put many people behind one
    // address, so this is loose; the per-email limit below is the strict one.
    authPer15Minutes: Number(getEnv("AUTH_RATE_LIMIT_PER_15_MINUTES", "100")),
  },
  authThrottle: {
    // Per email: 10 failed sign-ins (or code / reset requests) in 15 minutes
    // locks that email for 15 minutes.
    maxAttempts: 10,
    windowMinutes: 15,
    lockMinutes: 15,
    // Wrong emailed codes, over every code sent to that email: a new code
    // gives five new tries, so without this the tries never end (19 §D9).
    wrongCodes: { maxAttempts: 30, windowMinutes: 24 * 60, lockMinutes: 24 * 60 },
  },
  storage: {
    // Files are private (02 D7) and served only through the API. "s3" is
    // Cloudflare R2 or any store that speaks S3 (18 §F); "local", a folder on
    // the API's own disk, is refused in production below.
    driver: getEnv("STORAGE_DRIVER", StorageDriver.Local) as StorageDriver,
    localDir: path.resolve(process.cwd(), getEnv("STORAGE_LOCAL_DIR", ".data/uploads")),
    s3: {
      endpoint: getOptionalEnv("STORAGE_S3_ENDPOINT"),
      region: getEnv("STORAGE_S3_REGION", "auto"),
      bucket: getOptionalEnv("STORAGE_S3_BUCKET"),
      accessKeyId: getOptionalEnv("STORAGE_S3_ACCESS_KEY_ID"),
      secretAccessKey: getOptionalEnv("STORAGE_S3_SECRET_ACCESS_KEY"),
      // One try, from asking to the last byte; a read is tried twice.
      timeoutMs: Number(getEnv("STORAGE_TIMEOUT_MS", "10000")),
    },
    // A receipt photo; larger uploads are refused (413).
    receiptMaxBytes: Number(getEnv("RECEIPT_MAX_BYTES", String(5 * 1024 * 1024))),
    // A receipt photo no payment was recorded with (18 §E8).
    unusedReceiptDays: 30,
    // An estate photo as uploaded (phones take 3-8 MB); larger is refused (413).
    photoMaxBytes: Number(getEnv("PHOTO_MAX_BYTES", String(12 * 1024 * 1024))),
  },
  seed: {
    // Demo data (npm run seed) is created only when this is set, and never
    // in production. Every seeded account uses it.
    password: getOptionalEnv("SEED_PASSWORD"),
  },
  ai: {
    // Tests always use the fake provider (no network, no cost). Elsewhere
    // the real one when a key is set, else the fake one (local only; see below).
    provider: (isTest ? LlmProviderName.Fake : getOptionalEnv("AI_PROVIDER") || (anthropicApiKey ? LlmProviderName.Anthropic : LlmProviderName.Fake)) as LlmProviderName,
    anthropicApiKey,
    // One model per task (spec §15 item 3): Sonnet by default, Haiku for
    // short bulk work, Opus only where tests show Sonnet isn't good enough.
    models: {
      // Short lists of questions from approved information: Haiku is enough
      // and costs a twentieth of Sonnet (owner's decision, 7 Dec 2026).
      [AiTask.SuggestBuyerQuestions]: AiModel.Haiku55,
      // 09 §9.2: one mapping call per sheet, where a wrong guess spoils
      // every row; short bulk cell reading; handwriting, where every figure
      // is money (decision D4).
      [AiTask.ImportMapColumns]: AiModel.Sonnet55,
      [AiTask.ImportReadRows]: AiModel.Haiku55,
      [AiTask.ImportReadPhoto]: AiModel.Opus55,
      // 11 §5: bank-app screenshots are dense and the amount is money, so
      // Sonnet; a pasted alert is short plain text, so Haiku.
      [AiTask.ReceiptReadImage]: AiModel.Sonnet55,
      [AiTask.ReceiptReadText]: AiModel.Haiku55,
      // 5d (13 §7, owner 24 December 2026): Sonnet until the live check shows a cheaper model scores as well.
      [AiTask.ChatRead]: AiModel.Sonnet55,
      // 5d (13 §7): a short note into a fixed form, the task the docs name for Haiku.
      [AiTask.InspectionOutcome]: AiModel.Haiku55,
      // Phase 6 (15 §10, owner 26 December 2026): a few sentences around
      // markers. Moves to Sonnet if the live check misses its pass mark.
      [AiTask.DraftMessage]: AiModel.Haiku55,
    } satisfies Record<AiTask, AiModel>,
    // A call that takes longer is abandoned (the SDK retries rate limits and
    // overloads with backoff, honouring retry-after, this many times).
    timeoutMs: Number(getEnv("AI_TIMEOUT_MS", "30000")),
    maxRetries: Number(getEnv("AI_MAX_RETRIES", "3")),
    // Phase 6 (15 §10): a rep is looking at the message while it is written,
    // and the plain one is already there.
    draftTimeoutMs: 8000,
    draftMaxRetries: 1,
    // Every organisation's monthly allowance on the Pilot plan, in
    // micro-dollars; a platform admin can change one organisation's.
    pilotMonthlyAllowanceMicroUsd: Math.round(Number(getEnv("AI_PILOT_MONTHLY_ALLOWANCE_USD", "25")) * 1_000_000),
    // All organisations together, per calendar month (UTC): an alert at the
    // warning level, every AI call refused at 100% (RUNBOOK §AI).
    platformMonthlyCapMicroUsd: Math.round(Number(getEnv("AI_PLATFORM_MONTHLY_CAP_USD", "20")) * 1_000_000),
    warnAtPercent: 80,
  },
  buyerRemoval: {
    // Before the market file's own number: set for tests, the walkthrough and
    // staging. Production leaves it out until a lawyer has answered (18 §E1).
    identityRecordYears: getYearsByCountry("IDENTITY_RECORD_YEARS"),
    // The list of removals kept outside the database, for after a restore
    // (18 §E2). A store of its own: never the one the files are in.
    list: {
      driver: getEnv("REMOVAL_LIST_DRIVER", StorageDriver.Local) as StorageDriver,
      localDir: path.resolve(process.cwd(), getEnv("REMOVAL_LIST_LOCAL_DIR", ".data/removals")),
      s3: {
        endpoint: getOptionalEnv("REMOVAL_LIST_S3_ENDPOINT"),
        region: getEnv("REMOVAL_LIST_S3_REGION", "auto"),
        bucket: getOptionalEnv("REMOVAL_LIST_S3_BUCKET"),
        accessKeyId: getOptionalEnv("REMOVAL_LIST_S3_ACCESS_KEY_ID"),
        secretAccessKey: getOptionalEnv("REMOVAL_LIST_S3_SECRET_ACCESS_KEY"),
        timeoutMs: Number(getEnv("STORAGE_TIMEOUT_MS", "10000")),
      },
    },
    pollMs: 2000,
    // A worker that stopped is taken over after this long, and the last look
    // comes this long after the first: a save can finish 27 seconds late.
    leaseMs: 5 * 60 * 1000,
  },
  papers: {
    // Receipt and statement files are drawn outside the main thread (18 §D).
    // One thread: the server at launch has two processors, and the API needs
    // one of them.
    threads: Number(getEnv("PAPER_THREADS", "1")),
    maxWaiting: 20,
    // A thread that dies starts again and draws the file once more.
    attempts: 2,
    // The largest statement takes well under a second.
    drawTimeoutMs: 15_000,
    threadMemoryMb: 256,
  },
  import: {
    // 09 §4: a sheet up to 5 MB and 5,000 rows (Excel's unpacked size
    // capped too), or up to 20 ledger photos of 12 MB each.
    sheetMaxBytes: Number(getEnv("IMPORT_SHEET_MAX_BYTES", String(5 * 1024 * 1024))),
    sheetMaxUnpackedBytes: 60 * 1024 * 1024,
    maxRows: 5000,
    maxColumns: 40,
    maxPhotos: 20,
    // The row reader takes 50 cells a call, 4 calls at a time; photo pages
    // 3 at a time (09 §10).
    readerBatch: 50,
    readerConcurrency: 4,
    photoConcurrency: 3,
    // Decisions D6 and D11; abandoned batches' rows after 7 days (09 §7.2).
    // The original files go when undo ends too (18 §E8).
    undoDays: 30,
    rowsKeptDays: 90,
    abandonedDays: 7,
    // The worker runs import jobs. IMPORT_JOBS_IN_API=true runs them in the
    // API process instead (the e2e server, which has no worker).
    jobsInApi: getBoolEnv("IMPORT_JOBS_IN_API", false),
    pollMs: 1000,
    // Import jobs one worker runs at once (a large import doesn't hold up others).
    jobConcurrency: 3,
    // A running job not heard from for this long is taken over.
    leaseMs: 5 * 60 * 1000,
    // A buyer that failed on passing database trouble (a timeout, a dropped
    // connection) is tried again after each of these waits (A2).
    rowRetryDelaysMs: [1000, 3000, 9000],
  },
  http: {
    // A write is rolled back if it can't commit within this long, so a
    // request the browser gave up on (it waits 15 s, and 30 s for money
    // writes) is never finished afterwards (A1, 14 December).
    writeDeadlineMs: Number(getEnv("WRITE_DEADLINE_MS", "12000")),
    moneyWriteDeadlineMs: Number(getEnv("MONEY_WRITE_DEADLINE_MS", "27000")),
  },
  testSupport: {
    // Exposes GET /api/v1/test-support/outbox for end-to-end tests. Refused in
    // production below.
    outboxEnabled: getBoolEnv("ENABLE_TEST_OUTBOX", false),
  },
};

// Both have a localhost default for development. A real server that forgot
// one would count as this Mac, and could start with the fake AI, sign-in
// codes in its log, or the test Google service (19 §D7, correction 6).
for (const name of ["APP_URL", "API_URL"]) {
  if (isProduction && !getOptionalEnv(name)) throw new Error(`${name} must be set in production.`);
}

if (Boolean(config.google.clientId) !== Boolean(config.google.clientSecret)) {
  throw new Error("GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET go together: set both, or neither.");
}

// It signs in anybody as anybody: never on a real domain.
if (isProduction && config.google.testServiceUrl && !isLocal) {
  throw new Error("GOOGLE_TEST_SERVICE_URL is refused in production except on http://localhost.");
}

if (isProduction && config.testSupport.outboxEnabled) {
  throw new Error("ENABLE_TEST_OUTBOX must never be set in production.");
}

if (isProduction && config.seed.password) {
  throw new Error("SEED_PASSWORD must never be set in production.");
}

// The walkthrough reset's login (RUNBOOK.md §8a) is for estapath-test only.
// It can delete history there; production connects only as estapath_app
// and estapath_migrate. Present at all, even empty, it means a test .env
// reached a production server. The message names the variable, never its value.
if (isProduction && isEnvPresent("WALKTHROUGH_RESET_MONGODB_URI")) {
  throw new Error(
    "WALKTHROUGH_RESET_MONGODB_URI must never be set in production. Remove it from this server's environment; production uses only MONGODB_URI and MIGRATION_MONGODB_URI (RUNBOOK.md §8)."
  );
}

if (!Object.values(LlmProviderName).includes(config.ai.provider)) {
  throw new Error(`AI_PROVIDER must be one of: ${Object.values(LlmProviderName).join(", ")}.`);
}

if (config.ai.provider === LlmProviderName.Anthropic && !config.ai.anthropicApiKey) {
  throw new Error("AI_PROVIDER=anthropic needs ANTHROPIC_API_KEY.");
}

// The fake provider answers with made-up suggestions: never on a real
// domain (it is allowed for the production-mode walkthrough on localhost).
if (isProduction && config.ai.provider === LlmProviderName.Fake && !isLocal) {
  throw new Error("The fake AI provider is refused in production except on http://localhost. Set ANTHROPIC_API_KEY.");
}

if (!Number.isInteger(config.papers.threads) || config.papers.threads < 1) throw new Error("PAPER_THREADS must be a whole number, 1 or more.");

for (const [name, value] of [
  ["AI_PLATFORM_MONTHLY_CAP_USD", config.ai.platformMonthlyCapMicroUsd],
  ["AI_PILOT_MONTHLY_ALLOWANCE_USD", config.ai.pilotMonthlyAllowanceMicroUsd],
] as const) {
  if (!Number.isFinite(value) || value < 0) throw new Error(`${name} must be a number of US dollars, 0 or more.`);
}

for (const [prefix, { driver, s3 }] of [
  ["STORAGE", config.storage],
  ["REMOVAL_LIST", config.buyerRemoval.list],
] as const) {
  if (!Object.values(StorageDriver).includes(driver)) throw new Error(`${prefix}_DRIVER must be one of: ${Object.values(StorageDriver).join(", ")}.`);
  if (isProduction && driver === StorageDriver.Local) {
    throw new Error(`${prefix}_DRIVER=local is refused in production: a server's own disk is lost with the server. Set ${prefix}_DRIVER=s3 and the ${prefix}_S3_ settings (RUNBOOK §19).`);
  }
  if (driver === StorageDriver.S3) {
    // The settings are named, never their values.
    const missing = Object.entries({ ENDPOINT: s3.endpoint, BUCKET: s3.bucket, ACCESS_KEY_ID: s3.accessKeyId, SECRET_ACCESS_KEY: s3.secretAccessKey }).filter(([, value]) => !value).map(([name]) => `${prefix}_S3_${name}`);
    if (missing.length) throw new Error(`${prefix}_DRIVER=s3 needs ${missing.join(", ")}.`);
  }
}

const placeOf = ({ driver, localDir, s3 }: Pick<typeof config.storage, "driver" | "localDir" | "s3">) => (driver === StorageDriver.Local ? localDir : `${s3.endpoint.replace(/\/+$/, "").toLowerCase()}/${s3.bucket}`);
if (placeOf(config.storage) === placeOf(config.buyerRemoval.list)) {
  throw new Error("The list of removals must not be kept with the files (REMOVAL_LIST_): losing one place would lose both (RUNBOOK §20).");
}

if (isProduction && config.mail.transport === MailTransport.Memory) {
  throw new Error("MAIL_TRANSPORT=memory is for tests only.");
}

// Logged emails contain sign-in codes. Production mode may log them only on
// a local machine (the production-mode walkthrough), never on a real domain.
if (isProduction && config.mail.transport === MailTransport.Log && !isLocal) {
  throw new Error("MAIL_TRANSPORT=log is refused in production except on http://localhost.");
}

export default config;
