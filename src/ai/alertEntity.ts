import mongoose, { Schema, Types } from "mongoose";
import { AiAlertScope, AiLimitLevel } from "./enum";

export interface IAiSpendAlert {
  _id: Types.ObjectId;
  scope: AiAlertScope;
  organizationId?: Types.ObjectId;
  // YYYY-MM (UTC)
  month: string;
  level: AiLimitLevel;
  spentMicroUsd: number;
  limitMicroUsd: number;
  createdAt: Date;
}

// One alert per scope, month and level: the unique index makes sending it
// happen once even when two runs cross the line together. Platform-level
// (an organisation's alert names it; the platform's has none).
const aiSpendAlertSchema = new Schema<IAiSpendAlert>(
  {
    scope: { type: String, enum: Object.values(AiAlertScope), required: true },
    organizationId: { type: Schema.Types.ObjectId, ref: "Organization" },
    month: { type: String, required: true, match: /^\d{4}-\d{2}$/ },
    level: { type: String, enum: [AiLimitLevel.Warning, AiLimitLevel.Reached], required: true },
    spentMicroUsd: { type: Number, required: true, min: 0 },
    limitMicroUsd: { type: Number, required: true, min: 0 },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

aiSpendAlertSchema.index({ scope: 1, organizationId: 1, month: 1, level: 1 }, { name: "ai_spend_alert_once", unique: true });

export const AiSpendAlert = mongoose.model<IAiSpendAlert>("AiSpendAlert", aiSpendAlertSchema);
