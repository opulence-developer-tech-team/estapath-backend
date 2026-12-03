import mongoose, { Schema } from "mongoose";
import { ISession } from "./interface";
import { SessionPrincipalType, SessionRevokedReason } from "./enum";

// Platform-level (it also holds platform admin sessions), so no tenant plugin;
// organizationId is kept for "log out everywhere" and support views.
const sessionSchema = new Schema<ISession>(
  {
    principalType: {
      type: String,
      enum: Object.values(SessionPrincipalType),
      required: true,
    },
    principalId: {
      type: Schema.Types.ObjectId,
      required: true,
    },
    organizationId: {
      type: Schema.Types.ObjectId,
      ref: "Organization",
      required: function (this: ISession) {
        return this.principalType === SessionPrincipalType.User;
      },
    },
    refreshTokenHash: {
      type: String,
      required: true,
    },
    previousRefreshTokenHash: {
      type: String,
    },
    rotatedAt: {
      type: Date,
    },
    userAgent: {
      type: String,
      maxlength: 300,
    },
    ipHash: {
      type: String,
    },
    lastUsedAt: {
      type: Date,
      required: true,
    },
    // MongoDB removes the session once it expires (TTL).
    expiresAt: {
      type: Date,
      required: true,
      expires: 0,
    },
    revokedAt: {
      type: Date,
    },
    revokedReason: {
      type: String,
      enum: Object.values(SessionRevokedReason),
    },
  },
  { timestamps: true }
);

// Refresh: find the session by the presented token.
sessionSchema.index({ refreshTokenHash: 1 }, { unique: true });
// Reuse detection: the token that was just rotated away.
sessionSchema.index({ previousRefreshTokenHash: 1 }, { sparse: true });
// Log out everywhere, deactivation.
sessionSchema.index({ principalId: 1, revokedAt: 1 });

export const Session = mongoose.model<ISession>("Session", sessionSchema);
