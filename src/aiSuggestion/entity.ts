import mongoose, { Query, Schema } from "mongoose";
import { IAiSuggestion } from "./interface";
import { AiEffect, AiSuggestionKind, AiSuggestionStatus, CHAT_SUGGESTION_KINDS } from "./enum";
import { AiModel } from "../llm/enum";
import { tenantPlugin } from "../plugins/tenant";
import { AppError } from "../utils/error";

const questionOutput = new Schema(
  {
    question: { type: String, required: true, maxlength: 300 },
    reason: { type: String, default: "", maxlength: 300 },
  },
  { _id: false }
);

const aiSuggestionSchema = new Schema<IAiSuggestion>(
  {
    kind: { type: String, enum: Object.values(AiSuggestionKind), required: true, immutable: true },
    subjectEntity: { type: String, required: true, maxlength: 40, immutable: true },
    subjectId: { type: Schema.Types.ObjectId, required: true, immutable: true },
    aiRunId: { type: Schema.Types.ObjectId, ref: "AiRun", required: true, immutable: true },
    llmModel: { type: String, enum: Object.values(AiModel), required: true, immutable: true },
    // What the AI said, kept as said (already checked against its schema).
    output: {
      type: questionOutput,
      immutable: true,
      required: function (this: IAiSuggestion) {
        return this.kind === AiSuggestionKind.BuyerQuestion;
      },
    },
    // 5c: the receipt as read and checked by code, and the buyers it may
    // belong to (11 §9). Masked before it is kept; never the pasted text.
    receipt: {
      type: Schema.Types.Mixed,
      immutable: true,
      required: function (this: IAiSuggestion) {
        return this.kind === AiSuggestionKind.ReceiptMatch;
      },
    },
    editedReceipt: { type: Schema.Types.Mixed },
    // 5d (13 §6): what a chat read proposes, checked by code: its import and
    // slot, the proposal, the field's value when it was made (`before`, the
    // stale check), and the quoted messages. Masked text only.
    chat: {
      type: Schema.Types.Mixed,
      immutable: true,
      required: function (this: IAiSuggestion) {
        return CHAT_SUGGESTION_KINDS.includes(this.kind);
      },
    },
    // What the person accepted when they changed it first.
    editedChat: { type: Schema.Types.Mixed },
    // 5d (13 §8): an inspection's outcome as proposed from the rep's note
    // and checked by code (units matched in the estate, figures in the note).
    // Never the note itself: that stays on the inspection, as typed.
    inspection: {
      type: Schema.Types.Mixed,
      immutable: true,
      required: function (this: IAiSuggestion) {
        return this.kind === AiSuggestionKind.InspectionOutcome;
      },
    },
    // What the rep saved, when it differed from the proposal.
    editedInspection: { type: Schema.Types.Mixed },
    // Phase 6 (15 §10): the words with their markers. Names, dates and figures
    // are put in when it is read, never kept here (correction 3.10).
    draft: {
      type: Schema.Types.Mixed,
      immutable: true,
      required: function (this: IAiSuggestion) {
        return this.kind === AiSuggestionKind.DraftMessage;
      },
    },
    schemaVersion: { type: Number, required: true, min: 1, immutable: true },
    reasons: { type: [{ type: String, maxlength: 300 }], default: [], validate: { validator: (value: unknown[]) => value.length <= 10, message: "At most 10 reasons." } },
    status: { type: String, enum: Object.values(AiSuggestionStatus), default: AiSuggestionStatus.Pending, required: true },
    editedOutput: { type: questionOutput },
    appliedEffects: {
      type: [
        new Schema(
          {
            effect: { type: String, enum: Object.values(AiEffect), required: true },
            entity: { type: String, required: true, maxlength: 40 },
            entityId: { type: Schema.Types.ObjectId, required: true },
          },
          { _id: false }
        ),
      ],
      default: [],
    },
    decidedBy: { type: Schema.Types.ObjectId, ref: "User" },
    decidedAt: { type: Date },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: true }
);

// Decided suggestions never change: every update must start from pending
// (the decision itself is a conditional update from pending).
aiSuggestionSchema.pre(["updateOne", "updateMany", "findOneAndUpdate", "replaceOne", "findOneAndReplace"], function (this: Query<unknown, unknown>) {
  this.and([{ status: AiSuggestionStatus.Pending }]);
});

aiSuggestionSchema.pre(["deleteOne", "deleteMany", "findOneAndDelete"], function () {
  throw new AppError(500, "AI suggestions are never deleted; reject one instead.");
});

aiSuggestionSchema.plugin(tenantPlugin);

aiSuggestionSchema.index({ organizationId: 1, subjectEntity: 1, subjectId: 1, status: 1, createdAt: -1 });
aiSuggestionSchema.index({ organizationId: 1, aiRunId: 1 });
// Phase 7: what became of the suggestions made in some dates (16 §10).
aiSuggestionSchema.index({ organizationId: 1, createdAt: 1, kind: 1 });
// 5d: one suggestion per slot of a chat import, so a retried read only
// creates the missing ones (13 §7).
aiSuggestionSchema.index(
  { organizationId: 1, "chat.chatImportId": 1, "chat.slot": 1 },
  { unique: true, name: "chat_suggestion_slot", partialFilterExpression: { "chat.chatImportId": { $exists: true } } }
);

export const AiSuggestion = mongoose.model<IAiSuggestion>("AiSuggestion", aiSuggestionSchema);
