import { VerificationStatus } from "../paymentState/enum";
import { IPaymentState } from "../paymentState/interface";
import { ReceiptStanding } from "./enum";
import { IIssuedReceipt } from "./interface";

type State = Pick<IPaymentState, "verificationStatus" | "currentBuyerId" | "currentSaleId" | "reversedMinor" | "refundedMinor">;
type Said = Pick<IIssuedReceipt, "buyerId" | "matchedSaleId" | "reversedMinor" | "refundedMinor">;

const same = (a?: unknown, b?: unknown) => String(a ?? "") === String(b ?? "");

/**
 * Is what it says still so (17 §A2)? Worked out from the payment, never
 * kept. A receipt that said "held for you" stays true when the same buyer's
 * money is later put towards a plot, though that writes a new match: from no
 * sale to a sale is not a change; from a sale to anything else is.
 */
export const isStillTrue = (receipt: Said, state: State) =>
  state.verificationStatus === VerificationStatus.Confirmed &&
  same(state.currentBuyerId, receipt.buyerId) &&
  (!receipt.matchedSaleId || same(state.currentSaleId, receipt.matchedSaleId)) &&
  state.reversedMinor === receipt.reversedMinor &&
  state.refundedMinor === receipt.refundedMinor;

// `newer`: the same buyer's next receipt for this payment, if there is one.
export const standingOf = (receipt: Said, state: State, newer?: unknown) =>
  !isStillTrue(receipt, state) ? ReceiptStanding.NotValid : newer ? ReceiptStanding.Replaced : ReceiptStanding.Valid;
