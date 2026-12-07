import mongoose, { Schema } from "mongoose";
import { IAiRun } from "./interface";
import { AiErrorCode, AiModel, AiRunOutcome, AiTask, LlmProviderName } from "../llm/enum";
import { tenantPlugin } from "../plugins/tenant";
import { appendOnlyPlugin } from "../plugins/appendOnly";

// Kept 400 days: this year's and last year's usage (07 §6).
const RETENTION_SECONDS = 400 * 24 * 60 * 60;

const count = { type: Number, required: true, min: 0, default: 0, validate: { validator: Number.isInteger, message: "A whole number." } };

const aiRunSchema = new Schema<IAiRun>(
  {
    task: { type: String, enum: Object.values(AiTask), required: true },
    provider: { type: String, enum: Object.values(LlmProviderName), required: true },
    llmModel: { type: String, enum: Object.values(AiModel), required: true },
    promptVersion: { type: String, required: true, maxlength: 80 },
    inputDigest: { type: String, match: /^[a-f0-9]{64}$/ },
    inputRef: {
      entity: { type: String, required: true, maxlength: 40 },
      id: { type: Schema.Types.ObjectId, required: true },
    },
    estateId: { type: Schema.Types.ObjectId, ref: "Estate" },
    propertyInfoVersion: { type: Number, min: 1 },
    untrustedSections: count,
    inputTokens: count,
    outputTokens: count,
    cacheReadTokens: count,
    cacheWriteTokens: count,
    // Millionths of a US dollar, a whole number (money is never a float).
    costMicroUsd: count,
    latencyMs: count,
    outcome: { type: String, enum: Object.values(AiRunOutcome), required: true },
    errorCode: { type: String, enum: Object.values(AiErrorCode) },
    errorDetail: { type: String, maxlength: 500 },
    providerRequestId: { type: String, maxlength: 120 },
    suggestionCount: count,
    requestedBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

aiRunSchema.plugin(tenantPlugin);
aiRunSchema.plugin(appendOnlyPlugin);

// This month's spend and the usage screen, newest first.
aiRunSchema.index({ organizationId: 1, createdAt: -1 });
// The platform-wide monthly spend.
aiRunSchema.index({ createdAt: 1 }, { name: "ai_run_ttl", expireAfterSeconds: RETENTION_SECONDS });

export const AiRun = mongoose.model<IAiRun>("AiRun", aiRunSchema);
