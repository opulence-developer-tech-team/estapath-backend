import mongoose from "mongoose";
import { connectDB } from "./config/db";
import { redisClient } from "./config/redis";
import Logging from "./utils/loggin";

// Background jobs process (BullMQ). Phase 1 has no queues yet; this starts,
// connects and waits so docker compose already runs the shape production
// will. Each queue added later sets the request context from the job's
// organizationId and re-checks it against the record (correction 3).
const startWorker = async () => {
  await connectDB();
  await redisClient.connect();
  Logging.info("Estapath worker is running (no queues in Phase 1)");

  const shutdown = async (signal: string) => {
    Logging.warn(`${signal} received: stopping worker`);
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
