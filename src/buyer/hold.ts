import { ClientSession, Types } from "mongoose";
import { Buyer } from "./entity";
import { IBuyer } from "./interface";

const hold = { $inc: { holds: 1 } };

/**
 * Reads a buyer inside a transaction that adds money, a sale or a visit for
 * them, and holds them until it ends. A payment is a new document, so without
 * this a removal of the buyer's details at the same moment would see no
 * payment, the payment would see a buyer, and both would be saved. Now both
 * write the buyer, so the second one starts again and sees the first.
 * The same one round trip as reading them. `scope`: whose buyers they may be.
 */
export const holdBuyer = (id: Types.ObjectId | string, session: ClientSession, { removedToo = false, scope = {} }: { removedToo?: boolean; scope?: Record<string, unknown> } = {}) =>
  Buyer.findOneAndUpdate({ _id: id, ...scope }, hold, { session, returnDocument: "after", timestamps: false, withRemoved: removedToo } as object) as unknown as Promise<IBuyer | null>;

/** The same for buyers who were read together. */
export const holdBuyers = (ids: Types.ObjectId[], session: ClientSession) => Buyer.updateMany({ _id: { $in: ids } }, hold, { session, timestamps: false });
