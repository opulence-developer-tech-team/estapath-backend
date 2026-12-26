import fs from "node:fs";
import path from "node:path";
import { MongoMemoryReplSet } from "mongodb-memory-server";

// Why the in-memory MongoDB crashed (24 and 26 December 2026; Phase 6, item
// 2.3): "Too many open files". Every test file makes its own database, with
// hundreds of collection and index files, and MongoDB keeps a file open for
// 10 minutes after its last use, so a long run reached macOS's limit of
// 10,240 for one program. Files unused for 30 seconds are now closed.
// The server's diagnostics are off as well: no test reads them.
export const MONGOD_ARGS = [
  "--setParameter",
  "diagnosticDataCollectionEnabled=false",
  "--setParameter",
  "wiredTigerFileHandleCloseIdleTime=30",
  "--setParameter",
  "wiredTigerFileHandleCloseMinimum=100",
  "--setParameter",
  "wiredTigerFileHandleCloseScanInterval=5",
];

// If the server stops by itself again, its whole log and the free disk space
// at that moment are kept here (git-ignored).
const CRASH_DIR = path.resolve(__dirname, "../../.data/mongod-crash");

/** Writes the server's log as it runs; the returned function, called before a normal stop, throws it away. */
export const watchMongod = (replSet: MongoMemoryReplSet) => {
  const child = replSet.servers[0]?.instanceInfo?.instance.mongodProcess;
  if (!child) return () => undefined;
  fs.mkdirSync(CRASH_DIR, { recursive: true });
  const file = path.join(CRASH_DIR, `${new Date().toISOString().replace(/[:.]/g, "-")}.log`);
  const log = fs.createWriteStream(file);
  child.stdout?.pipe(log, { end: false });
  child.stderr?.pipe(log, { end: false });
  let stopping = false;
  child.once("exit", (code, signal) => {
    if (stopping) return;
    const disk = fs.statfsSync(CRASH_DIR);
    const free = ((disk.bavail * disk.bsize) / 1024 ** 3).toFixed(1);
    const line = `The in-memory MongoDB stopped by itself: code ${code}, signal ${signal}, ${free} GB of disk free. Its log: ${file}`;
    log.write(`\n${line}\n`);
    console.error(line);
  });
  return () => {
    stopping = true;
    log.end(() => fs.rmSync(file, { force: true }));
  };
};
