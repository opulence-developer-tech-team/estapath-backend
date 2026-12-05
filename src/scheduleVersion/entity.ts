import mongoose, { Schema } from "mongoose";
import { IScheduleVersion } from "./interface";
import { ScheduleVersionReason } from "./enum";
import { tenantPlugin } from "../plugins/tenant";
import { appendOnlyPlugin } from "../plugins/appendOnly";
import { planSnapshotSchema } from "../sale/entity";
import { LEDGER_LIMITS } from "../ledger/constants";
import { moneyUtil } from "../utils/money";

// What the buyer owes and when (07 §5). Never edited: a plan change adds a
// version, and the old ones stay for history.
const scheduleVersionSchema = new Schema<IScheduleVersion>(
  {
    saleId: { type: Schema.Types.ObjectId, ref: "Sale", required: true },
    version: { type: Number, required: true, min: 1 },
    reason: { type: String, enum: Object.values(ScheduleVersionReason), required: true },
    effectiveAt: { type: Date, required: true },
    instalmentIds: {
      type: [{ type: Schema.Types.ObjectId, ref: "Instalment" }],
      validate: { validator: (ids: unknown[]) => ids.length <= LEDGER_LIMITS.instalmentsPerSchedule, message: "At most 241 instalments." },
    },
    planSnapshot: { type: planSnapshotSchema, required: true },
    priceMinor: { type: Number, required: true, min: 1, validate: moneyUtil.minorValidator },
    depositMinor: { type: Number, required: true, validate: moneyUtil.minorValidator },
    changeReason: { type: String, trim: true, maxlength: LEDGER_LIMITS.reason },
    createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

scheduleVersionSchema.plugin(tenantPlugin);
scheduleVersionSchema.plugin(appendOnlyPlugin);

scheduleVersionSchema.index({ saleId: 1, version: 1 }, { unique: true });

export const ScheduleVersion = mongoose.model<IScheduleVersion>("ScheduleVersion", scheduleVersionSchema);
