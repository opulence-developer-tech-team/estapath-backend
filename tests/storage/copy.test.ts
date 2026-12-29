import crypto from "crypto";
import fs from "fs";
import os from "os";
import path from "path";
import { afterAll, describe, expect, it } from "vitest";
import { STORAGE_KEY } from "../../src/storedFile/constants";
import { copyFiles } from "../../src/storage/copy";
import { LocalAdapter } from "../../src/storage/local";
import { newKey } from "./contract";

const roots = [0, 1].map(() => fs.mkdtempSync(path.join(os.tmpdir(), "estapath-copy-")));
afterAll(() => roots.forEach((root) => fs.rmSync(root, { recursive: true, force: true })));

describe("copying files to another store (18 §F5)", () => {
  it("copies, counts, can be run again, never overwrites and never deletes", async () => {
    const [from, to] = roots.map((root) => new LocalAdapter(root, STORAGE_KEY));
    const make = async (words: string) => {
      const bytes = Buffer.from(words);
      const key = newKey();
      await from.put(key, bytes);
      return { key, sizeBytes: bytes.length, sha256: crypto.createHash("sha256").update(bytes).digest("hex") };
    };
    const good = [await make("one"), await make("two")];
    const taken = await make("mine");
    await to.put(taken.key, Buffer.from("somebody else's"));
    const damaged = { ...(await make("three")), sha256: "0".repeat(64) };
    const lost = { key: newKey(), sizeBytes: 3 };
    const all = [...good, taken, damaged, lost];
    expect(await copyFiles(from, to, all)).toEqual({ copied: 2, alreadyThere: 0, missing: [lost.key], different: [taken.key, damaged.key] });
    expect(await copyFiles(from, to, all)).toMatchObject({ copied: 0, alreadyThere: 2 });
    expect(String(await to.get(taken.key))).toBe("somebody else's");
    expect(String(await from.get(good[0].key))).toBe("one");
  });

  it("run again after the app has saved straight into the second store: those files are there, not missing", async () => {
    const [from, to] = roots.map((root) => new LocalAdapter(root, STORAGE_KEY));
    const [key, broken] = [newKey(), newKey()];
    const bytes = Buffer.from("saved after the move");
    await to.put(key, bytes);
    await to.put(broken, Buffer.from("something else"));
    expect(await copyFiles(from, to, [{ key, sizeBytes: bytes.length }, { key: broken, sizeBytes: bytes.length }])).toEqual({ copied: 0, alreadyThere: 1, missing: [], different: [broken] });
  });
});
