import http from "http";
import { AddressInfo } from "net";
import { afterEach, describe, expect, it } from "vitest";
import { STORAGE_KEY } from "../../src/storedFile/constants";
import { S3Adapter } from "../../src/storage/s3";
import { newKey } from "./contract";

// A store that misbehaves (18 §F2, correction 9). The real one is in
// cloud.s3.ts; this one can be told to be slow, broken or half done.
let server: http.Server | undefined;
afterEach(() => {
  server?.closeAllConnections();
  server?.close();
});

const storeThat = async (answer: (request: http.IncomingMessage, response: http.ServerResponse, count: number) => void) => {
  let count = 0;
  server = http.createServer((request, response) => answer(request, response, ++count));
  await new Promise<void>((resolve) => server!.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  const files = new S3Adapter({ endpoint: `http://127.0.0.1:${port}`, region: "auto", bucket: "files", accessKeyId: "a", secretAccessKey: "b", timeoutMs: 300 }, STORAGE_KEY);
  return { files, asked: () => count };
};
const AGAIN = { status: 503, description: "The files can't be reached right now. Try again in a moment." };

describe("a store in trouble", () => {
  it("that never answers: gives up in time, having asked twice", async () => {
    const { files, asked } = await storeThat(() => undefined);
    const started = Date.now();
    await expect(files.get(newKey())).rejects.toMatchObject(AGAIN);
    expect(Date.now() - started).toBeLessThan(2000);
    expect(asked()).toBe(2);
  });

  it("that stops halfway through a file and says nothing more: gives up in time", async () => {
    const { files, asked } = await storeThat((_, response) => {
      response.writeHead(200, { "Content-Length": "1000" });
      response.write("half");
    });
    const started = Date.now();
    await expect(files.get(newKey())).rejects.toMatchObject(AGAIN);
    expect(Date.now() - started).toBeLessThan(2000);
    expect(asked()).toBe(2);
  });

  it("that breaks off halfway through a file: never hands over half a file", async () => {
    const { files } = await storeThat((_, response) => {
      response.writeHead(200, { "Content-Length": "1000" });
      response.write("half", () => response.destroy());
    });
    await expect(files.get(newKey())).rejects.toMatchObject(AGAIN);
  });

  it("that fails once: the second try gives the file", async () => {
    const { files } = await storeThat((_, response, count) => (count === 1 ? response.writeHead(500).end() : response.writeHead(200, { "Content-Length": "5" }).end("whole")));
    expect(String(await files.get(newKey()))).toBe("whole");
  });

  it("that is down: says so for a read, a save and an erase", async () => {
    const { files } = await storeThat(() => undefined);
    server!.closeAllConnections();
    await new Promise((resolve) => server!.close(resolve));
    await expect(files.get(newKey())).rejects.toMatchObject(AGAIN);
    await expect(files.put(newKey(), Buffer.from("x"))).rejects.toMatchObject(AGAIN);
    await expect(files.remove(newKey())).rejects.toMatchObject(AGAIN);
    // The app still starts: files answer "try again" until the store is back.
    await expect(files.checkPrivate()).resolves.toBeUndefined();
  });

  it("a save is asked for once only: it is never repeated blindly", async () => {
    const { files, asked } = await storeThat((_, response) => response.writeHead(500).end());
    await expect(files.put(newKey(), Buffer.from("x"))).rejects.toMatchObject(AGAIN);
    expect(asked()).toBe(1);
  });

  it("that lets anybody read: the app refuses to start", async () => {
    const { files } = await storeThat((_, response) => response.writeHead(200).end("private"));
    await expect(files.checkPrivate()).rejects.toThrow("The storage bucket is public");
  });
});
