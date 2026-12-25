import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import { withoutAddresses } from "../../src/utils/redact";

// Closing correction 2.5: our own scripts and the connection code print a
// database error without the host name, the address or the connection string.

describe("a database error without its address", () => {
  it.each([
    ["getaddrinfo ENOTFOUND cluster0-shard-00-01.abcde.mongodb.net", "getaddrinfo ENOTFOUND <host>"],
    ["connect ECONNREFUSED 10.1.2.3:27017", "connect ECONNREFUSED <address>"],
    ["connection 4 to 172.31.5.9:27017 closed", "connection 4 to <address> closed"],
    ["connect ECONNREFUSED ::1:27018", "connect ECONNREFUSED <address>"],
    ["Server selection timed out: db.internal.example.com:27017", "Server selection timed out: <host>"],
    ["failed: mongodb+srv://user:secret@cluster0.abcde.mongodb.net/estapath-test?retryWrites=true", "failed: <uri>"],
    ["failed: mongodb://127.0.0.1:27018/estapath-test?directConnection=true", "failed: <uri>"],
    ["querySrv ENOTFOUND _mongodb._tcp.cluster0.abcde.mongodb.net", "querySrv ENOTFOUND <host>"],
  ])("%s", (input, output) => {
    expect(withoutAddresses(input)).toBe(output);
    expect(withoutAddresses(input)).not.toMatch(/mongodb\.net|\d+\.\d+\.\d+\.\d+|secret|example\.com/);
  });

  it.each([
    "bad auth : authentication failed",
    "Server selection timed out after 30000 ms",
    "Cannot read properties of undefined (reading 'x.length')",
    "E11000 duplicate key error collection: estapath-test.buyers index: phone_1",
    "user is not allowed to do action [find] on [estapath-test.chatimports]",
  ])("keeps %s", (input) => {
    expect(withoutAddresses(input)).toBe(input);
  });

  it("the scripts, the server, the worker and the connection code print errors only through it", () => {
    const root = path.resolve(__dirname, "../../src");
    const files = ["config/db.ts", "server.ts", "worker.ts", ...fs.readdirSync(path.join(root, "scripts")).map((name) => `scripts/${name}`)];
    const raw: string[] = [];
    for (const file of files) {
      const text = fs.readFileSync(path.join(root, file), "utf8");
      for (const [index, line] of text.split("\n").entries()) {
        if (/Logging\.(error|warn|info)\(.*\b(error|err)\.message\b/.test(line) && !line.includes("withoutAddresses(")) raw.push(`${file}:${index + 1}`);
        if (/connection\.host\b/.test(line)) raw.push(`${file}:${index + 1} prints the host`);
      }
    }
    expect(raw).toEqual([]);
  });
});
