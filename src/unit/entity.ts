import mongoose, { Schema } from "mongoose";
import { IUnit } from "./interface";
import { UnitStatus, UnitType } from "./enum";
import { tenantPlugin } from "../plugins/tenant";
import { softDeletePlugin } from "../plugins/softDelete";
import { CASE_INSENSITIVE } from "../utils/collation";
import { moneyUtil } from "../utils/money";
import { houseSchema } from "./house";

// A plot, house or apartment in an estate (07 §3).
const unitSchema = new Schema<IUnit>(
  {
    estateId: { type: Schema.Types.ObjectId, ref: "Estate", required: true, immutable: true },
    label: { type: String, required: true, trim: true, minlength: 1, maxlength: 40 },
    type: { type: String, enum: Object.values(UnitType), required: true },
    size: {
      value: { type: Number, required: true, min: 0.01, max: 1_000_000_000 },
      unit: { type: String, required: true, trim: true, maxlength: 20 },
    },
    priceMinor: { type: Number, required: true, validate: moneyUtil.minorValidator },
    // Bedrooms, bathrooms, house type … for houses and apartments (11 December).
    house: { type: houseSchema },
    currency: { type: String, required: true, match: /^[A-Z]{3}$/ },
    status: { type: String, enum: Object.values(UnitStatus), default: UnitStatus.Available, required: true },
    statusChangedAt: { type: Date },
    // The active sale of a sold unit (Phase 4); cleared when it is cancelled.
    currentSaleId: { type: Schema.Types.ObjectId, ref: "Sale" },
    createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
    // 5b: the import it came from and the original reference (sheet row or
    // photo line), so an imported record can be traced to its source.
    importBatchId: { type: Schema.Types.ObjectId, ref: "ImportBatch" },
    importRef: { type: String, maxlength: 200 },
  },
  { timestamps: true }
);

unitSchema.plugin(tenantPlugin);
unitSchema.plugin(softDeletePlugin);

unitSchema.index({ organizationId: 1, importBatchId: 1 }, { partialFilterExpression: { importBatchId: { $exists: true } } });

// One label per estate among units that are not deleted, ignoring letter
// case ("A-12" and "a-12" are the same plot).
unitSchema.index(
  { organizationId: 1, estateId: 1, label: 1 },
  { name: "unit_label_unique_ci", unique: true, partialFilterExpression: { isDeleted: false }, collation: CASE_INSENSITIVE }
);
unitSchema.index({ organizationId: 1, estateId: 1, status: 1 });

export const Unit = mongoose.model<IUnit>("Unit", unitSchema);
