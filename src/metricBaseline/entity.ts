import mongoose, { Schema } from "mongoose";
import { neverDeletedPlugin } from "../plugins/neverDeleted";
import { tenantPlugin } from "../plugins/tenant";
import { MONTH } from "./constants";
import { BaselineField } from "./enum";
import { IMetricBaseline } from "./interface";

const typed = { type: Number, min: 0, validate: Number.isInteger };

const metricBaselineSchema = new Schema<IMetricBaseline>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", default: null, immutable: true },
    month: { type: String, required: true, match: MONTH, immutable: true },
    metrics: { type: new Schema(Object.fromEntries(Object.values(BaselineField).map((field) => [field, typed])), { _id: false }), required: true },
    currency: { type: String, required: true, match: /^[A-Z]{3}$/ },
    enteredBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
    version: { type: Number, required: true, min: 1 },
  },
  { timestamps: true, minimize: false }
);

metricBaselineSchema.plugin(tenantPlugin);
metricBaselineSchema.plugin(neverDeletedPlugin);

// One per person (or the whole company) and month.
metricBaselineSchema.index({ organizationId: 1, userId: 1, month: 1 }, { unique: true });

export const MetricBaseline = mongoose.model<IMetricBaseline>("MetricBaseline", metricBaselineSchema);
