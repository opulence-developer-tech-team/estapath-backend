import mongoose, { Schema } from "mongoose";
import { IPaymentPlan } from "./interface";
import { DepositType, InstalmentAmountRule, PlanFrequency } from "./enum";
import { tenantPlugin } from "../plugins/tenant";
import { softDeletePlugin } from "../plugins/softDelete";
import { CASE_INSENSITIVE } from "../utils/collation";
import { moneyUtil } from "../utils/money";

// How a buyer may pay for a unit in an estate (07 §3). A sale keeps a
// snapshot, so changing a plan never changes existing sales.
const paymentPlanSchema = new Schema<IPaymentPlan>(
  {
    estateId: { type: Schema.Types.ObjectId, ref: "Estate", required: true, immutable: true },
    name: { type: String, required: true, trim: true, minlength: 2, maxlength: 80 },
    depositType: { type: String, enum: Object.values(DepositType), required: true },
    depositMinor: { type: Number, validate: moneyUtil.minorValidator },
    depositBasisPoints: { type: Number, min: 0, max: 10_000, validate: { validator: Number.isInteger, message: "Basis points are whole numbers." } },
    instalmentCount: { type: Number, required: true, min: 0, max: 240, validate: { validator: Number.isInteger, message: "A whole number of instalments." } },
    instalmentAmountRule: { type: String, enum: Object.values(InstalmentAmountRule), required: true },
    instalmentAmountMinor: { type: Number, validate: moneyUtil.minorValidator },
    frequency: { type: String, enum: Object.values(PlanFrequency), default: PlanFrequency.Monthly, required: true },
    currency: { type: String, required: true, match: /^[A-Z]{3}$/ },
    isActive: { type: Boolean, default: true, required: true },
    createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
  },
  { timestamps: true }
);

// The amount that goes with each choice is present, the other one absent.
paymentPlanSchema.pre("validate", function () {
  const fixedDeposit = this.depositType === DepositType.Fixed;
  if (fixedDeposit ? this.depositMinor == null || this.depositBasisPoints != null : this.depositBasisPoints == null || this.depositMinor != null) {
    this.invalidate("depositType", "The deposit amount doesn't match the deposit type.");
  }
  const fixedInstalment = this.instalmentAmountRule === InstalmentAmountRule.FixedAmount;
  if (fixedInstalment !== (this.instalmentAmountMinor != null)) {
    this.invalidate("instalmentAmountRule", "The instalment amount doesn't match the instalment rule.");
  }
});

paymentPlanSchema.plugin(tenantPlugin);
paymentPlanSchema.plugin(softDeletePlugin);

// One name per estate among plans that are not deleted, ignoring letter case.
paymentPlanSchema.index(
  { organizationId: 1, estateId: 1, name: 1 },
  { name: "payment_plan_name_unique_ci", unique: true, partialFilterExpression: { isDeleted: false }, collation: CASE_INSENSITIVE }
);
paymentPlanSchema.index({ organizationId: 1, estateId: 1, isActive: 1 });

export const PaymentPlan = mongoose.model<IPaymentPlan>("PaymentPlan", paymentPlanSchema);
