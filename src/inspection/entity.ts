import mongoose, { Schema } from "mongoose";
import { IInspection } from "./interface";
import { InspectionStatus, InspectionType, InterestLevel } from "./enum";
import { INSPECTION_LIMITS } from "./constants";
import { tenantPlugin } from "../plugins/tenant";
import { softDeletePlugin } from "../plugins/softDelete";

const outcomeSchema = new Schema(
  {
    interestLevel: { type: String, enum: Object.values(InterestLevel) },
    objections: {
      type: [{ type: String, trim: true, maxlength: INSPECTION_LIMITS.objection }],
      default: [],
      validate: { validator: (value: string[]) => value.length <= INSPECTION_LIMITS.objections, message: "At most 10 objections." },
    },
    notes: { type: String, trim: true, maxlength: INSPECTION_LIMITS.notes },
    unitIdsOfInterest: {
      type: [{ type: Schema.Types.ObjectId, ref: "Unit" }],
      default: [],
      validate: { validator: (value: unknown[]) => value.length <= INSPECTION_LIMITS.unitsOfInterest, message: "At most 5 units." },
    },
    nextAction: { type: String, trim: true, maxlength: INSPECTION_LIMITS.nextAction },
    nextActionAt: { type: Date },
    // Exactly as typed: no trim, never cut (correction 2.7).
    repNote: { type: String, maxlength: INSPECTION_LIMITS.repNote },
    aiSuggestionId: { type: Schema.Types.ObjectId },
  },
  { _id: false }
);

// A site visit or video tour with a buyer (07 §4, Q37: Phase 3).
const inspectionSchema = new Schema<IInspection>(
  {
    buyerId: { type: Schema.Types.ObjectId, ref: "Buyer", required: true, immutable: true },
    estateId: { type: Schema.Types.ObjectId, ref: "Estate", required: true },
    unitId: { type: Schema.Types.ObjectId, ref: "Unit" },
    type: { type: String, enum: Object.values(InspectionType), required: true },
    scheduledAt: { type: Date, required: true },
    timezone: { type: String, required: true, maxlength: 64 },
    status: { type: String, enum: Object.values(InspectionStatus), default: InspectionStatus.Scheduled, required: true },
    statusChangedAt: { type: Date, required: true },
    cancelReason: { type: String, trim: true, maxlength: INSPECTION_LIMITS.cancelReason },
    outcome: { type: outcomeSchema },
    handledByUserId: { type: Schema.Types.ObjectId, ref: "User" },
    createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
  },
  { timestamps: true }
);

inspectionSchema.plugin(tenantPlugin);
inspectionSchema.plugin(softDeletePlugin);

// A cancellation says why; only a completed inspection has an outcome.
inspectionSchema.pre("validate", function (this: IInspection) {
  if (this.status === InspectionStatus.Cancelled && !this.cancelReason) this.invalidate("cancelReason", "Please say why the inspection was cancelled.");
  if (this.status !== InspectionStatus.Cancelled && this.cancelReason) this.invalidate("cancelReason", "Only a cancelled inspection has a reason.");
  if (this.status !== InspectionStatus.Completed && this.outcome) this.invalidate("outcome", "Only a completed inspection has an outcome.");
});

inspectionSchema.index({ organizationId: 1, handledByUserId: 1, scheduledAt: 1 });
inspectionSchema.index({ organizationId: 1, buyerId: 1, scheduledAt: -1 });
inspectionSchema.index({ organizationId: 1, status: 1, scheduledAt: 1 });

export const Inspection = mongoose.model<IInspection>("Inspection", inspectionSchema);
