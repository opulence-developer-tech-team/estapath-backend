import mongoose, { ConnectOptions } from "mongoose";
import config, { AppEnvironment } from "./index";
import Logging from "../utils/loggin";
import { requestContext } from "../utils/requestContext";
import { IDbStats } from "../utils/interface";
import { withoutAddresses } from "../utils/redact";

mongoose.set("autoIndex", config.db.autoIndex);
mongoose.set("autoCreate", config.db.autoIndex);
// Queries with fields not in the schema are rejected, not silently dropped.
mongoose.set("strictQuery", true);
// While the connection is down, a query waits this long for it to come back
// before failing (Mongoose's default is 10 s).
mongoose.set("bufferTimeoutMS", config.db.serverSelectionTimeoutMs);

// The API, scripts and tests connect with the same timeouts (P2-FIX).
export const dbConnectOptions = (): ConnectOptions => ({
  serverSelectionTimeoutMS: config.db.serverSelectionTimeoutMs,
  socketTimeoutMS: config.db.socketTimeoutMs,
  monitorCommands: config.db.monitorCommands,
});

// Development: counts each request's round trips and the time spent on
// them (logged with the request). A command is credited to the request
// whose context started it; replies are matched by the driver's id.
export const watchCommands = () => {
  const client = mongoose.connection.getClient();
  const pending = new Map<number, IDbStats>();

  client.on("commandStarted", (event) => {
    const stats = requestContext.get()?.db;
    if (!stats) return;
    pending.set(event.requestId, stats);
    stats.commands.push(event.commandName);
  });

  const finish = (event: { requestId: number; duration: number }) => {
    const stats = pending.get(event.requestId);
    if (!stats) return;
    pending.delete(event.requestId);
    stats.queries += 1;
    stats.timeMs += event.duration;
  };
  client.on("commandSucceeded", finish);
  client.on("commandFailed", finish);
};

export const connectDB = async (uri: string = config.db.uri) => {
  try {
    const conn = await mongoose.connect(uri, dbConnectOptions());
    // Never the host (closing correction 2.5); the database name is enough.
    Logging.info(config.app.env === AppEnvironment.PRODUCTION ? "Database connection established" : `MongoDB connected: database ${conn.connection.name} 🎂`);
    if (config.db.monitorCommands) watchCommands();

    // Handle unexpected disconnection
    mongoose.connection.on("error", (err) => {
      Logging.error(`MongoDB Connection Error: ${withoutAddresses(err.message)}`);
    });

    mongoose.connection.on("disconnected", () => {
      Logging.warn("MongoDB Disconnected. Attempting to reconnect...");
    });

    mongoose.connection.on("reconnected", () => {
      Logging.info("MongoDB reconnected.");
    });
  } catch (error: any) {
    Logging.error(`Database connection failed: ${withoutAddresses(error.message)}`);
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
