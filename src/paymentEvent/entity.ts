import mongoose, { Schema } from "mongoose";
import { IPaymentEvent } from "./interface";
import { PaymentActorType, PaymentEventType } from "./enum";
import { tenantPlugin } from "../plugins/tenant";
import { appendOnlyPlugin } from "../plugins/appendOnly";
import { PaymentMethod } from "../payment/enum";
import { LEDGER_LIMITS } from "../ledger/constants";
import { moneyUtil } from "../utils/money";

const CHAINED = [PaymentEventType.Matched, PaymentEventType.VerificationConfirmed, PaymentEventType.VerificationRejected];
const WITH_AMOUNT = [PaymentEventType.Reversed, PaymentEventType.Refunded];

// Each decision about a payment, in order (07 §5, 04 §6). The current
// outcome of a chain is its tip; nothing is ever edited.
const paymentEventSchema = new Schema<IPaymentEvent>(
  {
    paymentId: { type: Schema.Types.ObjectId, ref: "Payment", required: true },
    sequence: { type: Number, required: true, min: 1 },
    type: { type: String, enum: Object.values(PaymentEventType), required: true },
    chainKey: { type: String, maxlength: 40 },
    supersedesEventId: { type: Schema.Types.ObjectId, ref: "PaymentEvent" },
    buyerId: { type: Schema.Types.ObjectId, ref: "Buyer" },
    saleId: { type: Schema.Types.ObjectId, ref: "Sale" },
    expectedInstalmentIds: {
      type: [{ type: Schema.Types.ObjectId, ref: "Instalment" }],
      default: [],
      validate: { validator: (ids: unknown[]) => ids.length <= LEDGER_LIMITS.expectedInstalments, message: "At most 24 instalments." },
    },
    amountMinor: { type: Number, min: 1, validate: moneyUtil.minorValidator },
    currency: { type: String, match: /^[A-Z]{3}$/ },
    refund: {
      type: new Schema(
        {
          method: { type: String, enum: Object.values(PaymentMethod), required: true },
          payoutReference: { type: String, required: true, trim: true, maxlength: LEDGER_LIMITS.payoutReference },
          paidOutAt: { type: Date, required: true },
        },
        { _id: false }
      ),
    },
    effectiveAt: { type: Date, required: true },
    reason: { type: String, trim: true, maxlength: LEDGER_LIMITS.reason },
    actorType: { type: String, enum: Object.values(PaymentActorType), required: true },
    actorUserId: { type: Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

paymentEventSchema.plugin(tenantPlugin);
paymentEventSchema.plugin(appendOnlyPlugin);

paymentEventSchema.pre("validate", function (this: IPaymentEvent) {
  if (CHAINED.includes(this.type) !== Boolean(this.chainKey)) this.invalidate("chainKey", "Only match and verification events have a chain key.");
  if (this.type === PaymentEventType.Matched && !this.buyerId) this.invalidate("buyerId", "A match names the buyer.");
  if (WITH_AMOUNT.includes(this.type) && !this.amountMinor) this.invalidate("amountMinor", "Reversals and refunds have an amount.");
  if ((this.type === PaymentEventType.Refunded) !== Boolean(this.refund)) this.invalidate("refund", "Only a refund has payout details.");
  const needsReason = this.type === PaymentEventType.VerificationRejected || WITH_AMOUNT.includes(this.type) || Boolean(this.supersedesEventId);
  if (needsReason && !this.reason) this.invalidate("reason", "Please give a reason.");
});

paymentEventSchema.index({ paymentId: 1, sequence: 1 }, { unique: true });
paymentEventSchema.index({ paymentId: 1, chainKey: 1 }, { unique: true, partialFilterExpression: { chainKey: { $exists: true } } });
paymentEventSchema.index({ organizationId: 1, type: 1, createdAt: -1 });
paymentEventSchema.index({ organizationId: 1, buyerId: 1, createdAt: -1 });
paymentEventSchema.index({ organizationId: 1, saleId: 1, createdAt: -1 });

export const PaymentEvent = mongoose.model<IPaymentEvent>("PaymentEvent", paymentEventSchema);
