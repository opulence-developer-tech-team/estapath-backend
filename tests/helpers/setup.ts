import crypto from "crypto";
import { afterAll, beforeAll, inject } from "vitest";
import "./interface";

// Before anything imports src/config: each test file gets its own database
// on the shared replica set, so files run in parallel without sharing data.
const uri = new URL(inject("mongoUri"));
uri.pathname = `/estapath_test_${crypto.randomBytes(6).toString("hex")}`;
process.env.MONGODB_URI = uri.toString();

beforeAll(async () => {
  const { connectTestDatabase } = await import("./db");
  await connectTestDatabase();
});

afterAll(async () => {
  const { disconnectTestDatabase } = await import("./db");
  await disconnectTestDatabase();
});
