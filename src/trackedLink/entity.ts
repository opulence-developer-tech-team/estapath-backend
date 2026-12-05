import mongoose, { Schema } from "mongoose";
import { ILinkClick, ITrackedLink } from "./interface";
import { TrackedLinkStatus } from "./enum";
import { CLICK_TTL_SECONDS, LINK_LIMITS, SLUG_REGEX } from "./constants";
import { tenantPlugin } from "../plugins/tenant";
import { appendOnlyPlugin } from "../plugins/appendOnly";

const utmSchema = new Schema(
  {
    source: { type: String, trim: true, maxlength: LINK_LIMITS.utmValue },
    medium: { type: String, trim: true, maxlength: LINK_LIMITS.utmValue },
    campaign: { type: String, trim: true, maxlength: LINK_LIMITS.utmValue },
    content: { type: String, trim: true, maxlength: LINK_LIMITS.utmValue },
    term: { type: String, trim: true, maxlength: LINK_LIMITS.utmValue },
  },
  { _id: false }
);

// A short link of a campaign ("Lekki billboard"), also printed as a QR code
// (07 §4). Disabled rather than deleted: printed codes keep their record.
const trackedLinkSchema = new Schema<ITrackedLink>(
  {
    campaignId: { type: Schema.Types.ObjectId, ref: "Campaign", required: true, immutable: true },
    slug: { type: String, required: true, match: SLUG_REGEX, immutable: true },
    label: { type: String, required: true, trim: true, minlength: 1, maxlength: LINK_LIMITS.label },
    adId: { type: String, trim: true, maxlength: LINK_LIMITS.adId },
    utmDefaults: { type: utmSchema },
    status: { type: String, enum: Object.values(TrackedLinkStatus), default: TrackedLinkStatus.Active, required: true },
    createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
  },
  { timestamps: true }
);

trackedLinkSchema.plugin(tenantPlugin);

// The slug is unique across every organisation: the redirect finds the link
// by slug alone.
trackedLinkSchema.index({ slug: 1 }, { name: "tracked_link_slug_unique", unique: true });
trackedLinkSchema.index({ organizationId: 1, campaignId: 1 });

export const TrackedLink = mongoose.model<ITrackedLink>("TrackedLink", trackedLinkSchema);

const linkClickSchema = new Schema<ILinkClick>({
  trackedLinkId: { type: Schema.Types.ObjectId, ref: "TrackedLink", required: true },
  campaignId: { type: Schema.Types.ObjectId, ref: "Campaign", required: true },
  clickedAt: { type: Date, required: true },
  utm: { type: utmSchema },
  userAgentHash: { type: String, match: /^[a-f0-9]{64}$/ },
  ipHash: { type: String, match: /^[a-f0-9]{64}$/ },
  countryCode: { type: String, match: /^[A-Z]{2}$/ },
});

linkClickSchema.plugin(tenantPlugin);
linkClickSchema.plugin(appendOnlyPlugin);

linkClickSchema.index({ organizationId: 1, campaignId: 1, clickedAt: -1 });
linkClickSchema.index({ organizationId: 1, trackedLinkId: 1 });
linkClickSchema.index({ clickedAt: 1 }, { name: "link_click_ttl", expireAfterSeconds: CLICK_TTL_SECONDS });

export const LinkClick = mongoose.model<ILinkClick>("LinkClick", linkClickSchema);
