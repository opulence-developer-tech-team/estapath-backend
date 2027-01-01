import path from "path";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import { GoogleTestService, TEST_CLIENT } from "../helpers/googleTestService";
import { MONGOD_ARGS } from "../helpers/mongodLog";

// The binary cache of this repo, wherever the command is started from (the
// frontend's Playwright runs it from its own folder).
const BINARY_DIR = path.resolve(__dirname, "../../node_modules/.cache/mongodb-memory-server");

// For the frontend's Playwright tests and quick local runs without Docker:
// an in-memory replica set, the demo seed, and the API on PORT, with emails
// kept in memory and readable through /api/v1/test-support/outbox.
// Test tooling, so it lives outside src/ and may set the environment.
const start = async () => {
  const replSet = await MongoMemoryReplSet.create({
    binary: { downloadDir: BINARY_DIR },
    replSet: { count: 1, storageEngine: "wiredTiger", args: MONGOD_ARGS },
  });
  process.env.MONGODB_URI = replSet.getUri("estapath_e2e");
  // No Redis in Phase 1 tests; an empty value also stops a developer's
  // .env from pointing the health check at a Redis that isn't running.
  process.env.REDIS_URL = "";
  process.env.MAIL_TRANSPORT = "memory";
  process.env.ENABLE_TEST_OUTBOX = "true";
  process.env.SEED_PASSWORD ||= "Estapath!Demo1";
  process.env.JWT_SECRET ||= "e2e-only-jwt-secret";
  process.env.JWT_SECRET_PLATFORM_ADMIN ||= "e2e-only-platform-admin-secret";
  process.env.HASH_SECRET ||= "e2e-only-hash-secret";
  process.env.RATE_LIMIT_PER_MINUTE ||= "100000";
  process.env.AUTH_RATE_LIMIT_PER_15_MINUTES ||= "100000";
  // Always the fake AI provider: an ANTHROPIC_API_KEY in a developer's .env
  // must never turn an e2e run into billed calls.
  process.env.AI_PROVIDER = "fake";
  // No worker beside this server: import jobs run in it.
  process.env.IMPORT_JOBS_IN_API = "true";
  // As the local stacks and staging: a buyer who paid leaves a locked record.
  process.env.IDENTITY_RECORD_YEARS ||= "NG=5";

  // THE TEST GOOGLE SERVICE stands in for Google (doc 19 §D7); real settings
  // in a developer's .env are never used here.
  const google = await new GoogleTestService().start(Number(process.env.GOOGLE_TEST_PORT || 4300));
  process.env.GOOGLE_TEST_SERVICE_URL = google.url;
  process.env.GOOGLE_CLIENT_ID = TEST_CLIENT.id;
  process.env.GOOGLE_CLIENT_SECRET = TEST_CLIENT.secret;

  const { default: config } = await import("../../src/config");
  const { connectDB } = await import("../../src/config/db");
  const { seedDemoData } = await import("../../src/scripts/seedDemo");
  const { default: app } = await import("../../src/app");
  const { syncDeclaredIndexes } = await import("../../src/scripts/indexes");

  await connectDB();
  // As npm run db:sync-indexes: collections and indexes before any transaction.
  await syncDeclaredIndexes();
  await seedDemoData(config.seed.password);
  const { importJobs } = await import("../../src/importBatch/jobs");
  importJobs.start();
  const { chatImportJobs } = await import("../../src/chatImport/jobs");
  chatImportJobs.start();
  const { buyerRemovalJobs } = await import("../../src/buyerRemoval/jobs");
  buyerRemovalJobs.start();
  app.listen(config.app.port, () => console.log(`E2E API listening on port ${config.app.port}; demo accounts use SEED_PASSWORD`));

  const stop = async () => {
    await google.stop();
    await replSet.stop();
    process.exit(0);
  };
  process.on("SIGTERM", stop);
  process.on("SIGINT", stop);
};

start().catch((error) => {
  console.error(error);
  process.exit(1);
});
