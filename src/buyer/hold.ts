import { ClientSession, Types } from "mongoose";
import { Buyer } from "./entity";
import { IBuyer } from "./interface";

/**
 * Reads a buyer inside a transaction that adds money or a sale for them, and
 * holds them until it ends. The payment itself is a new document, so without
 * this a removal of the buyer's details at the same moment would see no
 * payment, the payment would see a buyer, and both would be saved. Now both
 * write the buyer, so the second one starts again and sees the first.
 * The same one round trip as reading them.
 */
export const holdBuyer = (id: Types.ObjectId | string, session: ClientSession, removedToo = false) =>
  Buyer.findOneAndUpdate({ _id: id }, { $inc: { holds: 1 } }, { session, returnDocument: "after", timestamps: false, withRemoved: removedToo } as object) as unknown as Promise<IBuyer | null>;
