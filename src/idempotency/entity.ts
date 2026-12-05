import mongoose, { Schema } from "mongoose";
import { IIdempotencyRecord } from "./interface";
import { tenantPlugin } from "../plugins/tenant";
import { IDEMPOTENCY } from "./constants";

// One per (organisation, user, key), kept 48 hours (07 §5).
const idempotencyRecordSchema = new Schema<IIdempotencyRecord>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    key: { type: String, required: true, match: IDEMPOTENCY.keyPattern },
    route: { type: String, required: true, maxlength: 200 },
    requestHash: { type: String, required: true, match: /^[a-f0-9]{64}$/ },
    responseStatus: { type: Number },
    // The JSON sent, at most 16 KB.
    responseBody: { type: String, maxlength: 16 * 1024 },
  },
  { timestamps: true }
);

idempotencyRecordSchema.plugin(tenantPlugin);

idempotencyRecordSchema.index({ organizationId: 1, userId: 1, key: 1 }, { unique: true });
idempotencyRecordSchema.index({ createdAt: 1 }, { name: "idempotency_ttl", expireAfterSeconds: IDEMPOTENCY.ttlSeconds });

export const IdempotencyRecord = mongoose.model<IIdempotencyRecord>("IdempotencyRecord", idempotencyRecordSchema);
