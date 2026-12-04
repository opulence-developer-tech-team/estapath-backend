import mongoose, { Schema } from "mongoose";
import { IAuthThrottle } from "./interface";
import { AuthThrottleAction } from "./enum";

// Platform-level (keyed by email, before anyone is signed in), so no tenant
// plugin. One document per email and action; MongoDB removes it once both
// the window and any lockout are over (TTL).
const authThrottleSchema = new Schema<IAuthThrottle>(
  {
    action: {
      type: String,
      enum: Object.values(AuthThrottleAction),
      required: true,
    },
    emailHash: {
      type: String,
      required: true,
    },
    count: {
      type: Number,
      required: true,
    },
    windowEndsAt: {
      type: Date,
      required: true,
    },
    lockedUntil: {
      type: Date,
    },
    expiresAt: {
      type: Date,
      required: true,
      expires: 0,
    },
  },
  { timestamps: true }
);

authThrottleSchema.index({ action: 1, emailHash: 1 }, { unique: true });

export const AuthThrottle = mongoose.model<IAuthThrottle>("AuthThrottle", authThrottleSchema);
