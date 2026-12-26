import { MongoMemoryReplSet } from "mongodb-memory-server";
import type { TestProject } from "vitest/node";
import "./interface";
import { MONGOD_ARGS, watchMongod } from "./mongodLog";

let replSet: MongoMemoryReplSet | undefined;
let forgetLog: () => void = () => undefined;

// One single-node replica set for the whole run (transactions need one).
export async function setup(project: TestProject) {
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: "wiredTiger", args: MONGOD_ARGS } });
  forgetLog = watchMongod(replSet);
  project.provide("mongoUri", replSet.getUri());
}

export async function teardown() {
  forgetLog();
  await replSet?.stop();
}
