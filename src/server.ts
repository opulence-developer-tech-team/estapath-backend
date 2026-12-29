import { Server as HttpServer } from "http";
import mongoose from "mongoose";
import app from "./app";
import config from "./config";
import { assertReplicaSet, connectDB } from "./config/db";
import { dbPrivileges } from "./config/dbPrivileges";
import { redisClient } from "./config/redis";
import { marketConfig } from "./config/market";
import Logging from "./utils/loggin";
import { importJobs } from "./importBatch/jobs";
import { chatImportJobs } from "./chatImport/jobs";
import { buyerRemovalJobs } from "./buyerRemoval/jobs";
import { removalList } from "./buyerRemoval/list";
import { withoutAddresses } from "./utils/redact";
import { paperService } from "./papers/service";
import { storageUtil } from "./utils/storage";
import { stopServer } from "./utils/stopServer";

const startServer = async () => {
  await connectDB();
  await assertReplicaSet();
  if (config.db.privilegeCheck) await dbPrivileges.check();
  await redisClient.connect();
  Logging.info(`Markets loaded: ${marketConfig.countries().join(", ")}`);

  // Normally the worker runs imports; IMPORT_JOBS_IN_API runs them here.
  if (config.import.jobsInApi) {
    importJobs.start();
    chatImportJobs.start();
    buyerRemovalJobs.start();
  }

  await Promise.all([storageUtil.checkPrivate(), removalList.store.checkPrivate()]);
  paperService.start();

  const server: HttpServer = app.listen(config.app.port, () => {
    Logging.info(`Estapath API is running on port ${config.app.port} 🔥🔧`);
  });

  const gracefulShutdown = (signal: string) => {
    Logging.warn(`${signal} signal received: closing HTTP server`);

    stopServer(server).then(async () => {
      Logging.info("HTTP server closed.");

      try {
        await paperService.stop();
        await redisClient.disconnect();
        await mongoose.connection.close();
        Logging.info("MongoDB connection closed.");
        process.exit(0);
      } catch (err: any) {
        Logging.error(`Error during disconnection: ${withoutAddresses(err.message)}`);
        process.exit(1);
      }
    });

    setTimeout(() => {
      Logging.error("Could not close connections in time, forcefully shutting down");
      process.exit(1);
    }, 10000);
  };

  process.on("SIGTERM", () => gracefulShutdown("SIGTERM"));
  process.on("SIGINT", () => gracefulShutdown("SIGINT"));
};

startServer().catch((error) => {
  Logging.error(`CRITICAL FAILURE: ${withoutAddresses(error.message)}`);
  process.exit(1);
});
