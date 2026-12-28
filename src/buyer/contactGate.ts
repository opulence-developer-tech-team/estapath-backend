import { ContactStop } from "./enum";
import { IBuyer } from "./interface";
import { phoneUtil } from "../utils/phone";

export interface IContactGate {
  // Set when nobody may contact the buyer, or there is no way to.
  stop?: ContactStop;
  // Never set while `stop` is.
  phoneE164?: string;
  // A landline can be called, not messaged.
  canMessage: boolean;
}

/**
 * The one check before anybody or anything contacts a buyer (15 §5.1):
 * calls and messages from the daily list now, Phase 9's messages and copilot
 * and Phase 10 later. "Asked not to be contacted" is its first line.
 *
 * `buyerAsked`: the one way past that line (17 §A6). The buyer asked for a
 * paper of theirs, and the person sending it says so, each time.
 */
export const contactGate = (buyer: Pick<IBuyer, "optedOut" | "phoneE164">, { buyerAsked = false } = {}): IContactGate => {
  if (buyer.optedOut && !buyerAsked) return { stop: ContactStop.OptedOut, canMessage: false };
  if (!buyer.phoneE164) return { stop: ContactStop.NoPhone, canMessage: false };
  return { phoneE164: buyer.phoneE164, canMessage: !phoneUtil.isLandline(buyer.phoneE164) };
};
