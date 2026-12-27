import mongoose, { Schema } from "mongoose";
import { ILedgerEntry } from "./interface";
import { LedgerEntryType } from "./enum";
import { tenantPlugin } from "../plugins/tenant";
import { appendOnlyPlugin } from "../plugins/appendOnly";
import { INSTALMENT_LOTS, LEDGER_LIMITS, LOT_ADJUSTMENTS, UNAPPLIED_TYPES } from "../ledger/constants";
import { moneyUtil } from "../utils/money";

const ON_INSTALMENT = [...INSTALMENT_LOTS, LedgerEntryType.AllocationReversed, LedgerEntryType.AllocationRefunded, LedgerEntryType.AllocationReleased];

// Where confirmed money sits (04 §2, 07 §5). Every allocation, reversal,
// refund and credit movement is one entry; nothing is ever edited.
const ledgerEntrySchema = new Schema<ILedgerEntry>(
  {
    buyerId: { type: Schema.Types.ObjectId, ref: "Buyer", required: true },
    paymentId: { type: Schema.Types.ObjectId, ref: "Payment", required: true },
    saleId: { type: Schema.Types.ObjectId, ref: "Sale" },
    paymentEventId: { type: Schema.Types.ObjectId, ref: "PaymentEvent" },
    scheduleVersionId: { type: Schema.Types.ObjectId, ref: "ScheduleVersion" },
    adminReallocationId: { type: Schema.Types.ObjectId },
    operationId: { type: String, required: true },
    entryType: { type: String, enum: Object.values(LedgerEntryType), required: true },
    instalmentId: { type: Schema.Types.ObjectId, ref: "Instalment" },
    adjustsEntryId: { type: Schema.Types.ObjectId, ref: "LedgerEntry" },
    amountMinor: { type: Number, required: true, min: 1, validate: moneyUtil.minorValidator },
    currency: { type: String, required: true, match: /^[A-Z]{3}$/ },
    effectiveAt: { type: Date, required: true },
    reason: { type: String, trim: true, maxlength: LEDGER_LIMITS.reason },
    createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

ledgerEntrySchema.plugin(tenantPlugin);
ledgerEntrySchema.plugin(appendOnlyPlugin);

ledgerEntrySchema.pre("validate", function (this: ILedgerEntry) {
  const unapplied = UNAPPLIED_TYPES.includes(this.entryType);
  if (unapplied === Boolean(this.saleId)) this.invalidate("saleId", "Sale entries name the sale; unapplied money has none.");
  if (LOT_ADJUSTMENTS.includes(this.entryType) !== Boolean(this.adjustsEntryId)) this.invalidate("adjustsEntryId", "Every lot adjustment names its lot.");
  if (ON_INSTALMENT.includes(this.entryType) !== Boolean(this.instalmentId)) this.invalidate("instalmentId", "Instalment entries name the instalment.");
  if (!this.paymentEventId && !this.scheduleVersionId && !this.adminReallocationId) this.invalidate("paymentEventId", "Every entry names what caused it.");
});

ledgerEntrySchema.index({ organizationId: 1, saleId: 1, effectiveAt: 1 });
ledgerEntrySchema.index({ organizationId: 1, saleId: 1, createdAt: 1 });
ledgerEntrySchema.index({ organizationId: 1, buyerId: 1, effectiveAt: 1 });
// Refunds in a period, whoever's they are (16 §12.2).
ledgerEntrySchema.index({ organizationId: 1, effectiveAt: 1 });
ledgerEntrySchema.index({ organizationId: 1, paymentId: 1 });
ledgerEntrySchema.index({ organizationId: 1, adjustsEntryId: 1 });
ledgerEntrySchema.index({ organizationId: 1, instalmentId: 1 });
ledgerEntrySchema.index({ operationId: 1 });

export const LedgerEntry = mongoose.model<ILedgerEntry>("LedgerEntry", ledgerEntrySchema);
