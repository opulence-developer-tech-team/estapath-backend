import mongoose, { Schema } from "mongoose";
import { IBuyerAttribution } from "./interface";
import { AttributionPlatform, CapturedVia } from "./enum";
import { tenantPlugin } from "../plugins/tenant";
import { appendOnlyPlugin } from "../plugins/appendOnly";

// Every touch that brought a buyer (07 §4), kept as written.
const buyerAttributionSchema = new Schema<IBuyerAttribution>(
  {
    buyerId: { type: Schema.Types.ObjectId, ref: "Buyer", required: true },
    platform: { type: String, enum: Object.values(AttributionPlatform), required: true },
    capturedVia: { type: String, enum: Object.values(CapturedVia), required: true },
    campaignId: { type: Schema.Types.ObjectId, ref: "Campaign" },
    trackedLinkId: { type: Schema.Types.ObjectId, ref: "TrackedLink" },
    linkClickId: { type: Schema.Types.ObjectId, ref: "LinkClick" },
    adId: { type: String, maxlength: 100 },
    adName: { type: String, maxlength: 200 },
    formId: { type: String, maxlength: 100 },
    refCode: { type: String, maxlength: 12 },
    utm: {
      source: { type: String, maxlength: 100 },
      medium: { type: String, maxlength: 100 },
      campaign: { type: String, maxlength: 100 },
      content: { type: String, maxlength: 100 },
      term: { type: String, maxlength: 100 },
    },
    landingUrl: { type: String, maxlength: 500 },
    touchedAt: { type: Date, required: true },
    isFirstTouch: { type: Boolean, required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

buyerAttributionSchema.plugin(tenantPlugin);
buyerAttributionSchema.plugin(appendOnlyPlugin);

buyerAttributionSchema.index({ organizationId: 1, buyerId: 1, touchedAt: 1 });
buyerAttributionSchema.index({ organizationId: 1, campaignId: 1, touchedAt: -1 });

export const BuyerAttribution = mongoose.model<IBuyerAttribution>("BuyerAttribution", buyerAttributionSchema);
