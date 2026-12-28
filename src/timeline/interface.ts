import { Document, Types } from "mongoose";
import { CallDirection, CallOutcome, CallSource, DeliveryStatus, DraftSource, DayPurpose, MessageChannel, MessageDirection, MessagePurpose, PaperPurpose, SystemEventType, TimelineActorType, TimelineKind } from "./enum";
import { ChatMarker, ChatSenderRole } from "../chatImport/enum";

// What a message a person sent was about.
export type SentPurpose = MessagePurpose | PaperPurpose | DayPurpose;

export interface ITimelineEvent extends Document {
  _id: Types.ObjectId;
  organizationId: Types.ObjectId;
  buyerId: Types.ObjectId;
  kind: TimelineKind;
  occurredAt: Date;
  actorType: TimelineActorType;
  actorUserId?: Types.ObjectId;
  // The receipt of ours it is about (17 §C2).
  issuedReceiptId?: Types.ObjectId;
  // The group day it is about, and that day's version as the buyer was told
  // it: a day changed since must be told again (17 §B5).
  inspectionDayId?: Types.ObjectId;
  dayVersion?: number;
  createdAt: Date;
}

export interface ISystemEvent extends ITimelineEvent {
  eventType: SystemEventType;
  data?: Record<string, unknown>;
  relatedEntity?: string;
  relatedEntityId?: Types.ObjectId;
}

export interface IInternalNote extends ITimelineEvent {
  body: string;
  authorUserId: Types.ObjectId;
}

export interface ICallLog extends ITimelineEvent {
  direction: CallDirection;
  fromE164?: string;
  toE164?: string;
  startedAt: Date;
  durationSeconds?: number;
  outcome: CallOutcome;
  source: CallSource;
  notes?: string;
  // Phase 6: what a call made from the daily list was about.
  purpose?: MessagePurpose;
}

export interface IImportedMessage extends ITimelineEvent {
  chatImportId: Types.ObjectId;
  seq: number;
  lineNumber: number;
  senderLabel: string;
  senderRole: ChatSenderRole.Buyer | ChatSenderRole.Staff;
  body: string;
  marker?: ChatMarker;
  edited?: boolean;
  messageKey: string;
}

// The buyer's follow-up and last contact as they were (or became), so a
// mistaken "Yes, I sent it" can be put back (15 §8.3).
export interface IContactState {
  lastContactAt?: Date;
  nextAction?: string;
  nextActionAt?: Date;
  nextActionSetAt?: Date;
  nextActionMoves?: number;
}

export interface IConversationMessage extends ITimelineEvent {
  direction: MessageDirection;
  channel: MessageChannel;
  authorUserId: Types.ObjectId;
  // As drafted when the app opened; the rep may have changed it there. Masked.
  body: string;
  deliveryStatus: DeliveryStatus;
  purpose: SentPurpose;
  saleId?: Types.ObjectId;
  instalmentIds?: Types.ObjectId[];
  inspectionId?: Types.ObjectId;
  draftSource: DraftSource;
  edited: boolean;
  // The buyer had asked not to be contacted, and asked for this paper: ticked
  // by the person who sent it.
  buyerAsked?: boolean;
  statementOn?: string;
  // One per message: two taps, or two devices, make one record.
  sendKey: string;
  before: IContactState;
  after: IContactState;
}

export interface ISystemEventInput {
  buyerId: Types.ObjectId;
  eventType: SystemEventType;
  data?: Record<string, unknown>;
  relatedEntity?: string;
  relatedEntityId?: Types.ObjectId;
  issuedReceiptId?: Types.ObjectId;
  inspectionDayId?: Types.ObjectId;
  dayVersion?: number;
  occurredAt?: Date;
}

export interface ITimelinePage {
  events: IPublicTimelineEvent[];
  nextCursor: string | null;
}

export interface IPublicTimelineEvent {
  id: string;
  kind: TimelineKind;
  occurredAt: Date;
  actorType: TimelineActorType;
  actorUserId?: string;
  actorName?: string;
  eventType?: SystemEventType;
  data?: Record<string, unknown>;
  relatedEntity?: string;
  relatedEntityId?: string;
  // The number comes from the receipt itself, never from the words, which a
  // person can edit (17 §A3).
  receipt?: { id: string; number: string; paymentId: string };
  body?: string;
  call?: {
    direction: CallDirection;
    outcome: CallOutcome;
    startedAt: Date;
    durationSeconds?: number;
    notes?: string;
  };
  message?: {
    channel: MessageChannel;
    purpose: SentPurpose;
    body: string;
    status: DeliveryStatus;
    draftSource: DraftSource;
    edited: boolean;
    buyerAsked?: boolean;
    statementOn?: string;
    // Said later not to have been sent, by whom and when.
    notSent?: { at: Date; by?: string };
  };
}

export interface ICallInput {
  buyerId: Types.ObjectId;
  actorType: TimelineActorType;
  actorUserId: Types.ObjectId;
  occurredAt: Date;
  direction: CallDirection;
  fromE164?: string;
  toE164?: string;
  startedAt: Date;
  durationSeconds?: number;
  outcome: CallOutcome;
  source: CallSource;
  notes?: string;
  // Phase 6: what a call made from the daily list was about.
  purpose?: MessagePurpose;
}
