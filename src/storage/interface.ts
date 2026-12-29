export interface IStorageAdapter {
  // Never overwrites: a key that is taken is refused (FileExistsError).
  put(key: string, bytes: Buffer): Promise<void>;
  // Null when there is no such file.
  get(key: string): Promise<Buffer | null>;
  // Erasing what isn't there is not a mistake.
  remove(key: string): Promise<void>;
  // Every file's key, in pages.
  keys(): AsyncIterable<string>;
  // Refuses to go on when somebody who isn't signed in can read a file.
  checkPrivate(): Promise<void>;
}

export interface IS3Settings {
  endpoint: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  timeoutMs: number;
}

// One stored file, as its record describes it.
export interface IFileToCopy {
  key: string;
  sizeBytes: number;
  sha256?: string;
}

export interface ICopyResult {
  copied: number;
  alreadyThere: number;
  // On the record, but not in the first store.
  missing: string[];
  // Not what the record says, or not the same in the second store.
  different: string[];
}
