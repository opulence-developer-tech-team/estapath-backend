import config from "../config";
import { StorageDriver } from "./enum";
import { STORAGE_KEY } from "../storedFile/constants";
import { IStorageAdapter } from "../storage/interface";
import { LocalAdapter } from "../storage/local";
import { S3Adapter } from "../storage/s3";

/**
 * Private file storage (02 D7). Files are never public and have no links: the
 * API reads them back and serves them to signed-in users of the same
 * organisation. Production uses S3 (Cloudflare R2, 18 §F); the folder is for
 * development and tests.
 */
const adapters: Record<StorageDriver, () => IStorageAdapter> = {
  [StorageDriver.Local]: () => new LocalAdapter(config.storage.localDir, STORAGE_KEY),
  [StorageDriver.S3]: () => new S3Adapter(config.storage.s3, STORAGE_KEY),
};

export const storageUtil: IStorageAdapter = adapters[config.storage.driver]();
