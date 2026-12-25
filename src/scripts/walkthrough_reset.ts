import mongoose from "mongoose";
import config from "../config";
import { dbConnectOptions } from "../config/db";
import Logging from "../utils/loggin";
import { seedDemoData } from "./seedDemo";
import { demoOrganizationIds, removeWalkthroughRecords, resetConnectionRefusal, resetRefusal } from "./walkthroughReset";
import { withoutAddresses } from "../utils/redact";

// npm run walkthrough:reset: clears what earlier walkthroughs left in the
// demo organisations, then reruns the idempotent seed, so every run starts
// from the same data. Only on estapath-test, never in production, and only
// as its own database user (WALKTHROUGH_RESET_MONGODB_URI, RUNBOOK.md §8a):
// never with MONGODB_URI. The connection's host is never printed.
const reset = async () => {
  const connectionRefusal = resetConnectionRefusal(config.db.walkthroughResetUri, config.db.uri);
  if (connectionRefusal) {
    Logging.error(connectionRefusal);
    process.exit(1);
  }
  if (!config.seed.password) throw new Error("SEED_PASSWORD is not set; the seed cannot run.");
  await mongoose.connect(config.db.walkthroughResetUri, dbConnectOptions());
  const databaseName = mongoose.connection.db?.databaseName ?? "";
  const refusal = resetRefusal(databaseName, config.app.env);
  if (refusal) {
    Logging.error(refusal);
    await mongoose.disconnect();
    process.exit(1);
  }

  Logging.info(`Walkthrough reset on ${databaseName}`);
  const organizationIds = await demoOrganizationIds();
  const counts = await removeWalkthroughRecords(organizationIds);
  Logging.info(`Walkthrough reset removed (${organizationIds.length} demo organisations): ${JSON.stringify(counts)}`);
  await seedDemoData(config.seed.password);
  await mongoose.disconnect();
};

reset().catch(async (error) => {
  Logging.error(`Walkthrough reset failed: ${withoutAddresses(error.message)}`);
  await mongoose.disconnect();
  process.exit(1);
});
