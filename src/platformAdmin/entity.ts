import mongoose, { Schema } from "mongoose";
import { IPlatformAdmin } from "./interface";
import { PlatformAdminRole, PlatformAdminStatus } from "./enum";

// Platform staff, kept apart from organisation users (as onaaga's Admin).
const platformAdminSchema = new Schema<IPlatformAdmin>(
  {
    email: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
    },
    firstName: {
      type: String,
      required: true,
      trim: true,
      maxlength: 60,
    },
    lastName: {
      type: String,
      required: true,
      trim: true,
      maxlength: 60,
    },
    passwordHash: {
      type: String,
      required: true,
      select: false,
    },
    role: {
      type: String,
      enum: Object.values(PlatformAdminRole),
      required: true,
    },
    status: {
      type: String,
      enum: Object.values(PlatformAdminStatus),
      default: PlatformAdminStatus.Active,
    },
    lastLoginAt: {
      type: Date,
    },
  },
  { timestamps: true }
);

// Platform admin login.
platformAdminSchema.index({ email: 1 }, { unique: true });

export const PlatformAdmin = mongoose.model<IPlatformAdmin>("PlatformAdmin", platformAdminSchema);
