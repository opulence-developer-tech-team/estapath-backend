import crypto from "crypto";
import express from "express";
import http from "http";
import { AddressInfo } from "net";
import { AsyncLocalStorage } from "async_hooks";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fileBody } from "../../src/middleware/file_body";
import { fingerprintOf } from "../../src/utils/fingerprint";
import { sendFile } from "../../src/utils/sendFile";

// Doc 18 §F, correction 9: a large file must not hold up anybody else.
const LIMIT = 1024 * 1024;
const sha256 = (bytes: Buffer) => crypto.createHash("sha256").update(bytes).digest("hex");
const whose = new AsyncLocalStorage<string>();
const failures: unknown[] = [];
let server: http.Server;
let url: string;

beforeAll(async () => {
  const app = express();
  app.use((req, _res, next) => whose.run(String(req.headers["x-who"]), next));
  app.post("/", (req, res) => fileBody(LIMIT)(req, res, (error) => {
    if (error) failures.push(error.type);
    if (error) return void (res.headersSent || res.destroyed || res.status(error.type === "entity.too.large" ? 413 : 400).json({ type: error.type }));
    res.json({ sha256: Buffer.isBuffer(req.body) ? sha256(req.body) : null, who: whose.getStore() });
  }));
  const file = crypto.randomBytes(LIMIT - 7);
  app.get("/", (_req, res) => sendFile(res, "image/jpeg", file));
  app.get("/fingerprint", (_req, res) => void res.json(sha256(file)));
  server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => {
  server.closeAllConnections();
  server.close();
});
const send = (body: Buffer | ReadableStream, headers: Record<string, string> = {}) => fetch(url, { method: "POST", body, headers, ...(body instanceof ReadableStream && { duplex: "half" }) } as RequestInit);

describe("an uploaded file", () => {
  it("arrives whole, up to the limit, and as the same person's request, ten at once", async () => {
    const files = Array.from({ length: 10 }, (_, index) => crypto.randomBytes(LIMIT - index));
    const answers = await Promise.all(files.map(async (file, index) => (await send(file, { "X-Who": `person ${index}` })).json()));
    expect(answers).toEqual(files.map((file, index) => ({ sha256: sha256(file), who: `person ${index}` })));
  });

  it("one byte over is refused as too large", async () => {
    const res = await send(crypto.randomBytes(LIMIT + 1));
    expect([res.status, await res.json()]).toEqual([413, { type: "entity.too.large" }]);
  });

  it("without its length: whole too, and refused when it is too large", async () => {
    const stream = (size: number) => new Blob([new Uint8Array(size).fill(7)]).stream();
    expect(((await (await send(stream(5000))).json()) as { sha256: string }).sha256).toBe(sha256(Buffer.alloc(5000, 7)));
    expect((await send(stream(LIMIT + 1))).status).toBe(413);
  });

  it("broken off halfway: an error, never half a file", async () => {
    failures.length = 0;
    const request = http.request(url, { method: "POST", headers: { "Content-Length": 1000 } });
    request.on("error", () => undefined);
    request.write("half", () => setTimeout(() => request.destroy(), 50));
    await expect.poll(() => failures).toEqual(["request.aborted"]);
  });
});

describe("a private file sent", () => {
  it("comes whole, with its length and type, and nothing to keep it by", async () => {
    const [res, wanted] = await Promise.all([fetch(url), fetch(`${url}/fingerprint`).then((one) => one.json())]);
    expect(sha256(Buffer.from(await res.arrayBuffer()))).toBe(wanted);
    expect([res.headers.get("content-type"), res.headers.get("content-length"), res.headers.get("etag")]).toEqual(["image/jpeg", String(LIMIT - 7), null]);
  });
});

describe("a file's fingerprint", () => {
  it("is its SHA-256, worked out once for the same bytes", async () => {
    const pool = Buffer.from("a small file, kept in a larger piece of memory");
    expect(await fingerprintOf(pool.subarray(2, 12))).toBe(sha256(pool.subarray(2, 12)));
    const file = crypto.randomBytes(5000);
    expect(fingerprintOf(file)).toBe(fingerprintOf(file));
    expect(await fingerprintOf(file)).toBe(sha256(file));
  });
});
