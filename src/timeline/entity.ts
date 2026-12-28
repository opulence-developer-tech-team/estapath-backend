import mongoose, { Schema } from "mongoose";
import { ICallLog, IContactState, IConversationMessage, IImportedMessage, IInternalNote, ISystemEvent, ITimelineEvent } from "./interface";
import { CallDirection, CallOutcome, CallSource, DeliveryStatus, DraftSource, DayPurpose, MessageChannel, MessageDirection, MessagePurpose, PaperPurpose, SystemEventType, TimelineActorType, TimelineKind } from "./enum";
import { ChatMarker, ChatSenderRole } from "../chatImport/enum";
import { tenantPlugin } from "../plugins/tenant";
import { appendOnlyPlugin } from "../plugins/appendOnly";
import { E164_REGEX } from "../utils/phone";
import { CALENDAR_DATE } from "../ledger/constants";

// A buyer's timeline (07 §4): one collection, the kind in `kind`, each kind
// with its own required fields. Written once: hiding a note is a new
// system event, never an edit (append-only).
const timelineSchema = new Schema<ITimelineEvent>(
  {
    buyerId: { type: Schema.Types.ObjectId, ref: "Buyer", required: true, immutable: true },
    occurredAt: { type: Date, required: true },
    actorType: { type: String, enum: Object.values(TimelineActorType), required: true },
    actorUserId: { type: Schema.Types.ObjectId, ref: "User" },
    issuedReceiptId: { type: Schema.Types.ObjectId, ref: "IssuedReceipt" },
    inspectionDayId: { type: Schema.Types.ObjectId, ref: "InspectionDay" },
    dayVersion: { type: Number, min: 1 },
  },
  { discriminatorKey: "kind", timestamps: { createdAt: true, updatedAt: false } }
);

timelineSchema.plugin(tenantPlugin);
timelineSchema.plugin(appendOnlyPlugin);

timelineSchema.index({ organizationId: 1, buyerId: 1, occurredAt: -1 });
timelineSchema.index({ organizationId: 1, kind: 1, occurredAt: -1 });
// The main timeline by kind (13 §4.5): with kind in the main kinds, MongoDB
// merges each kind's range in order, so a buyer's imported messages are
// never read for it, however many there are.
timelineSchema.index({ organizationId: 1, buyerId: 1, kind: 1, occurredAt: -1, _id: -1 });
// 5d: imported messages (13 §4.4, §4.5).
const importedOnly = { partialFilterExpression: { kind: TimelineKind.ImportedMessage } };
timelineSchema.index({ organizationId: 1, chatImportId: 1, seq: 1 }, { ...importedOnly, unique: true, name: "imported_message_seq" });
timelineSchema.index({ organizationId: 1, chatImportId: 1, messageKey: 1 }, { ...importedOnly, unique: true, name: "imported_message_key" });
timelineSchema.index({ organizationId: 1, buyerId: 1, messageKey: 1 }, { ...importedOnly, name: "imported_message_buyer_key" });
timelineSchema.index({ organizationId: 1, chatImportId: 1, occurredAt: -1, _id: -1 }, { ...importedOnly, name: "imported_message_page" });

// Phase 6 (15 §8.3, §11.1): one record per message sent, and one correction
// per message.
timelineSchema.index({ organizationId: 1, sendKey: 1 }, { unique: true, partialFilterExpression: { kind: TimelineKind.ConversationMessage }, name: "conversation_message_send_key" });
timelineSchema.index({ organizationId: 1, relatedEntityId: 1 }, { unique: true, partialFilterExpression: { eventType: SystemEventType.MessageMarkedNotSent }, name: "message_marked_not_sent_once" });

// Phase 7b (17 §C2): who was sent which receipt.
timelineSchema.index({ organizationId: 1, issuedReceiptId: 1 }, { partialFilterExpression: { issuedReceiptId: { $exists: true } }, name: "issued_receipt" });
// Who was asked to a group day, and who has been told of a change.
timelineSchema.index({ organizationId: 1, inspectionDayId: 1, occurredAt: 1 }, { partialFilterExpression: { inspectionDayId: { $exists: true } }, name: "group_day" });

export const TimelineEvent = mongoose.model<ITimelineEvent>("TimelineEvent", timelineSchema);

// At most 2 KB of data on a system event.
const smallData = {
  validator: (value: unknown) => value === undefined || JSON.stringify(value).length <= 2048,
  message: "System event data is limited to 2 KB.",
};

export const SystemEvent = TimelineEvent.discriminator<ISystemEvent>(
  TimelineKind.SystemEvent,
  new Schema({
    eventType: { type: String, enum: Object.values(SystemEventType), required: true },
    data: { type: Schema.Types.Mixed, validate: smallData },
    relatedEntity: { type: String, maxlength: 40 },
    relatedEntityId: { type: Schema.Types.ObjectId },
  })
);

export const InternalNote = TimelineEvent.discriminator<IInternalNote>(
  TimelineKind.InternalNote,
  new Schema({
    body: { type: String, required: true, trim: true, minlength: 1, maxlength: 5000 },
    authorUserId: { type: Schema.Types.ObjectId, ref: "User", required: true },
  })
);

export const CallLog = TimelineEvent.discriminator<ICallLog>(
  TimelineKind.Call,
  new Schema({
    direction: { type: String, enum: Object.values(CallDirection), required: true },
    fromE164: { type: String, match: E164_REGEX },
    toE164: { type: String, match: E164_REGEX },
    startedAt: { type: Date, required: true },
    durationSeconds: { type: Number, min: 0, max: 86_400, validate: Number.isInteger },
    outcome: { type: String, enum: Object.values(CallOutcome), required: true },
    source: { type: String, enum: Object.values(CallSource), default: CallSource.ManualLog, required: true },
    notes: { type: String, trim: true, maxlength: 2000 },
    // Phase 6: what a call made from the daily list was about (15 §4.3).
    purpose: { type: String, enum: Object.values(MessagePurpose) },
  })
);

// 5d: one message of an imported WhatsApp chat (13 §4.5): masked, with the
// sender as stored (a number's last four digits only) and their role.
export const ImportedMessage = TimelineEvent.discriminator<IImportedMessage>(
  TimelineKind.ImportedMessage,
  new Schema({
    chatImportId: { type: Schema.Types.ObjectId, ref: "ChatImport", required: true },
    seq: { type: Number, required: true, min: 0 },
    lineNumber: { type: Number, required: true, min: 1 },
    senderLabel: { type: String, required: true, maxlength: 80 },
    senderRole: { type: String, enum: [ChatSenderRole.Buyer, ChatSenderRole.Staff], required: true },
    body: { type: String, default: "", maxlength: 4096 },
    marker: { type: String, enum: Object.values(ChatMarker) },
    edited: { type: Boolean },
    messageKey: { type: String, required: true, match: /^[a-f0-9]{64}$/ },
  })
);

const contactState = new Schema<IContactState>(
  {
    lastContactAt: { type: Date },
    nextAction: { type: String, maxlength: 600 },
    nextActionAt: { type: Date },
    nextActionSetAt: { type: Date },
    nextActionMoves: { type: Number, min: 0 },
  },
  { _id: false }
);

// Phase 6: a message a person says they sent from their own phone.
export const ConversationMessage = TimelineEvent.discriminator<IConversationMessage>(
  TimelineKind.ConversationMessage,
  new Schema({
    direction: { type: String, enum: Object.values(MessageDirection), required: true },
    channel: { type: String, enum: Object.values(MessageChannel), required: true },
    authorUserId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    // Longer than a message may be: "[number removed]" can be longer than the
    // number.
    body: { type: String, required: true, maxlength: 2000 },
    deliveryStatus: { type: String, enum: Object.values(DeliveryStatus), required: true },
    purpose: { type: String, enum: [...Object.values(MessagePurpose), ...Object.values(PaperPurpose), ...Object.values(DayPurpose)], required: true },
    buyerAsked: { type: Boolean },
    // The day of the statement it carried (17 §C2).
    statementOn: { type: String, match: CALENDAR_DATE },
    saleId: { type: Schema.Types.ObjectId, ref: "Sale" },
    instalmentIds: { type: [{ type: Schema.Types.ObjectId }], default: undefined },
    inspectionId: { type: Schema.Types.ObjectId, ref: "Inspection" },
    draftSource: { type: String, enum: Object.values(DraftSource), required: true },
    edited: { type: Boolean, required: true },
    sendKey: { type: String, required: true, match: /^[a-f0-9-]{36}$/ },
    before: { type: contactState, required: true },
    after: { type: contactState, required: true },
  })
);
