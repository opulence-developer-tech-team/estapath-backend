import mongoose, { Schema } from "mongoose";
import { ISupportAccessGrant } from "./interface";
import { SupportAccessScope } from "./enum";
import { tenantPlugin } from "../plugins/tenant";

// An Owner/Admin lets one named platform admin read their organisation's
// data for a limited time (Q17, decided: never "any support staff").
const supportAccessGrantSchema = new Schema<ISupportAccessGrant>(
  {
    platformAdminId: {
      type: Schema.Types.ObjectId,
      ref: "PlatformAdmin",
      required: true,
    },
    scope: {
      type: String,
      enum: Object.values(SupportAccessScope),
      default: SupportAccessScope.ReadOnly,
      required: true,
    },
    reason: {
      type: String,
      required: true,
      trim: true,
      maxlength: 500,
    },
    grantedBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    expiresAt: {
      type: Date,
      required: true,
    },
    revokedAt: { type: Date },
    revokedBy: { type: Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true }
);

supportAccessGrantSchema.plugin(tenantPlugin);

// The organisation's grants, newest first.
supportAccessGrantSchema.index({ organizationId: 1, expiresAt: -1 });
// A platform admin's grants across organisations.
supportAccessGrantSchema.index({ platformAdminId: 1, expiresAt: -1 });

export const SupportAccessGrant = mongoose.model<ISupportAccessGrant>("SupportAccessGrant", supportAccessGrantSchema);
