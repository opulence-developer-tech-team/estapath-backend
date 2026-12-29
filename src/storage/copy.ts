import crypto from "crypto";
import { FileExistsError } from "./error";
import { ICopyResult, IFileToCopy, IStorageAdapter } from "./interface";

const fingerprint = (bytes: Buffer) => crypto.createHash("sha256").update(bytes).digest("hex");

/**
 * Copies every file that has a record from one store to another, then reads
 * each back and compares it (18 §F5). It can be run again, never deletes, and
 * never overwrites: a different file under the same key is reported.
 */
export const copyFiles = async (from: IStorageAdapter, to: IStorageAdapter, files: AsyncIterable<IFileToCopy> | Iterable<IFileToCopy>): Promise<ICopyResult> => {
  const result: ICopyResult = { copied: 0, alreadyThere: 0, missing: [], different: [] };
  for await (const { key, sizeBytes, sha256 } of files) {
    const isRight = (bytes: Buffer) => bytes.length === sizeBytes && (!sha256 || sha256 === fingerprint(bytes));
    const bytes = await from.get(key);
    if (!bytes) {
      // Saved straight into the second store, since the move.
      const there = await to.get(key);
      if (!there) result.missing.push(key);
      else if (isRight(there)) result.alreadyThere++;
      else result.different.push(key);
      continue;
    }
    if (!isRight(bytes)) {
      result.different.push(key);
      continue;
    }
    const mark = fingerprint(bytes);
    let isNew = true;
    try {
      await to.put(key, bytes);
    } catch (error) {
      if (!(error instanceof FileExistsError)) throw error;
      isNew = false;
    }
    const kept = await to.get(key);
    if (!kept || fingerprint(kept) !== mark) result.different.push(key);
    else if (isNew) result.copied++;
    else result.alreadyThere++;
  }
  return result;
};
