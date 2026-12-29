import { ClientSession, Types } from "mongoose";
import { BuyerRemoval } from "./entity";
import { RemovalStep } from "./enum";

/**
 * Something new was saved about a buyer whose details are gone: a payment on
 * a debt that came back (18 §E3). The worker goes through everything again,
 * so the new sender's name doesn't stay.
 */
export const removeAgain = (buyerId: Types.ObjectId, session: ClientSession) =>
  BuyerRemoval.updateOne({ buyerId }, { $set: { step: RemovalStep.Records, dueAt: new Date() }, $unset: { finishedAt: 1 } }, { session });
