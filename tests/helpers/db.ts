import mongoose from "mongoose";
import config from "../../src/config";
import { syncDeclaredIndexes } from "../../src/scripts/indexes";

// Collections and indexes are created up front: a collection cannot be
// created implicitly inside a multi-document transaction in every case, and
// unique-index tests need the indexes built.
export const connectTestDatabase = async () => {
  await mongoose.connect(config.db.uri);
  await syncDeclaredIndexes();
};

export const disconnectTestDatabase = async () => {
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
};

// Test helpers may clear data directly; application code may not (see
// tests/static/no-driver-calls.test.ts, which only scans src/).
export const clearDatabase = async () => {
  const db = mongoose.connection.db;
  if (!db) return;
  for (const collection of await db.collections()) {
    await collection.deleteMany({});
  }
};
