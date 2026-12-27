import mongoose, { Schema } from "mongoose";
import { IPlanSnapshot, ISale } from "./interface";
import { tenantPlugin } from "../plugins/tenant";
import { softDeletePlugin } from "../plugins/softDelete";
import { DepositType, InstalmentAmountRule, PlanFrequency } from "../paymentPlan/enum";
import { CALENDAR_DATE, LEDGER_LIMITS } from "../ledger/constants";
import { moneyUtil } from "../utils/money";

export const planSnapshotSchema = new Schema<IPlanSnapshot>(
  {
    paymentPlanId: { type: Schema.Types.ObjectId, ref: "PaymentPlan" },
    name: { type: String, required: true, trim: true, maxlength: 80 },
    depositType: { type: String, enum: Object.values(DepositType), required: true },
    depositMinor: { type: Number, validate: moneyUtil.minorValidator },
    depositBasisPoints: { type: Number, min: 0, max: 10_000 },
    instalmentCount: { type: Number, required: true, min: 0, max: LEDGER_LIMITS.instalmentCount },
    instalmentAmountRule: { type: String, enum: Object.values(InstalmentAmountRule), required: true },
    instalmentAmountMinor: { type: Number, validate: moneyUtil.minorValidator },
    frequency: { type: String, enum: Object.values(PlanFrequency), required: true },
    firstDueDate: { type: String, required: true, match: CALENDAR_DATE },
  },
  { _id: false }
);

// A unit sold to a buyer (07 §5). Price, deposit, terms and the current
// schedule change only together with a new schedule version, in the same
// transaction (plan change, Q26). Soft delete only without ledger entries.
const saleSchema = new Schema<ISale>(
  {
    buyerId: { type: Schema.Types.ObjectId, ref: "Buyer", required: true, immutable: true },
    unitId: { type: Schema.Types.ObjectId, ref: "Unit", required: true, immutable: true },
    estateId: { type: Schema.Types.ObjectId, ref: "Estate", required: true, immutable: true },
    assignedUserId: { type: Schema.Types.ObjectId, ref: "User" },
    priceMinor: { type: Number, required: true, min: 1, validate: moneyUtil.minorValidator },
    depositMinor: { type: Number, required: true, validate: moneyUtil.minorValidator },
    currency: { type: String, required: true, match: /^[A-Z]{3}$/, immutable: true },
    planSnapshot: { type: planSnapshotSchema, required: true },
    saleDate: { type: String, required: true, match: CALENDAR_DATE, immutable: true },
    currentScheduleVersionId: { type: Schema.Types.ObjectId, ref: "ScheduleVersion", required: true },
    isActive: { type: Boolean, default: true, required: true },
    cancelledAt: { type: Date },
    cancelledBy: { type: Schema.Types.ObjectId, ref: "User" },
    cancelReason: { type: String, trim: true, maxlength: LEDGER_LIMITS.reason },
    createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true, immutable: true },
    // 5b: the import it came from and the original reference (sheet row or
    // photo line), so an imported record can be traced to its source.
    importBatchId: { type: Schema.Types.ObjectId, ref: "ImportBatch" },
    importRef: { type: String, maxlength: 200 },
  },
  { timestamps: true }
);

saleSchema.plugin(tenantPlugin);
saleSchema.plugin(softDeletePlugin);

saleSchema.index({ organizationId: 1, importBatchId: 1 }, { partialFilterExpression: { importBatchId: { $exists: true } } });

saleSchema.pre("validate", function (this: ISale) {
  if (this.depositMinor > this.priceMinor) this.invalidate("depositMinor", "The deposit can't be more than the price.");
  if (!this.isActive && !(this.cancelledAt && this.cancelledBy && this.cancelReason)) {
    this.invalidate("cancelReason", "A cancelled sale records when, by whom and why.");
  }
});

// One live sale per unit.
saleSchema.index({ organizationId: 1, unitId: 1 }, { unique: true, partialFilterExpression: { isActive: true } });
saleSchema.index({ organizationId: 1, buyerId: 1 });
saleSchema.index({ organizationId: 1, assignedUserId: 1, isActive: 1 });
// Phase 7 (16 §12.2): sales made, and cancelled, in a period.
saleSchema.index({ organizationId: 1, saleDate: 1 });
saleSchema.index({ organizationId: 1, cancelledAt: 1 }, { partialFilterExpression: { cancelledAt: { $exists: true } } });

export const Sale = mongoose.model<ISale>("Sale", saleSchema);
