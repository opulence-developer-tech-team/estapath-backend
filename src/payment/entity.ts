import mongoose, { Schema } from "mongoose";
import { IPayment } from "./interface";
import { PaymentMethod, PaymentSource } from "./enum";
import { tenantPlugin } from "../plugins/tenant";
import { appendOnlyPlugin } from "../plugins/appendOnly";
import { LEDGER_LIMITS } from "../ledger/constants";
import { moneyUtil } from "../utils/money";

// The original payment record (spec §8): never updated after creation.
const paymentSchema = new Schema<IPayment>(
  {
    amountMinor: { type: Number, required: true, min: 1, validate: moneyUtil.minorValidator },
    currency: { type: String, required: true, match: /^[A-Z]{3}$/ },
    paidAt: { type: Date, required: true },
    method: { type: String, enum: Object.values(PaymentMethod), required: true },
    reference: { type: String, trim: true, maxlength: LEDGER_LIMITS.reference },
    source: { type: String, enum: Object.values(PaymentSource), required: true },
    receiptFileId: { type: Schema.Types.ObjectId, ref: "StoredFile" },
    receiptHash: { type: String, match: /^[a-f0-9]{64}$/ },
    initialBuyerId: { type: Schema.Types.ObjectId, ref: "Buyer" },
    initialSaleId: { type: Schema.Types.ObjectId, ref: "Sale" },
    possibleDuplicateOfIds: {
      type: [{ type: Schema.Types.ObjectId, ref: "Payment" }],
      default: [],
      validate: { validator: (ids: unknown[]) => ids.length <= LEDGER_LIMITS.duplicates, message: "At most 5 possible duplicates." },
    },
    aiSuggestionId: { type: Schema.Types.ObjectId },
    importRowId: { type: Schema.Types.ObjectId },
    createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
    // 5b: the import it came from and the original reference (sheet row or
    // photo line), so an imported record can be traced to its source.
    importBatchId: { type: Schema.Types.ObjectId, ref: "ImportBatch" },
    importRef: { type: String, maxlength: 200 },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

paymentSchema.plugin(tenantPlugin);
paymentSchema.plugin(appendOnlyPlugin);

paymentSchema.index({ organizationId: 1, importBatchId: 1 }, { partialFilterExpression: { importBatchId: { $exists: true } } });

paymentSchema.index({ organizationId: 1, receiptHash: 1 });
paymentSchema.index({ organizationId: 1, amountMinor: 1, paidAt: 1 });
paymentSchema.index({ organizationId: 1, reference: 1 });
paymentSchema.index({ organizationId: 1, paidAt: -1 });

export const Payment = mongoose.model<IPayment>("Payment", paymentSchema);
