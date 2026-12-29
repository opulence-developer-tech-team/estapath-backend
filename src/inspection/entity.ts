import mongoose, { Schema } from "mongoose";
import { BuyerStage, LostReason } from "../buyer/enum";
import { IInspection, IMark } from "./interface";
import { InspectionStatus, InspectionType, InterestLevel } from "./enum";
import { INSPECTION_LIMITS, MASKED_GROWTH } from "./constants";
import { tenantPlugin } from "../plugins/tenant";
import { softDeletePlugin } from "../plugins/softDelete";

const outcomeSchema = new Schema(
  {
    interestLevel: { type: String, enum: Object.values(InterestLevel) },
    objections: {
      type: [{ type: String, trim: true, maxlength: INSPECTION_LIMITS.objection * MASKED_GROWTH }],
      default: [],
      validate: { validator: (value: string[]) => value.length <= INSPECTION_LIMITS.objections, message: "At most 10 objections." },
    },
    notes: { type: String, trim: true, maxlength: INSPECTION_LIMITS.notes * MASKED_GROWTH },
    unitIdsOfInterest: {
      type: [{ type: Schema.Types.ObjectId, ref: "Unit" }],
      default: [],
      validate: { validator: (value: unknown[]) => value.length <= INSPECTION_LIMITS.unitsOfInterest, message: "At most 5 units." },
    },
    nextAction: { type: String, trim: true, maxlength: INSPECTION_LIMITS.nextAction * MASKED_GROWTH },
    nextActionAt: { type: Date },
    // As typed: no trim, never cut (correction 2.7), but saved without
    // account, card, BVN and NIN numbers (decision 2.1, final fixes).
    repNote: { type: String, maxlength: INSPECTION_LIMITS.repNote * MASKED_GROWTH },
    aiSuggestionId: { type: Schema.Types.ObjectId },
  },
  { _id: false }
);

const markSchema = new Schema<IMark>(
  {
    at: { type: Date, required: true },
    byUserId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    lateAt: { type: Date },
    stageBefore: {
      type: new Schema(
        { stage: { type: String, enum: Object.values(BuyerStage), required: true }, changedAt: { type: Date, required: true }, lostReason: { type: String, enum: Object.values(LostReason) }, lostNote: { type: String } },
        { _id: false }
      ),
    },
    stageMovedAt: { type: Date },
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
    inspectionDayId: { type: Schema.Types.ObjectId, ref: "InspectionDay" },
    isOnDay: { type: Boolean },
    onDaySince: { type: Date },
    guests: { type: Number, min: 0, max: INSPECTION_LIMITS.guests, validate: Number.isInteger },
    arrivedUnbooked: { type: Boolean },
    mark: { type: markSchema },
    buyerRemovedAt: { type: Date },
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
// Phase 7 (16 §12.2): visits booked in a period.
inspectionSchema.index({ organizationId: 1, createdAt: 1 });
// Phase 7b (17 §C2): a group day's buyers, and each buyer once on a day.
inspectionSchema.index({ organizationId: 1, inspectionDayId: 1, status: 1 }, { partialFilterExpression: { inspectionDayId: { $exists: true } }, name: "group_day" });
inspectionSchema.index({ organizationId: 1, inspectionDayId: 1, buyerId: 1 }, { unique: true, partialFilterExpression: { isOnDay: true }, name: "group_day_buyer_once" });

export const Inspection = mongoose.model<IInspection>("Inspection", inspectionSchema);
