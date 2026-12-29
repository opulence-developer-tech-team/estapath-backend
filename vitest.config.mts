import { defineConfig } from "vitest/config";

// Every test file gets its own database on one in-memory replica set
// (transactions need a replica set). Secrets here are test-only values.
export default defineConfig({
  test: {
    environment: "node",
    globalSetup: ["tests/helpers/globalSetup.ts"],
    setupFiles: ["tests/helpers/setup.ts"],
    include: ["tests/**/*.test.ts"],
    pool: "forks",
    // Three files at a time (Phase 6, item 2.3): more only makes them slower
    // on an 8 GB machine, and some then miss their time limits.
    maxWorkers: 3,
    testTimeout: 30_000,
    hookTimeout: 120_000,
    env: {
      NODE_ENV: "test",
      JWT_SECRET: "test-only-jwt-secret",
      JWT_SECRET_PLATFORM_ADMIN: "test-only-platform-admin-secret",
      HASH_SECRET: "test-only-hash-secret",
      MAIL_TRANSPORT: "memory",
      ENABLE_TEST_OUTBOX: "true",
      APP_URL: "http://localhost:3000",
      API_URL: "http://localhost:4000",
      RATE_LIMIT_PER_MINUTE: "100000",
      AUTH_RATE_LIMIT_PER_15_MINUTES: "100000",
      // Replaced per worker in setup.ts, before config is imported.
      MONGODB_URI: "mongodb://placeholder",
      // Receipts written by tests (git-ignored).
      STORAGE_LOCAL_DIR: ".data/test-uploads",
      REMOVAL_LIST_LOCAL_DIR: ".data/test-removals",
      RECEIPT_MAX_BYTES: "1048576",
      PHOTO_MAX_BYTES: "1048576",
      // As staging has it; the other two answers have their own tests (18 §E1).
      IDENTITY_RECORD_YEARS: "NG=5",
    },
  },
});
