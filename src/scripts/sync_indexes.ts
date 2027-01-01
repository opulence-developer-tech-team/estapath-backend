import mongoose from "mongoose";
import "./entities";
import config from "../config";
import { connectDB } from "../config/db";
import Logging from "../utils/loggin";
import { withoutAddresses } from "../utils/redact";
import { syncDeclaredIndexes } from "./indexes";

// Builds every schema's indexes and drops ones no schema declares. Run at
// deploy (autoIndex is off in production) and by docker compose on start. It
// ends with an error when records are doubled or an index is missing.
const syncIndexes = async () => {
  await connectDB(config.db.migrationUri);
  const { declared, built, dropped } = await syncDeclaredIndexes();
  for (const name of dropped) Logging.info(`Index dropped, no schema declares it: ${name}`);
  for (const name of built) Logging.info(`Index built: ${name}`);
  Logging.info(`All ${declared} declared indexes are in place: ${built.length} built, ${dropped.length} dropped.`);
  await mongoose.disconnect();
};

syncIndexes().catch(async (error) => {
  Logging.error(`Index sync failed: ${withoutAddresses(error.message)}`);
  await mongoose.disconnect();
  process.exit(1);
});
