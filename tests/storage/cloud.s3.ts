import { describe, expect, it } from "vitest";
import { STORAGE_KEY } from "../../src/storedFile/constants";
import { S3Adapter } from "../../src/storage/s3";
import { holdsTheContract, newKey } from "./contract";

// `npm run test:storage`: the same tests against a real S3 store on this
// computer (SeaweedFS, docker-compose.yml "files").
const settings = { endpoint: "http://127.0.0.1:8333", region: "auto", bucket: "estapath-files", accessKeyId: "estapath-local", secretAccessKey: "only-on-this-computer", timeoutMs: 10_000 };
const cloud = new S3Adapter(settings, STORAGE_KEY);

describe("files in an S3 store", () => {
  holdsTheContract(() => cloud);

  it("refuses anyone who isn't signed in: to read, to list, to save", async () => {
    const key = newKey();
    await cloud.put(key, Buffer.from("private"));
    const at = `${settings.endpoint}/${settings.bucket}`;
    for (const [url, method] of [[`${at}/${key}`, "GET"], [`${at}/${key}`, "HEAD"], [at, "GET"], [`${at}/${newKey()}`, "PUT"], [`${at}/${key}`, "DELETE"]]) {
      expect((await fetch(url, { method, ...(method === "PUT" && { body: "x" }) })).status, `${method} ${url}`).toBe(403);
    }
    expect(String(await cloud.get(key))).toBe("private");
    await expect(cloud.checkPrivate()).resolves.toBeUndefined();
  });

  it("answers 'try again', not 'no such file', with a wrong password", async () => {
    const wrong = new S3Adapter({ ...settings, secretAccessKey: "wrong" }, STORAGE_KEY);
    await expect(wrong.get(newKey())).rejects.toMatchObject({ status: 503 });
  });
});
