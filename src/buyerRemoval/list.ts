import { Types } from "mongoose";
import config from "../config";
import { FileExistsError } from "../storage/error";
import { IStorageAdapter } from "../storage/interface";
import { LocalAdapter } from "../storage/local";
import { S3Adapter } from "../storage/s3";
import { StorageDriver } from "../utils/enum";
import { REMOVAL_KEY } from "./constants";
import { IListedRemoval } from "./interface";

const adapters: Record<StorageDriver, () => IStorageAdapter> = {
  [StorageDriver.Local]: () => new LocalAdapter(config.buyerRemoval.list.localDir, REMOVAL_KEY),
  [StorageDriver.S3]: () => new S3Adapter(config.buyerRemoval.list.s3, REMOVAL_KEY),
};

/**
 * The list of removals kept outside the database (18 §E2, step 5): one tiny
 * file for each, ids and dates only. A backup brings a removed buyer's details
 * back; this list, kept apart from both, says who must be removed again.
 */
class RemovalList {
  public readonly store = adapters[config.buyerRemoval.list.driver]();

  private keyOf({ organizationId, buyerId }: { organizationId: Types.ObjectId | string; buyerId: Types.ObjectId | string }) {
    return `org/${String(organizationId)}/removals/${String(buyerId)}`;
  }

  // Written once. One that is there already says the same.
  public async write(removal: IListedRemoval) {
    try {
      await this.store.put(this.keyOf(removal), Buffer.from(JSON.stringify(removal)));
    } catch (error) {
      if (!(error instanceof FileExistsError)) throw error;
    }
  }

  public async *read(): AsyncGenerator<IListedRemoval> {
    for await (const key of this.store.keys()) {
      if (!REMOVAL_KEY.test(key)) continue;
      const bytes = await this.store.get(key);
      if (bytes) yield JSON.parse(bytes.toString("utf8")) as IListedRemoval;
    }
  }
}

export const removalList = new RemovalList();
