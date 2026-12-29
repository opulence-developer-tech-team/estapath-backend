import { Types } from "mongoose";
import { Buyer } from "../buyer/entity";
import { PaymentState } from "../paymentState/entity";
import { IUser } from "../user/interface";
import { Role } from "../user/enum";
import { Payment } from "./entity";

/**
 * Which of these payments a person may open, by the one rule (P4-S3): an
 * Owner/Admin every one; a sales rep those matched to their buyers, and the
 * unmatched ones they recorded. Any list or warning that names a payment
 * goes through here, so it never says more than opening it would.
 */
export const visiblePaymentIds = async (user: IUser, paymentIds: Types.ObjectId[]): Promise<Set<string>> => {
  if (user.role === Role.OwnerAdmin || !paymentIds.length) return new Set(paymentIds.map(String));
  const [states, recorded] = await Promise.all([
    PaymentState.find({ paymentId: { $in: paymentIds } }).select("paymentId currentBuyerId").lean(),
    Payment.find({ _id: { $in: paymentIds }, createdBy: user._id }).select("_id").lean(),
  ]);
  const buyerIds = states.flatMap((state) => (state.currentBuyerId ? [state.currentBuyerId] : []));
  const buyers = buyerIds.length ? await Buyer.find({ _id: { $in: buyerIds }, assignedUserId: user._id }).setOptions({ withRemoved: true }).select("_id").lean() : [];
  const theirs = new Set(buyers.map((buyer) => String(buyer._id)));
  const own = new Set(recorded.map((payment) => String(payment._id)));
  return new Set(states.filter((state) => (state.currentBuyerId ? theirs.has(String(state.currentBuyerId)) : own.has(String(state.paymentId)))).map((state) => String(state.paymentId)));
};
