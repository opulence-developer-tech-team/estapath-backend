import mongoose, { Schema } from "mongoose";
import { IEstate } from "./interface";
import { EstateStatus } from "./enum";
import { tenantPlugin } from "../plugins/tenant";
import { softDeletePlugin } from "../plugins/softDelete";
import { CASE_INSENSITIVE } from "../utils/collation";

// An estate the developer sells from (07 §3). Its units, payment plans and
// property information versions reference it.
const estateSchema = new Schema<IEstate>(
  {
    name: { type: String, required: true, trim: true, minlength: 2, maxlength: 120 },
    location: {
      region: { type: String, trim: true, maxlength: 80 },
      city: { type: String, trim: true, maxlength: 80 },
      area: { type: String, trim: true, maxlength: 120 },
      address: { type: String, trim: true, maxlength: 300 },
      mapUrl: { type: String, trim: true, maxlength: 500 },
    },
    description: { type: String, trim: true, maxlength: 4000 },
    status: { type: String, enum: Object.values(EstateStatus), default: EstateStatus.Active, required: true },
    createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
  },
  { timestamps: true }
);

estateSchema.plugin(tenantPlugin);
estateSchema.plugin(softDeletePlugin);

// One name per organisation among estates that are not deleted, ignoring
// letter case: enforced by the database, so two simultaneous requests can't
// both succeed.
estateSchema.index(
  { organizationId: 1, name: 1 },
  { name: "estate_name_unique_ci", unique: true, partialFilterExpression: { isDeleted: false }, collation: CASE_INSENSITIVE }
);
estateSchema.index({ organizationId: 1, status: 1 });

export const Estate = mongoose.model<IEstate>("Estate", estateSchema);
