import { Document, Types } from "mongoose";
import { CallDirection, CallOutcome, CallSource, DeliveryStatus, DraftSource, MessageChannel, MessageDirection, MessagePurpose, SystemEventType, TimelineActorType, TimelineKind } from "./enum";
import { ChatMarker, ChatSenderRole } from "../chatImport/enum";

export interface ITimelineEvent extends Document {
  _id: Types.ObjectId;
  organizationId: Types.ObjectId;
  buyerId: Types.ObjectId;
  kind: TimelineKind;
  occurredAt: Date;
  actorType: TimelineActorType;
  actorUserId?: Types.ObjectId;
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
  purpose: MessagePurpose;
  saleId?: Types.ObjectId;
  instalmentIds?: Types.ObjectId[];
  inspectionId?: Types.ObjectId;
  draftSource: DraftSource;
  edited: boolean;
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
    purpose: MessagePurpose;
    body: string;
    status: DeliveryStatus;
    draftSource: DraftSource;
    edited: boolean;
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
