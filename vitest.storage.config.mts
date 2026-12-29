import { mergeConfig } from "vitest/config";
import base from "./vitest.config.mts";

// `npm run test:storage`: the adapter's tests against a real S3 store
// (docker compose service "files"). Not part of `npm test`, which needs no Docker.
const config = mergeConfig(base, {});
config.test!.include = ["tests/storage/*.s3.ts"];
config.test!.globalSetup = [];
config.test!.setupFiles = [];
export default config;
