import mongoose, { Schema } from "mongoose";
import { IPaymentState } from "./interface";
import { VerificationStatus } from "./enum";
import { tenantPlugin } from "../plugins/tenant";
import { neverDeletedPlugin } from "../plugins/neverDeleted";
import { LEDGER_LIMITS } from "../ledger/constants";
import { moneyUtil } from "../utils/money";

const minor = { type: Number, required: true, validate: moneyUtil.minorValidator };

// A payment's current status and figures, and its lock (07 §5). Written only
// by ledgerService with { lastSequence: n } in the filter, in the same
// transaction as the events; rebuildable from PaymentEvent + LedgerEntry.
const paymentStateSchema = new Schema<IPaymentState>(
  {
    paymentId: { type: Schema.Types.ObjectId, ref: "Payment", required: true, immutable: true },
    lastSequence: { type: Number, required: true, min: 0 },
    verificationStatus: { type: String, enum: Object.values(VerificationStatus), required: true },
    currentVerificationEventId: { type: Schema.Types.ObjectId, ref: "PaymentEvent" },
    currentMatchEventId: { type: Schema.Types.ObjectId, ref: "PaymentEvent" },
    currentBuyerId: { type: Schema.Types.ObjectId, ref: "Buyer" },
    currentSaleId: { type: Schema.Types.ObjectId, ref: "Sale" },
    // Whether the payment has a buyer: MongoDB can't put "field missing" in a
    // partial index, so the unmatched queue reads this flag.
    isMatched: { type: Boolean, required: true },
    expectedInstalmentIds: {
      type: [{ type: Schema.Types.ObjectId, ref: "Instalment" }],
      default: [],
      validate: { validator: (ids: unknown[]) => ids.length <= LEDGER_LIMITS.expectedInstalments, message: "At most 24 instalments." },
    },
    appliedMinor: minor,
    creditMinor: minor,
    unappliedMinor: minor,
    reversedMinor: minor,
    refundedMinor: minor,
    isDuplicateFlagged: { type: Boolean, required: true },
    paidAt: { type: Date, required: true },
    amountMinor: minor,
    lastOperationId: { type: String, required: true },
  },
  { timestamps: true }
);

paymentStateSchema.plugin(tenantPlugin);
paymentStateSchema.plugin(neverDeletedPlugin);

paymentStateSchema.index({ paymentId: 1 }, { unique: true });
paymentStateSchema.index({ organizationId: 1, verificationStatus: 1, paidAt: -1 });
paymentStateSchema.index({ organizationId: 1, currentSaleId: 1 });
paymentStateSchema.index({ organizationId: 1, currentBuyerId: 1 });
// The unmatched queue: payments with no buyer yet.
paymentStateSchema.index(
  { organizationId: 1, currentBuyerId: 1, verificationStatus: 1 },
  { name: "unmatched_queue", partialFilterExpression: { isMatched: false } }
);

export const PaymentState = mongoose.model<IPaymentState>("PaymentState", paymentStateSchema);
