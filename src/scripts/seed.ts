import mongoose from "mongoose";
import config, { AppEnvironment } from "../config";
import { connectDB } from "../config/db";
import Logging from "../utils/loggin";
import { seedDemoData } from "./seedDemo";
import { withoutAddresses } from "../utils/redact";

// npm run seed (and docker compose on start): demo data when SEED_PASSWORD is
// set; does nothing otherwise. Refused in production.
const seed = async () => {
  if (config.app.env === AppEnvironment.PRODUCTION) throw new Error("Seeding is refused in production.");
  if (!config.seed.password) {
    Logging.info("Seed: SEED_PASSWORD is not set, nothing to do.");
    return;
  }

  await connectDB();
  await seedDemoData(config.seed.password);
  await mongoose.disconnect();
};

seed().catch(async (error) => {
  Logging.error(`Seed failed: ${withoutAddresses(error.message)}`);
  await mongoose.disconnect();
  process.exit(1);
});
