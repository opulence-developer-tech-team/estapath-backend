import dotenv from "dotenv";
import { defineConfig } from "vitest/config";
import base from "./vitest.config.mts";

// The live check (npm run test:live): real calls to Anthropic, one per
// configured model. Never part of `npm test`. Runs only when
// ANTHROPIC_API_KEY is set; it is the only value taken from .env (the
// database stays the in-memory test one).
const apiKey = process.env.ANTHROPIC_API_KEY || dotenv.config({ quiet: true, processEnv: {} }).parsed?.ANTHROPIC_API_KEY || "";

export default defineConfig({
  test: {
    ...base.test,
    include: ["tests/live/**/*.live.ts"],
    env: { ...base.test!.env, ANTHROPIC_API_KEY: apiKey },
  },
});
