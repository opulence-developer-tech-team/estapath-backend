import mongoose, { Schema } from "mongoose";
import { IOrganization } from "./interface";
import { LeadAssignment, OrganizationCreatedVia, OrganizationStatus } from "./enum";

const HH_MM = /^([01]\d|2[0-3]):[0-5]\d$/;
const E164 = /^\+[1-9]\d{6,14}$/;

// Platform-level: the organisation is the tenant itself.
const organizationSchema = new Schema<IOrganization>(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 120,
    },
    country: {
      type: String,
      required: true,
      uppercase: true,
      match: /^[A-Z]{2}$/,
    },
    currency: {
      type: String,
      required: true,
      uppercase: true,
      match: /^[A-Z]{3}$/,
    },
    timezone: {
      type: String,
      required: true,
    },
    locale: {
      type: String,
      required: true,
    },
    status: {
      type: String,
      enum: Object.values(OrganizationStatus),
      default: OrganizationStatus.Active,
      required: true,
    },
    createdVia: {
      type: String,
      enum: Object.values(OrganizationCreatedVia),
      required: true,
    },
    createdByPlatformAdminId: {
      type: Schema.Types.ObjectId,
      ref: "PlatformAdmin",
    },
    settings: {
      salesPhoneE164: { type: String, match: E164 },
      quietHours: {
        start: { type: String, match: HH_MM },
        end: { type: String, match: HH_MM },
      },
      requireReminderApproval: { type: Boolean, default: false },
      requireDifferentVerifier: { type: Boolean, default: false },
      leadAssignment: {
        type: String,
        enum: Object.values(LeadAssignment),
        default: LeadAssignment.CampaignThenRoundRobin,
      },
      hiddenSources: {
        type: [String],
        default: [],
        validate: { validator: (value: string[]) => value.length <= 15, message: "At most 15 hidden sources." },
      },
    },
    // Set once, at the first sale (Phase 4); currency is read-only after.
    currencyLockedAt: {
      type: Date,
    },
    // Bumped inside every team change (role, deactivation, invitation
    // acceptance), so two Owner/Admins changing the team at the same moment
    // conflict and one retries; the last-owner rule cannot be raced.
    teamVersion: {
      type: Number,
      default: 0,
    },
    suspendedAt: {
      type: Date,
    },
    suspendedReason: {
      type: String,
      maxlength: 500,
    },
  },
  { timestamps: true }
);

// Platform admin organisation list.
organizationSchema.index({ status: 1, createdAt: -1 });

export const Organization = mongoose.model<IOrganization>("Organization", organizationSchema);
