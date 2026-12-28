import mongoose, { Schema } from "mongoose";
import { neverDeletedPlugin } from "../plugins/neverDeleted";
import { tenantPlugin } from "../plugins/tenant";
import { INSPECTION_DAY } from "./constants";
import { InspectionDayStatus } from "./enum";
import { IGate, IInspectionDay } from "./interface";

const gateSchema = new Schema<IGate>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    from: { type: Date, required: true },
    endsAt: { type: Date, required: true },
  },
  { _id: false }
);

// A day when many buyers visit one estate together (17 §B1). Each buyer on it
// is an ordinary inspection that points here.
const inspectionDaySchema = new Schema<IInspectionDay>(
  {
    // Another estate is another day.
    estateId: { type: Schema.Types.ObjectId, ref: "Estate", required: true, immutable: true },
    startsAt: { type: Date, required: true },
    timezone: { type: String, required: true, maxlength: 64 },
    meetingPoint: { type: String, required: true, trim: true, minlength: 1, maxlength: INSPECTION_DAY.meetingPoint },
    inChargeUserId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    seats: { type: Number, min: 1, max: INSPECTION_DAY.maxSeats, validate: Number.isInteger },
    seatsTaken: { type: Number, required: true, default: 0, min: 0, validate: Number.isInteger },
    note: { type: String, trim: true, maxlength: INSPECTION_DAY.note },
    status: { type: String, enum: Object.values(InspectionDayStatus), default: InspectionDayStatus.Open, required: true },
    cancelReason: { type: String, trim: true, maxlength: INSPECTION_DAY.reason },
    gates: { type: [gateSchema], default: [], validate: { validator: (gates: unknown[]) => gates.length <= INSPECTION_DAY.gates, message: "The gate list was given too many times on this day." } },
    closedAt: { type: Date },
    changedAt: { type: Date },
    detailsVersion: { type: Number, required: true, default: 1 },
    version: { type: Number, required: true, default: 1 },
    createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true, immutable: true },
  },
  { timestamps: true }
);

inspectionDaySchema.plugin(tenantPlugin);
inspectionDaySchema.plugin(neverDeletedPlugin, { message: "A group day is cancelled, never deleted." });

inspectionDaySchema.index({ organizationId: 1, status: 1, startsAt: 1 });
inspectionDaySchema.index({ organizationId: 1, estateId: 1, startsAt: 1 });

export const InspectionDay = mongoose.model<IInspectionDay>("InspectionDay", inspectionDaySchema);
