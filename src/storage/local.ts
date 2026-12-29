import fs from "fs/promises";
import path from "path";
import { FileExistsError } from "./error";
import { IStorageAdapter } from "./interface";

const hasCode = (error: unknown, code: string) => (error as NodeJS.ErrnoException).code === code;

// A folder on the API's own disk: development and tests, refused in
// production. Keys are checked, so no path ever leaves the folder.
export class LocalAdapter implements IStorageAdapter {
  constructor(private readonly root: string, private readonly pattern: RegExp) {}

  private pathOf(key: string) {
    if (!this.pattern.test(key)) throw new Error("Invalid storage key.");
    const full = path.resolve(this.root, key);
    if (!full.startsWith(this.root + path.sep)) throw new Error("Invalid storage key.");
    return full;
  }

  public async put(key: string, bytes: Buffer) {
    const full = this.pathOf(key);
    await fs.mkdir(path.dirname(full), { recursive: true, mode: 0o700 });
    try {
      // wx: never overwrite an existing file.
      await fs.writeFile(full, bytes, { flag: "wx", mode: 0o600 });
    } catch (error) {
      if (hasCode(error, "EEXIST")) throw new FileExistsError();
      throw error;
    }
  }

  public async get(key: string) {
    try {
      return await fs.readFile(this.pathOf(key));
    } catch (error) {
      if (hasCode(error, "ENOENT")) return null;
      throw error;
    }
  }

  public async remove(key: string) {
    await fs.rm(this.pathOf(key), { force: true });
  }

  public async *keys() {
    const entries = await fs.readdir(this.root, { recursive: true, withFileTypes: true }).catch((error) => {
      if (hasCode(error, "ENOENT")) return [];
      throw error;
    });
    for (const entry of entries) if (entry.isFile()) yield path.relative(this.root, path.join(entry.parentPath, entry.name)).split(path.sep).join("/");
  }

  // Nothing outside this computer reaches the folder.
  public async checkPrivate() {}
}
