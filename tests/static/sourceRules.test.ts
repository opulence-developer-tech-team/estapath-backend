import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";

// Rules that a code review could miss, checked over every file in src/.
const SRC = path.resolve(__dirname, "../../src");

const sourceFiles = (dir: string): string[] =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(full);
    return entry.name.endsWith(".ts") ? [full] : [];
  });

const offenders = (pattern: RegExp, allowed: string[] = []) =>
  sourceFiles(SRC)
    .filter((file) => !allowed.includes(path.relative(SRC, file)))
    .flatMap((file) =>
      fs
        .readFileSync(file, "utf8")
        .split("\n")
        .map((line, index) => ({ line, index }))
        .filter(({ line }) => pattern.test(line) && !line.trim().startsWith("//"))
        .map(({ index }) => `${path.relative(SRC, file)}:${index + 1}`),
    );

describe("source rules", () => {
  // Correction 1: driver calls skip every Mongoose hook, so they would skip
  // tenant isolation and append-only. Migrations live outside src/.
  // 29 December 2026 (18 §E7): two functions, for a removed buyer's words. Each
  // names the organisation, and removalFields.test.ts holds who may call them.
  // 1 January 2027: and the index sync, which works on whole collections: it
  // reads and builds indexes, and counts doubled records of every company,
  // hidden ones too, as a unique index does. It writes no record.
  it("no Model.collection.* driver calls", () => {
    expect(offenders(/\.collection\.(?!collectionName\b)\w+\s*\(/, [path.join("aiSuggestion", "overwrite.ts"), path.join("timeline", "overwrite.ts"), path.join("scripts", "indexes.ts")])).toEqual([]);
  });

  // config/db.ts may take the client only to listen to command events (the
  // per-request query count in development); it sends nothing through it.
  it("no raw database handles (connection.db.collection, getClient)", () => {
    expect(offenders(/connection\.db\??\.collection\s*\(|connection\.getClient\s*\(/, [path.join("config", "db.ts")])).toEqual([]);
  });

  // Every setting comes through src/config (user convention).
  it("process.env is read only in src/config/index.ts", () => {
    expect(offenders(/process\.env/, [path.join("config", "index.ts")])).toEqual([]);
  });
});

// Production builds indexes only through the index sync script, which loads
// the models from src/scripts/entities.ts. A model missing there would run
// without its indexes, unique ones included (found in P3-S7).
describe("every model is registered for the index sync", () => {
  it("src/scripts/entities.ts imports every entity.ts", () => {
    const registered = fs.readFileSync(path.join(SRC, "scripts", "entities.ts"), "utf8");
    const missing = sourceFiles(SRC)
      .filter((file) => file.endsWith("/entity.ts"))
      .map((file) => `../${path.relative(SRC, file).replace(/\.ts$/, "")}`)
      .filter((path) => !registered.includes(`"${path}"`));
    expect(missing).toEqual([]);
  });
});
