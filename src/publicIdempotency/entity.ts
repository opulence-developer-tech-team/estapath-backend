import mongoose, { Schema } from "mongoose";
import { IPublicIdempotencyRecord } from "./interface";
import { PUBLIC_IDEMPOTENCY } from "./constants";
import { IDEMPOTENCY } from "../idempotency/constants";

// Platform-level (before anyone is signed in), so no tenant plugin. One per
// (scope, key): the same key for another email is a separate request.
const publicIdempotencyRecordSchema = new Schema<IPublicIdempotencyRecord>(
  {
    scopeHash: { type: String, required: true, match: /^[a-f0-9]{64}$/ },
    key: { type: String, required: true, match: IDEMPOTENCY.keyPattern },
    route: { type: String, required: true, maxlength: 200 },
    requestHash: { type: String, required: true, match: /^[a-f0-9]{64}$/ },
    responseStatus: { type: Number },
    responseBody: { type: String, maxlength: PUBLIC_IDEMPOTENCY.maxBodyBytes },
  },
  { timestamps: true }
);

publicIdempotencyRecordSchema.index({ scopeHash: 1, key: 1 }, { unique: true });
publicIdempotencyRecordSchema.index({ createdAt: 1 }, { name: "public_idempotency_ttl", expireAfterSeconds: PUBLIC_IDEMPOTENCY.ttlSeconds });

export const PublicIdempotencyRecord = mongoose.model<IPublicIdempotencyRecord>("PublicIdempotencyRecord", publicIdempotencyRecordSchema);
