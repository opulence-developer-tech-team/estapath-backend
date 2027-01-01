import mongoose, { Schema } from "mongoose";
import { IOrganization, IOrganizationSetup } from "./interface";
import { SKIPPABLE_STEPS } from "../setup/constants";
import { ORGANIZATION_LIMITS } from "./constants";
import { AiPlan, LeadAssignment, OrganizationCreatedVia, OrganizationStatus } from "./enum";

const HH_MM = /^([01]\d|2[0-3]):[0-5]\d$/;
const E164 = /^\+[1-9]\d{6,14}$/;

// A new company's first hour (19 §G1). Its own schema, so a company made
// before Part 8.2 has none at all, not an empty one.
const setupSchema = new Schema<IOrganizationSetup>(
  {
    startedAt: { type: Date, required: true },
    skipped: { type: [String], enum: SKIPPABLE_STEPS, default: [] },
    finishedAt: { type: Date },
  },
  { _id: false }
);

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
      // Phase 7b (17 §A4), all optional: printed on receipts and statements.
      address: { type: String, trim: true, maxlength: ORGANIZATION_LIMITS.address },
      registrationNumber: { type: String, trim: true, maxlength: ORGANIZATION_LIMITS.registrationNumber },
      logoFileId: { type: Schema.Types.ObjectId, ref: "StoredFile" },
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
    // Estapath AI's monthly allowance (spec §15 item 3). Absent on
    // organisations made before Phase 5a: they get the Pilot default.
    ai: {
      plan: { type: String, enum: Object.values(AiPlan), default: AiPlan.Pilot },
      // Millionths of a US dollar per calendar month; unset means the plan's default.
      monthlyAllowanceMicroUsd: { type: Number, min: 0, validate: { validator: Number.isInteger, message: "A whole number." } },
    },
    setup: { type: setupSchema },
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
