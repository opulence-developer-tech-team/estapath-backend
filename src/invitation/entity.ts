import mongoose, { Schema } from "mongoose";
import { IInvitation } from "./interface";
import { InvitationStatus } from "./enum";
import { Permission, Role } from "../user/enum";
import { tenantPlugin } from "../plugins/tenant";

const invitationSchema = new Schema<IInvitation>(
  {
    email: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
    },
    firstName: {
      type: String,
      trim: true,
      maxlength: 60,
    },
    role: {
      type: String,
      enum: Object.values(Role),
      required: true,
    },
    permissions: {
      type: [{ type: String, enum: Object.values(Permission) }],
      default: [],
    },
    tokenHash: {
      type: String,
      required: true,
    },
    status: {
      type: String,
      enum: Object.values(InvitationStatus),
      default: InvitationStatus.Pending,
    },
    expiresAt: {
      type: Date,
      required: true,
    },
    // An Owner/Admin, or a platform admin creating an organisation's owner.
    invitedBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
    },
    invitedByPlatformAdminId: {
      type: Schema.Types.ObjectId,
      ref: "PlatformAdmin",
    },
    acceptedAt: { type: Date },
    acceptedUserId: { type: Schema.Types.ObjectId, ref: "User" },
    revokedAt: { type: Date },
    revokedBy: { type: Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true }
);

invitationSchema.plugin(tenantPlugin);

// Accept link lookup.
invitationSchema.index({ tokenHash: 1 }, { unique: true });
// One pending invitation per email per organisation.
invitationSchema.index(
  { organizationId: 1, email: 1 },
  { unique: true, partialFilterExpression: { status: InvitationStatus.Pending } }
);
// Somebody who came by Google may be expected somewhere (19 §D4, row 8).
invitationSchema.index({ email: 1 }, { partialFilterExpression: { status: InvitationStatus.Pending } });
// Pending invitations list.
invitationSchema.index({ organizationId: 1, status: 1, createdAt: -1 });

export const Invitation = mongoose.model<IInvitation>("Invitation", invitationSchema);
