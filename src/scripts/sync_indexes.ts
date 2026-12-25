import mongoose from "mongoose";
import "./entities";
import config from "../config";
import { connectDB } from "../config/db";
import Logging from "../utils/loggin";
import { withoutAddresses } from "../utils/redact";

// Builds every schema's indexes and drops ones no schema declares. Run at
// deploy (autoIndex is off in production) and by docker compose on start.
const syncIndexes = async () => {
  await connectDB(config.db.migrationUri);
  for (const model of Object.values(mongoose.models)) {
    await model.createCollection();
    const dropped = await model.syncIndexes();
    Logging.info(`${model.modelName}: indexes in sync${dropped.length ? `, dropped ${dropped.join(", ")}` : ""}`);
  }
  await mongoose.disconnect();
};

syncIndexes().catch(async (error) => {
  Logging.error(`Index sync failed: ${withoutAddresses(error.message)}`);
  await mongoose.disconnect();
  process.exit(1);
});
