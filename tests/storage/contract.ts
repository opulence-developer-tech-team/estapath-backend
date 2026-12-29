import crypto from "crypto";
import { expect, it } from "vitest";
import { FileExistsError } from "../../src/storage/error";
import { IStorageAdapter } from "../../src/storage/interface";

// One set of tests for every place files can be kept (18 §F4).
export const newKey = () => `org/${"a".repeat(24)}/receipt/${crypto.randomUUID()}`;

export const holdsTheContract = (files: () => IStorageAdapter) => {
  it("gives back exactly the bytes it was given", async () => {
    const key = newKey();
    const bytes = crypto.randomBytes(70_000);
    await files().put(key, bytes);
    expect(Buffer.compare((await files().get(key))!, bytes)).toBe(0);
  });

  it("keeps a file of 12 MB, the largest allowed, whole", async () => {
    const key = newKey();
    const bytes = crypto.randomBytes(12 * 1024 * 1024);
    await files().put(key, bytes);
    expect(Buffer.compare((await files().get(key))!, bytes)).toBe(0);
    await files().remove(key);
  });

  it("answers nothing for a file that isn't there", async () => {
    expect(await files().get(newKey())).toBeNull();
  });

  it("never overwrites: the second save is refused and the first file stays", async () => {
    const key = newKey();
    await files().put(key, Buffer.from("the first"));
    await expect(files().put(key, Buffer.from("the second"))).rejects.toBeInstanceOf(FileExistsError);
    expect(String(await files().get(key))).toBe("the first");
  });

  it("lets one of ten win when all save the same key at once", async () => {
    const key = newKey();
    const saves = await Promise.allSettled(Array.from({ length: 10 }, (_, index) => files().put(key, Buffer.from(`writer ${index}`))));
    const winners = saves.flatMap(({ status }, index) => (status === "fulfilled" ? [index] : []));
    expect(winners).toHaveLength(1);
    expect(String(await files().get(key))).toBe(`writer ${winners[0]}`);
  });

  it("erases a file, and erasing it again is not a mistake", async () => {
    const key = newKey();
    await files().put(key, Buffer.from("gone soon"));
    await files().remove(key);
    await files().remove(key);
    expect(await files().get(key)).toBeNull();
  });

  it("names every file it holds, each once", async () => {
    const mine = [newKey(), newKey(), newKey()];
    for (const key of mine) await files().put(key, Buffer.from("one"));
    const all: string[] = [];
    for await (const key of files().keys()) all.push(key);
    expect(all.filter((key) => mine.includes(key)).sort()).toEqual([...mine].sort());
    expect(new Set(all).size).toBe(all.length);
  });

  it("saves and reads ten files at once", async () => {
    const all = Array.from({ length: 10 }, () => ({ key: newKey(), bytes: crypto.randomBytes(200_000) }));
    await Promise.all(all.map(({ key, bytes }) => files().put(key, bytes)));
    const read = await Promise.all(all.map(({ key }) => files().get(key)));
    read.forEach((bytes, index) => expect(Buffer.compare(bytes!, all[index].bytes)).toBe(0));
  });

  it.each(["../../etc/passwd", "org/../../secret", "/etc/passwd", "org/x/receipt/1", ""])("refuses the key %j before asking anybody", async (key) => {
    await expect(files().get(key)).rejects.toThrow("Invalid storage key.");
    await expect(files().put(key, Buffer.from("x"))).rejects.toThrow("Invalid storage key.");
    await expect(files().remove(key)).rejects.toThrow("Invalid storage key.");
  });
};
