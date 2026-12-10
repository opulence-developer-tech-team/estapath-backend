import mongoose, { Schema } from "mongoose";
import { ICampaign } from "./interface";
import { CampaignPlatform, CampaignStatus, DestinationChannel, LeadCaptureMethod } from "./enum";
import { CAMPAIGN_LIMITS, DEFAULT_PREFILL, REF_CODE_REGEX, prefillWithRef } from "./constants";
import { tenantPlugin } from "../plugins/tenant";
import { softDeletePlugin } from "../plugins/softDelete";
import { CASE_INSENSITIVE } from "../utils/collation";
import { E164_REGEX } from "../utils/phone";

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

// A marketing campaign with its reference code (07 §4). Its tracked links
// and QR codes send buyers to the destination with the code attached.
const campaignSchema = new Schema<ICampaign>(
  {
    name: { type: String, required: true, trim: true, minlength: 2, maxlength: CAMPAIGN_LIMITS.name },
    platform: { type: String, enum: Object.values(CampaignPlatform), required: true },
    refCode: { type: String, required: true, uppercase: true, trim: true, match: REF_CODE_REGEX, immutable: true },
    destinationChannel: { type: String, enum: Object.values(DestinationChannel), required: true },
    destinationPhoneE164: { type: String, match: E164_REGEX },
    destinationPageId: { type: String, trim: true, maxlength: CAMPAIGN_LIMITS.pageId },
    destinationUrl: { type: String, trim: true, maxlength: CAMPAIGN_LIMITS.url, match: /^https:\/\/[^\s]+$/ },
    prefilledMessage: { type: String, trim: true, maxlength: CAMPAIGN_LIMITS.prefilledMessage },
    leadCaptureMethod: { type: String, enum: Object.values(LeadCaptureMethod), required: true },
    estateId: { type: Schema.Types.ObjectId, ref: "Estate" },
    assignedUserId: { type: Schema.Types.ObjectId, ref: "User" },
    adSpendMinor: { type: Number, min: 0, max: CAMPAIGN_LIMITS.maxAdSpendMinor, validate: Number.isInteger },
    currency: { type: String, required: true, match: /^[A-Z]{3}$/ },
    startDate: { type: String, match: DATE_ONLY },
    endDate: { type: String, match: DATE_ONLY },
    status: { type: String, enum: Object.values(CampaignStatus), default: CampaignStatus.Active, required: true },
    createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
  },
  { timestamps: true }
);

campaignSchema.plugin(tenantPlugin);
campaignSchema.plugin(softDeletePlugin);

// The destination each channel needs, and the WhatsApp prefill limit.
campaignSchema.pre("validate", function (this: ICampaign) {
  const need: Record<DestinationChannel, [keyof ICampaign, string]> = {
    [DestinationChannel.WhatsApp]: ["destinationPhoneE164", "A WhatsApp campaign needs a phone number."],
    [DestinationChannel.Messenger]: ["destinationPageId", "A Messenger campaign needs the Facebook page."],
    [DestinationChannel.Instagram]: ["destinationPageId", "An Instagram campaign needs the Instagram account."],
    [DestinationChannel.ExternalLink]: ["destinationUrl", "A link campaign needs the web address."],
    [DestinationChannel.EstatePage]: ["estateId", "An estate page campaign needs the estate."],
  };
  const [field, message] = need[this.destinationChannel] ?? [];
  if (field && !this[field]) this.invalidate(field, message);
  if (prefillWithRef(this.prefilledMessage ?? DEFAULT_PREFILL, this.refCode ?? "").length > CAMPAIGN_LIMITS.whatsappPrefill) {
    this.invalidate("prefilledMessage", "The WhatsApp message is too long once the reference code is added.");
  }
  if (this.startDate && this.endDate && this.endDate < this.startDate) this.invalidate("endDate", "The end date is before the start date.");
});

// One reference code per organisation, ignoring letter case, enforced by
// the database. Removed campaigns keep theirs: a flyer already printed with
// a code must never lead to a different campaign.
campaignSchema.index({ organizationId: 1, refCode: 1 }, { name: "campaign_ref_code_unique_ci", unique: true, collation: CASE_INSENSITIVE });
campaignSchema.index({ organizationId: 1, platform: 1, status: 1 });

export const Campaign = mongoose.model<ICampaign>("Campaign", campaignSchema);
