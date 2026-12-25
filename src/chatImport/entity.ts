import mongoose, { Schema } from "mongoose";
import { IChatImport } from "./interface";
import { ChatFormat, ChatImportSource, ChatImportStatus, ChatJobKind, ChatJobState, ChatReadProblem, ChatSenderRole, DateOrderFrom } from "./enum";
import { CHAT_LIMITS } from "./constants";
import { DateOrder } from "../importBatch/enum";
import { tenantPlugin } from "../plugins/tenant";
import { neverDeletedPlugin } from "../plugins/neverDeleted";

const count = { type: Number, default: 0, min: 0 };

// A WhatsApp chat put on a buyer (13 §4.5). Never removed: "Remove this
// import" marks it removed (13 §4.9), and its file is purged under Q49.
const chatImportSchema = new Schema<IChatImport>(
  {
    buyerId: { type: Schema.Types.ObjectId, ref: "Buyer", required: true, immutable: true },
    createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true, immutable: true },
    source: { type: String, enum: Object.values(ChatImportSource), required: true, immutable: true },
    originalName: { type: String, trim: true, maxlength: 200 },
    fileSha256: { type: String, required: true, match: /^[a-f0-9]{64}$/, immutable: true },
    storedFileId: { type: Schema.Types.ObjectId, ref: "StoredFile", required: true },
    othersRemovedAt: { type: Date },
    status: { type: String, enum: Object.values(ChatImportStatus), required: true },
    format: { type: String, enum: Object.values(ChatFormat) },
    group: { type: Boolean, default: false },
    job: {
      _id: false,
      kind: { type: String, enum: Object.values(ChatJobKind) },
      state: { type: String, enum: Object.values(ChatJobState) },
      by: { type: Schema.Types.ObjectId, ref: "User" },
      queuedAt: { type: Date },
      startedAt: { type: Date },
      heartbeatAt: { type: Date },
      attempts: { type: Number, default: 0 },
    },
    progress: { _id: false, done: { type: Number, min: 0 }, total: { type: Number, min: 0 } },
    dateOrder: { type: String, enum: Object.values(DateOrder), required: true },
    dateOrderFrom: { type: String, enum: Object.values(DateOrderFrom), required: true },
    dateExample: { type: String, maxlength: 20 },
    timezone: { type: String, required: true, maxlength: 64 },
    senders: {
      type: [
        {
          _id: false,
          label: { type: String, required: true, maxlength: CHAT_LIMITS.senderLabel },
          messageCount: { type: Number, required: true, min: 0 },
          role: { type: String, enum: Object.values(ChatSenderRole) },
          suggestedRole: { type: String, enum: Object.values(ChatSenderRole) },
          why: { type: String, maxlength: 120 },
        },
      ],
      default: [],
      validate: { validator: (value: unknown[]) => value.length <= CHAT_LIMITS.senders, message: `At most ${CHAT_LIMITS.senders} people.` },
    },
    counts: {
      _id: false,
      lines: count,
      messages: count,
      continuations: count,
      media: count,
      deleted: count,
      missedCalls: count,
      system: count,
      unreadable: count,
      others: count,
      added: count,
      alreadySaved: count,
      overLimit: count,
      mediaLeftOut: count,
      otherTextLeftOut: count,
    },
    unreadableLines: {
      type: [Number],
      default: [],
      validate: { validator: (value: unknown[]) => value.length <= CHAT_LIMITS.unreadableKept, message: "Too many line numbers." },
    },
    firstMessageAt: { type: Date },
    lastMessageAt: { type: Date },
    read: {
      _id: false,
      fromAt: { type: Date },
      toAt: { type: Date },
      messages: { type: Number, min: 0 },
      of: { type: Number, min: 0 },
      importIds: { type: [{ type: Schema.Types.ObjectId, ref: "ChatImport" }], default: undefined },
    },
    readProblem: { type: String, enum: Object.values(ChatReadProblem) },
    aiOutput: { type: Schema.Types.Mixed },
    aiRunIds: { type: [{ type: Schema.Types.ObjectId, ref: "AiRun" }], default: [], validate: { validator: (value: unknown[]) => value.length <= 5, message: "At most 5 AI runs." } },
    aiSuggestionIds: {
      type: [{ type: Schema.Types.ObjectId, ref: "AiSuggestion" }],
      default: [],
      validate: { validator: (value: unknown[]) => value.length <= CHAT_LIMITS.suggestions, message: `At most ${CHAT_LIMITS.suggestions} suggestions.` },
    },
    suggestionsLeftOut: { type: Number, default: 0, min: 0 },
    // After "Read again" (13 §7), the new read's suggestions start at this slot.
    slotBase: { type: Number, min: 0 },
    summaryLeftOut: { type: Boolean },
    // Cards or a stage's reason left out for a figure not in the chat, or a next action with a price (fault 1.5).
    figuresLeftOut: { type: Number, default: 0, min: 0 },
    notice: { type: String, maxlength: 500 },
    confirmedAt: { type: Date },
    confirmedBy: { type: Schema.Types.ObjectId, ref: "User" },
    reviewedAt: { type: Date },
    closedAt: { type: Date },
    removedAt: { type: Date },
    removedBy: { type: Schema.Types.ObjectId, ref: "User" },
    removeReason: { type: String, trim: true, maxlength: CHAT_LIMITS.removeReason },
    originalPurgeAt: { type: Date },
    originalPurgedAt: { type: Date },
  },
  { timestamps: true }
);

chatImportSchema.plugin(tenantPlugin);
chatImportSchema.plugin(neverDeletedPlugin);

chatImportSchema.index({ organizationId: 1, buyerId: 1, createdAt: -1 });
chatImportSchema.index({ organizationId: 1, buyerId: 1, fileSha256: 1 });
// One save at a time per buyer (13 §4.4): two saves can't both miss each
// other's messages.
chatImportSchema.index(
  { organizationId: 1, buyerId: 1 },
  { name: "chat_import_one_saving", unique: true, partialFilterExpression: { status: ChatImportStatus.Saving } }
);
// The worker's claim, the abandon sweep and the purge.
chatImportSchema.index({ "job.state": 1, "job.queuedAt": 1 });
chatImportSchema.index({ status: 1, updatedAt: 1 });
chatImportSchema.index({ originalPurgeAt: 1 }, { partialFilterExpression: { originalPurgeAt: { $exists: true } } });

export const ChatImport = mongoose.model<IChatImport>("ChatImport", chatImportSchema);
