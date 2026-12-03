import dotenv from "dotenv";
import path from "path";
import { LogFormat, LogLevel, MailTransport } from "../utils/enum";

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

const config = {
  app: {
    port: Number(getEnv("PORT", "4000")),
    env,
    brandName: "Estapath",
    // The web app, the API and the short-link host (Q3). Subdomains of one
    // domain in production (app., api., go.); localhost ports in development.
    appUrl,
    apiUrl: getEnv("API_URL", "http://localhost:4000"),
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
    // Indexes are built by `npm run db:sync-indexes` at deploy in production,
    // not by every app start.
    autoIndex: !isProduction,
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
    supportGrantDefaultHours: 72,
    supportGrantMaxHours: 30 * 24,
    // Hashes IP addresses in sessions so they are useful for matching but
    // not stored in the clear.
    hashSecret: getEnv("HASH_SECRET"),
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
    authPer15Minutes: Number(getEnv("AUTH_RATE_LIMIT_PER_15_MINUTES", "30")),
  },
  seed: {
    // Demo data (npm run seed) is created only when this is set, and never
    // in production. Every seeded account uses it.
    password: getOptionalEnv("SEED_PASSWORD"),
  },
  testSupport: {
    // Exposes GET /api/v1/test-support/outbox for end-to-end tests. Refused in
    // production below.
    outboxEnabled: getBoolEnv("ENABLE_TEST_OUTBOX", false),
  },
};

if (isProduction && config.testSupport.outboxEnabled) {
  throw new Error("ENABLE_TEST_OUTBOX must never be set in production.");
}

if (isProduction && config.seed.password) {
  throw new Error("SEED_PASSWORD must never be set in production.");
}

if (isProduction && config.mail.transport === MailTransport.Memory) {
  throw new Error("MAIL_TRANSPORT=memory is for tests only.");
}

export default config;
