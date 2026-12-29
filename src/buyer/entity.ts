import mongoose, { Schema } from "mongoose";
import { IBuyer, IOpenMessage } from "./interface";
import { DraftSource, MessageChannel, MessagePurpose, DayPurpose, PaperPurpose } from "../timeline/enum";
import { MESSAGE_LIMITS } from "../buyerMessage/constants";
import { DraftState } from "../buyerMessage/enum";
import { IMessageDraftRow } from "../buyerMessage/interface";
import { BuyerLocationType, BuyerSource, BuyerStage, LostReason, PreferredChannel } from "./enum";
import { BUYER_LIMITS } from "./constants";
import { tenantPlugin } from "../plugins/tenant";
import { softDeletePlugin } from "../plugins/softDelete";
import { removedBuyerPlugin } from "../plugins/removedBuyer";
import { UnitType } from "../unit/enum";
import { moneyUtil } from "../utils/money";
import { E164_REGEX } from "../utils/phone";

// A buyer (07 §4). Personal fields can be anonymised on request; financial
// history (Phase 4) is kept.
const buyerSchema = new Schema<IBuyer>(
  {
    name: { type: String, required: true, trim: true, minlength: 1, maxlength: BUYER_LIMITS.name },
    nameLower: { type: String, required: true },
    phoneE164: { type: String, match: E164_REGEX },
    source: { type: String, enum: Object.values(BuyerSource), required: true },
    campaignId: { type: Schema.Types.ObjectId, ref: "Campaign" },
    firstAttributionId: { type: Schema.Types.ObjectId, ref: "BuyerAttribution" },
    locationType: { type: String, enum: Object.values(BuyerLocationType), required: true },
    countryCode: { type: String, required: true, match: /^[A-Z]{2}$/ },
    city: { type: String, trim: true, maxlength: BUYER_LIMITS.city },
    timezone: { type: String, required: true, maxlength: 64 },
    language: { type: String, maxlength: 35 },
    budgetMinMinor: { type: Number, validate: moneyUtil.minorValidator },
    budgetMaxMinor: { type: Number, validate: moneyUtil.minorValidator },
    currency: { type: String, required: true, match: /^[A-Z]{3}$/ },
    interests: {
      estateIds: {
        type: [{ type: Schema.Types.ObjectId, ref: "Estate" }],
        default: [],
        validate: { validator: (ids: unknown[]) => ids.length <= BUYER_LIMITS.interestEstates, message: "At most 10 estates." },
      },
      unitTypes: { type: [{ type: String, enum: Object.values(UnitType) }], default: [] },
      notes: { type: String, trim: true, maxlength: BUYER_LIMITS.interestNotes },
    },
    stage: { type: String, enum: Object.values(BuyerStage), default: BuyerStage.Enquiry, required: true },
    stageChangedAt: { type: Date, required: true },
    lostReason: { type: String, enum: Object.values(LostReason) },
    lostNote: { type: String, trim: true, maxlength: BUYER_LIMITS.lostNote },
    assignedUserId: { type: Schema.Types.ObjectId, ref: "User" },
    // Twice the typed limit: an inspection's follow-up is saved without
    // account, card, BVN and NIN numbers, and "[number removed]" is longer
    // than the number (decision 2.1, final fixes). Typed input is still
    // checked at BUYER_LIMITS.nextAction.
    nextAction: { type: String, trim: true, maxlength: BUYER_LIMITS.nextAction * 2 },
    nextActionAt: { type: Date },
    // Phase 6 (15 §4.3, §4.4): when it was last set, and how many times its
    // date was moved since the last contact.
    nextActionSetAt: { type: Date },
    nextActionMoves: { type: Number, min: 0, validate: Number.isInteger },
    openMessages: {
      type: [
        new Schema<IOpenMessage>(
          {
            userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
            key: { type: String, required: true, match: /^[a-f0-9-]{36}$/ },
            purpose: { type: String, enum: [...Object.values(MessagePurpose), ...Object.values(PaperPurpose), ...Object.values(DayPurpose)], required: true },
            channel: { type: String, enum: Object.values(MessageChannel), required: true },
            openedAt: { type: Date, required: true },
            words: { type: String, required: true, maxlength: 2000 },
            source: { type: String, enum: Object.values(DraftSource), required: true },
            edited: { type: Boolean, required: true },
            saleId: { type: Schema.Types.ObjectId, ref: "Sale" },
            instalmentIds: { type: [{ type: Schema.Types.ObjectId }], default: undefined },
            inspectionId: { type: Schema.Types.ObjectId, ref: "Inspection" },
            draftId: { type: Schema.Types.ObjectId, ref: "AiSuggestion" },
            issuedReceiptId: { type: Schema.Types.ObjectId, ref: "IssuedReceipt" },
            statementId: { type: Schema.Types.ObjectId, ref: "AuditEvent" },
            inspectionDayId: { type: Schema.Types.ObjectId, ref: "InspectionDay" },
            dayVersion: { type: Number, min: 1 },
            buyerAsked: { type: Boolean },
          },
          { _id: false }
        ),
      ],
      default: undefined,
      validate: { validator: (rows?: unknown[]) => !rows || rows.length <= MESSAGE_LIMITS.openMessages, message: "At most 5 open messages." },
    },
    // Phase 6 (15 §10): the AI drafts asked for, by the facts each was made
    // from. Cleared when the buyer asks not to be contacted.
    messageDrafts: {
      type: [
        new Schema<IMessageDraftRow>(
          {
            fingerprint: { type: String, required: true, match: /^[a-f0-9]{64}$/ },
            state: { type: String, enum: Object.values(DraftState), required: true },
            tries: { type: Number, required: true, min: 1 },
            at: { type: Date, required: true },
            suggestionId: { type: Schema.Types.ObjectId, ref: "AiSuggestion" },
          },
          { _id: false }
        ),
      ],
      default: undefined,
    },
    lastContactAt: { type: Date },
    enquiredAt: { type: Date, required: true },
    preferredChannel: { type: String, enum: Object.values(PreferredChannel), default: PreferredChannel.WhatsApp, required: true },
    optedOut: { type: Boolean, default: false, required: true },
    optedOutAt: { type: Date },
    // 5d (13 §6.6, correction 2.3): who marked it, shown with the date.
    optedOutBy: { type: Schema.Types.ObjectId, ref: "User" },
    // 5d (13 §4.5): the chat summary a person kept, with the dates read.
    aiSummary: {
      _id: false,
      type: new Schema(
        {
          text: { type: String, required: true, maxlength: 600 },
          keptAt: { type: Date, required: true },
          keptBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
          aiRunId: { type: Schema.Types.ObjectId, ref: "AiRun", required: true },
          chatImportId: { type: Schema.Types.ObjectId, ref: "ChatImport", required: true },
          chatImportIds: { type: [{ type: Schema.Types.ObjectId, ref: "ChatImport" }], default: [] },
          readFrom: { type: Date },
          readTo: { type: Date },
          readMessages: { type: Number, min: 0 },
          ofMessages: { type: Number, min: 0 },
        },
        { _id: false }
      ),
    },
    salesAutomation: { type: Boolean, default: false, required: true },
    // Never on before the buyer has a sale (spec §4): checked below.
    paymentReminders: { type: Boolean, default: false, required: true },
    paymentRemindersPausedUntil: { type: Date },
    pauseReason: { type: String, trim: true, maxlength: 280 },
    hasSale: { type: Boolean, default: false, required: true },
    notes: { type: String, trim: true, maxlength: BUYER_LIMITS.notes },
    createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
    // 5b: the import it came from and the original reference (sheet row or
    // photo line), so an imported record can be traced to its source.
    importBatchId: { type: Schema.Types.ObjectId, ref: "ImportBatch" },
    importRef: { type: String, maxlength: 200 },
    holds: { type: Number },
  },
  { timestamps: true }
);

buyerSchema.plugin(tenantPlugin);
buyerSchema.plugin(softDeletePlugin);
buyerSchema.plugin(removedBuyerPlugin);

buyerSchema.index({ organizationId: 1, importBatchId: 1 }, { partialFilterExpression: { importBatchId: { $exists: true } } });

// Lost needs a reason; other stages carry none.
buyerSchema.pre("validate", function (this: IBuyer) {
  if (this.paymentReminders && !this.hasSale) {
    this.invalidate("paymentReminders", "Payment reminders can be turned on only after the buyer's first sale.");
  }
  if (this.stage === BuyerStage.Lost && !this.lostReason) this.invalidate("lostReason", "A lost buyer needs a reason.");
  if (this.budgetMinMinor !== undefined && this.budgetMaxMinor !== undefined && this.budgetMinMinor > this.budgetMaxMinor) {
    this.invalidate("budgetMinMinor", "The lowest budget can't be more than the highest.");
  }
  if (this.paymentRemindersPausedUntil && !this.pauseReason) this.invalidate("pauseReason", "A pause needs a reason.");
});

// One buyer per phone number in an organisation (spec §8a.4), among buyers
// that are not deleted.
buyerSchema.index(
  { organizationId: 1, phoneE164: 1 },
  { name: "buyer_phone_unique", unique: true, partialFilterExpression: { phoneE164: { $exists: true }, isDeleted: false } }
);
buyerSchema.index({ organizationId: 1, assignedUserId: 1, nextActionAt: 1 });
// Phase 6: a person's own unanswered "Did you send it?" (15 §8.2).
buyerSchema.index({ organizationId: 1, "openMessages.userId": 1 }, { partialFilterExpression: { "openMessages.userId": { $exists: true } }, name: "open_messages_user" });
buyerSchema.index({ organizationId: 1, stage: 1, updatedAt: -1 });
buyerSchema.index({ organizationId: 1, assignedUserId: 1, updatedAt: -1 });
buyerSchema.index({ organizationId: 1, updatedAt: -1 });
buyerSchema.index({ organizationId: 1, enquiredAt: -1 });
buyerSchema.index({ organizationId: 1, campaignId: 1, enquiredAt: -1 });
buyerSchema.index({ organizationId: 1, source: 1, enquiredAt: -1 });
buyerSchema.index({ organizationId: 1, nameLower: 1 });
// Hidden buyers, the latest first (18 §E3).
buyerSchema.index({ organizationId: 1, deletedAt: -1 }, { name: "hidden_buyers", partialFilterExpression: { isDeleted: true } });

export const Buyer = mongoose.model<IBuyer>("Buyer", buyerSchema);
