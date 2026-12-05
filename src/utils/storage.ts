import fs from "fs/promises";
import path from "path";
import config from "../config";
import { StorageDriver } from "./enum";
import { STORAGE_KEY } from "../storedFile/constants";

interface IStorageAdapter {
  put(key: string, bytes: Buffer): Promise<void>;
  get(key: string): Promise<Buffer | null>;
  remove(key: string): Promise<void>;
}

// A folder on the API's own disk (development, the walkthrough). Keys are
// checked against STORAGE_KEY, so no path ever leaves the folder.
class LocalAdapter implements IStorageAdapter {
  constructor(private readonly root: string) {}

  private pathOf(key: string) {
    if (!STORAGE_KEY.test(key)) throw new Error("Invalid storage key.");
    const full = path.resolve(this.root, key);
    if (!full.startsWith(this.root + path.sep)) throw new Error("Invalid storage key.");
    return full;
  }

  public async put(key: string, bytes: Buffer) {
    const full = this.pathOf(key);
    await fs.mkdir(path.dirname(full), { recursive: true, mode: 0o700 });
    // wx: never overwrite an existing file.
    await fs.writeFile(full, bytes, { flag: "wx", mode: 0o600 });
  }

  public async get(key: string) {
    try {
      return await fs.readFile(this.pathOf(key));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw error;
    }
  }

  public async remove(key: string) {
    await fs.rm(this.pathOf(key), { force: true });
  }
}

/**
 * Private file storage (02 D7). Files are never public: the API reads them
 * back and serves them to signed-in users of the same organisation.
 */
const adapters: Record<StorageDriver, () => IStorageAdapter> = {
  [StorageDriver.Local]: () => new LocalAdapter(config.storage.localDir),
};

export const storageUtil: IStorageAdapter = adapters[config.storage.driver]();
