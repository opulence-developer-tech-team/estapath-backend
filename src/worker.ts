import mongoose from "mongoose";
import { connectDB } from "./config/db";
import { redisClient } from "./config/redis";
import Logging from "./utils/loggin";
import { unverifiedCleanupJob } from "./unverifiedAccount/job";

// Background jobs process. Phase 1 runs one daily job (removing unverified
// sign-ups after 7 days); BullMQ queues come later. Each queue added later
// sets the request context from the job's organizationId and re-checks it
// against the record (correction 3).
const startWorker = async () => {
  await connectDB();
  await redisClient.connect();
  unverifiedCleanupJob.start();
  Logging.info("Estapath worker is running (daily: unverified sign-up clean-up)");

  const shutdown = async (signal: string) => {
    Logging.warn(`${signal} received: stopping worker`);
    unverifiedCleanupJob.stop();
    await redisClient.disconnect();
    await mongoose.connection.close();
    process.exit(0);
  };

  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("SIGINT", () => void shutdown("SIGINT"));
};

startWorker().catch((error) => {
  Logging.error(`Worker failed to start: ${error.message}`);
  process.exit(1);
});
