import { ClientSession } from "mongoose";
import { BuyerAttribution } from "./entity";
import { IAttributionInput } from "./interface";

class BuyerAttributionService {
  // A new touch; the first for the buyer is marked as such.
  public async record(input: IAttributionInput, session: ClientSession) {
    const earlier = await BuyerAttribution.exists({ buyerId: input.buyerId }).session(session);
    const [created] = await BuyerAttribution.create([{ ...input, touchedAt: input.touchedAt ?? new Date(), isFirstTouch: !earlier }], { session });
    return created;
  }
}

export const buyerAttributionService = new BuyerAttributionService();
