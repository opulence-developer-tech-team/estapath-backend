import mongoose from "mongoose";
import { connectDB } from "../config/db";
import { buyerRemovalJobs } from "../buyerRemoval/jobs";
import { buyerRemovalService } from "../buyerRemoval/service";
import Logging from "../utils/loggin";
import { withoutAddresses } from "../utils/redact";

// `npm run removals:apply`: after a restore, before the app opens to anyone
// (18 §E2, RUNBOOK §20). Everybody on the list outside the database is
// removed again. It can be run again.
const run = async () => {
  await connectDB();
  const { listed, removed, failed } = await buyerRemovalService.applyList();
  await buyerRemovalJobs.drain();
  Logging.info(`Removals on the list: ${listed}. Removed again: ${removed}. Failed: ${failed}.`);
  await mongoose.connection.close();
  process.exit(failed ? 1 : 0);
};

run().catch((error) => {
  Logging.error(`The list was not applied: ${withoutAddresses((error as Error).message)}`);
  process.exit(1);
});
