import mongoose, { Schema } from "mongoose";
import { IPaymentParty } from "./interface";
import { tenantPlugin } from "../plugins/tenant";
import { neverDeletedPlugin } from "../plugins/neverDeleted";
import { LEDGER_LIMITS } from "../ledger/constants";

// Only the anonymisation process may update it (07 §5).
const paymentPartySchema = new Schema<IPaymentParty>(
  {
    paymentId: { type: Schema.Types.ObjectId, ref: "Payment", required: true, immutable: true },
    senderName: { type: String, trim: true, maxlength: LEDGER_LIMITS.senderName },
    senderBank: { type: String, trim: true, maxlength: LEDGER_LIMITS.senderBank },
    senderAccountLast4: { type: String, match: /^\d{4}$/ },
    anonymisedAt: { type: Date },
  },
  { timestamps: true }
);

paymentPartySchema.plugin(tenantPlugin);
paymentPartySchema.plugin(neverDeletedPlugin);

paymentPartySchema.index({ paymentId: 1 }, { unique: true });

export const PaymentParty = mongoose.model<IPaymentParty>("PaymentParty", paymentPartySchema);
