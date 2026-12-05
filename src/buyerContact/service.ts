import { ClientSession, Types } from "mongoose";
import { BuyerContact } from "./entity";
import { ContactChannel, ContactSource } from "./enum";
import { PreferredChannel } from "../buyer/enum";

// A phone number reaches the buyer on these channels.
const PHONE_CHANNELS = [ContactChannel.WhatsApp, ContactChannel.Sms, ContactChannel.Call];

const isPreferred = (channel: ContactChannel, preferred: PreferredChannel) => String(channel) === String(preferred);

// Every query here runs in the request's organisation (tenant plugin).
class BuyerContactService {
  public async addPhone(
    buyerId: Types.ObjectId,
    phoneE164: string,
    preferred: PreferredChannel,
    session: ClientSession,
    source = ContactSource.Manual
  ) {
    return BuyerContact.insertMany(
      PHONE_CHANNELS.map((channel) => ({ buyerId, channel, address: phoneE164, isPreferred: isPreferred(channel, preferred), source })),
      { session }
    );
  }

  // A new number replaces the old one on the phone channels.
  public async changePhone(buyerId: Types.ObjectId, phoneE164: string, session: ClientSession) {
    await BuyerContact.updateMany({ buyerId, channel: { $in: PHONE_CHANNELS }, active: true }, { address: phoneE164, verified: false }, { session });
  }

  public async setPreferred(buyerId: Types.ObjectId, preferred: PreferredChannel, session: ClientSession) {
    await BuyerContact.bulkWrite(
      Object.values(ContactChannel).map((channel) => ({
        updateMany: { filter: { buyerId, channel, active: true }, update: { isPreferred: isPreferred(channel, preferred) } },
      })),
      { session }
    );
  }

  // When the buyer is deleted, their numbers are free for a new buyer.
  public async detach(buyerId: Types.ObjectId, session: ClientSession) {
    await BuyerContact.updateMany({ buyerId, active: true }, { active: false }, { session });
  }

  public async listForBuyer(buyerId: Types.ObjectId) {
    return BuyerContact.find({ buyerId, active: true }).sort({ channel: 1 }).lean();
  }
}

export const buyerContactService = new BuyerContactService();
