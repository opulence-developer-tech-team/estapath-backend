import mongoose, { Schema } from "mongoose";
import { IEstatePageVisit, IEstateShare } from "./interface";
import { PageVisitKind } from "./enum";
import { PAGE_LIMITS, SHARE_CODE_REGEX, VISIT_TTL_SECONDS } from "./constants";
import { tenantPlugin } from "../plugins/tenant";
import { appendOnlyPlugin } from "../plugins/appendOnly";

const estateShareSchema = new Schema<IEstateShare>(
  {
    code: { type: String, required: true, match: SHARE_CODE_REGEX },
    estateIds: {
      type: [{ type: Schema.Types.ObjectId, ref: "Estate" }],
      required: true,
      validate: { validator: (value: unknown[]) => value.length >= 1 && value.length <= PAGE_LIMITS.estatesPerShare, message: "1 to 10 estates." },
    },
    sharedBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

estateShareSchema.plugin(tenantPlugin);
estateShareSchema.plugin(appendOnlyPlugin);

// The code is unique across every organisation (the page reads it with the estate's organisation too).
estateShareSchema.index({ code: 1 }, { name: "estate_share_code_unique", unique: true });
estateShareSchema.index({ organizationId: 1, sharedBy: 1, createdAt: -1 });

export const EstateShare = mongoose.model<IEstateShare>("EstateShare", estateShareSchema);

const estatePageVisitSchema = new Schema<IEstatePageVisit>({
  estateId: { type: Schema.Types.ObjectId, ref: "Estate", required: true },
  kind: { type: String, enum: Object.values(PageVisitKind), required: true },
  campaignId: { type: Schema.Types.ObjectId, ref: "Campaign" },
  trackedLinkId: { type: Schema.Types.ObjectId, ref: "TrackedLink" },
  shareId: { type: Schema.Types.ObjectId, ref: "EstateShare" },
  sharedBy: { type: Schema.Types.ObjectId, ref: "User" },
  visitedAt: { type: Date, required: true },
  ipHash: { type: String, match: /^[a-f0-9]{64}$/ },
  userAgentHash: { type: String, match: /^[a-f0-9]{64}$/ },
});

estatePageVisitSchema.plugin(tenantPlugin);
estatePageVisitSchema.plugin(appendOnlyPlugin);

estatePageVisitSchema.index({ organizationId: 1, estateId: 1, visitedAt: -1 });
estatePageVisitSchema.index({ organizationId: 1, campaignId: 1, visitedAt: -1 });
estatePageVisitSchema.index({ visitedAt: 1 }, { name: "estate_page_visit_ttl", expireAfterSeconds: VISIT_TTL_SECONDS });

export const EstatePageVisit = mongoose.model<IEstatePageVisit>("EstatePageVisit", estatePageVisitSchema);
