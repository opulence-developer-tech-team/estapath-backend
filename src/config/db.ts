import mongoose from "mongoose";
import config, { AppEnvironment } from "./index";
import Logging from "../utils/loggin";

mongoose.set("autoIndex", config.db.autoIndex);
mongoose.set("autoCreate", config.db.autoIndex);
// Queries with fields not in the schema are rejected, not silently dropped.
mongoose.set("strictQuery", true);

export const connectDB = async (uri: string = config.db.uri) => {
  try {
    const conn = await mongoose.connect(uri);
    const logMessage =
      config.app.env === AppEnvironment.PRODUCTION
        ? "Database connection established"
        : `MongoDB Connected: ${conn.connection.host} 🎂`;
    Logging.info(logMessage);

    // Handle unexpected disconnection
    mongoose.connection.on("error", (err) => {
      Logging.error(`MongoDB Connection Error: ${err.message}`);
    });

    mongoose.connection.on("disconnected", () => {
      Logging.warn("MongoDB Disconnected. Attempting to reconnect...");
    });
  } catch (error: any) {
    Logging.error(`Database connection failed: ${error.message}`);
    process.exit(1);
  }
};

// Transactions need a replica set (spec §8a.1); refuse to start without one.
export const assertReplicaSet = async () => {
  const hello = await mongoose.connection.db?.admin().command({ hello: 1 });
  if (!hello?.setName) {
    throw new Error("MongoDB must run as a replica set (transactions). See RUNBOOK.md.");
  }
};
