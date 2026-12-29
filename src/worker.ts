import mongoose from "mongoose";
import { connectDB } from "./config/db";
import { redisClient } from "./config/redis";
import Logging from "./utils/loggin";
import { unverifiedCleanupJob } from "./unverifiedAccount/job";
import { importJobs } from "./importBatch/jobs";
import { chatImportJobs } from "./chatImport/jobs";
import { buyerRemovalJobs } from "./buyerRemoval/jobs";
import { fileRetention } from "./storedFile/retention";
import { withoutAddresses } from "./utils/redact";

// Background jobs process: the daily removal of unverified sign-ups (Phase 1)
// and the import jobs (5b), whose queue is kept on each ImportBatch. Every
// job sets the request context from the job's organizationId and re-checks
// it against the record (correction 3).
const startWorker = async () => {
  await connectDB();
  await redisClient.connect();
  unverifiedCleanupJob.start();
  importJobs.start();
  chatImportJobs.start();
  buyerRemovalJobs.start();
  fileRetention.start();
  Logging.info("Estapath worker is running (daily: unverified sign-up clean-up; imports; chat imports; buyer removals; files kept for a time)");

  const shutdown = async (signal: string) => {
    Logging.warn(`${signal} received: stopping worker`);
    unverifiedCleanupJob.stop();
    importJobs.stop();
    chatImportJobs.stop();
    buyerRemovalJobs.stop();
    fileRetention.stop();
    await redisClient.disconnect();
    await mongoose.connection.close();
    process.exit(0);
  };

  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("SIGINT", () => void shutdown("SIGINT"));
};

startWorker().catch((error) => {
  Logging.error(`Worker failed to start: ${withoutAddresses(error.message)}`);
  process.exit(1);
});
