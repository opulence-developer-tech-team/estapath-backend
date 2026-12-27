import { defineConfig } from "vitest/config";
import base from "./vitest.config.mts";

// Timings (npm run test:speed): alone on the machine, never part of `npm test`.
// In-memory database only.
export default defineConfig({
  test: { ...base.test, include: ["tests/perf/**/*.perf.ts"], maxWorkers: 1, testTimeout: 900_000, hookTimeout: 600_000 },
});
