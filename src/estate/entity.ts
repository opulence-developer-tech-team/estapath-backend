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
    // Estapath AI for this estate (5a). On only while its approved property
    // information is complete (spec §15 item 13); checked again at every AI
    // action, so "on" alone never lets the AI run.
    ai: {
      enabled: { type: Boolean, default: false },
      changedBy: { type: Schema.Types.ObjectId, ref: "User" },
      changedAt: { type: Date },
    },
    // The public estate page (Part 1, 10 December): shown only while
    // published, active and with an approved version. The address is made
    // at the first publish and then kept, so shared links keep working.
    page: {
      published: { type: Boolean, default: false },
      slug: { type: String, match: /^[a-z0-9-]{3,60}$/ },
      searchEngines: { type: Boolean, default: false },
      changedBy: { type: Schema.Types.ObjectId, ref: "User" },
      changedAt: { type: Date },
    },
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
// A page address is unique across every organisation: the page is found by it alone.
estateSchema.index({ "page.slug": 1 }, { name: "estate_page_slug_unique", unique: true, partialFilterExpression: { "page.slug": { $type: "string" } } });

export const Estate = mongoose.model<IEstate>("Estate", estateSchema);
