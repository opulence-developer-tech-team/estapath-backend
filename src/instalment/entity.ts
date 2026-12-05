import mongoose, { Schema } from "mongoose";
import { IInstalment } from "./interface";
import { InstalmentKind } from "./enum";
import { tenantPlugin } from "../plugins/tenant";
import { appendOnlyPlugin } from "../plugins/appendOnly";
import { CALENDAR_DATE } from "../ledger/constants";
import { moneyUtil } from "../utils/money";

// One amount due on one calendar date (07 §5, Q29). Never edited; a plan
// change keeps the instalments with money on them and adds new ones.
const instalmentSchema = new Schema<IInstalment>(
  {
    saleId: { type: Schema.Types.ObjectId, ref: "Sale", required: true },
    scheduleVersionId: { type: Schema.Types.ObjectId, ref: "ScheduleVersion", required: true },
    sequence: { type: Number, required: true, min: 0 },
    kind: { type: String, enum: Object.values(InstalmentKind), required: true },
    dueDate: { type: String, required: true, match: CALENDAR_DATE },
    amountDueMinor: { type: Number, required: true, min: 1, validate: moneyUtil.minorValidator },
    currency: { type: String, required: true, match: /^[A-Z]{3}$/ },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

instalmentSchema.plugin(tenantPlugin);
instalmentSchema.plugin(appendOnlyPlugin);

instalmentSchema.index({ organizationId: 1, saleId: 1, sequence: 1, scheduleVersionId: 1 }, { unique: true });
instalmentSchema.index({ organizationId: 1, dueDate: 1 });

export const Instalment = mongoose.model<IInstalment>("Instalment", instalmentSchema);
