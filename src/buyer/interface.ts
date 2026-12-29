import { ClientSession, Document, Types } from "mongoose";
import { BuyerLocationType, BuyerSource, BuyerStage, FollowUpChoice, LostReason, PreferredChannel } from "./enum";
import { UnitType } from "../unit/enum";
import { CallDirection, CallOutcome, DraftSource, MessageChannel, MessagePurpose } from "../timeline/enum";
import { SentPurpose } from "../timeline/interface";
import { IMessageDraftRow } from "../buyerMessage/interface";
import { CapturedVia } from "../buyerAttribution/enum";

export interface IBuyerInterests {
  estateIds: Types.ObjectId[];
  unitTypes: UnitType[];
  notes?: string;
}

// 5d (13 §4.5): a chat summary a person kept, and what the AI read for it.
export interface IBuyerAiSummary {
  text: string;
  keptAt: Date;
  keptBy: Types.ObjectId;
  aiRunId: Types.ObjectId;
  chatImportId: Types.ObjectId;
  chatImportIds: Types.ObjectId[];
  readFrom?: Date;
  readTo?: Date;
  readMessages?: number;
  ofMessages?: number;
}

// Phase 6 (15 §8.2): a message opened in WhatsApp or SMS and not answered
// yet: "Did you send it?". Never returned in a list of buyers.
export interface IOpenMessage {
  userId: Types.ObjectId;
  key: string;
  purpose: SentPurpose;
  channel: MessageChannel;
  openedAt: Date;
  words: string;
  source: DraftSource;
  edited: boolean;
  saleId?: Types.ObjectId;
  instalmentIds?: Types.ObjectId[];
  inspectionId?: Types.ObjectId;
  // Phase 7b: the receipt sent, and that a buyer who asked not to be
  // contacted asked for it.
  issuedReceiptId?: Types.ObjectId | string;
  statementId?: Types.ObjectId | string;
  inspectionDayId?: Types.ObjectId | string;
  dayVersion?: number;
  buyerAsked?: boolean;
  // The AI's draft they were shown (a string from the phone, an id once kept).
  draftId?: Types.ObjectId | string;
}

export interface IBuyer extends Document {
  _id: Types.ObjectId;
  organizationId: Types.ObjectId;
  name: string;
  nameLower: string;
  phoneE164?: string;
  source: BuyerSource;
  campaignId?: Types.ObjectId;
  firstAttributionId?: Types.ObjectId;
  locationType: BuyerLocationType;
  countryCode: string;
  city?: string;
  timezone: string;
  language?: string;
  budgetMinMinor?: number;
  budgetMaxMinor?: number;
  currency: string;
  interests: IBuyerInterests;
  stage: BuyerStage;
  stageChangedAt: Date;
  lostReason?: LostReason;
  lostNote?: string;
  assignedUserId?: Types.ObjectId;
  nextAction?: string;
  nextActionAt?: Date;
  // 15 §4.3, §4.4: when the next action was last set, and how often its date
  // was moved with no contact in between.
  nextActionSetAt?: Date;
  nextActionMoves?: number;
  openMessages?: IOpenMessage[];
  messageDrafts?: IMessageDraftRow[];
  lastContactAt?: Date;
  enquiredAt: Date;
  preferredChannel: PreferredChannel;
  optedOut: boolean;
  optedOutAt?: Date;
  optedOutBy?: Types.ObjectId;
  aiSummary?: IBuyerAiSummary;
  salesAutomation: boolean;
  paymentReminders: boolean;
  paymentRemindersPausedUntil?: Date;
  pauseReason?: string;
  hasSale: boolean;
  notes?: string;
  createdBy: Types.ObjectId;
  importBatchId?: Types.ObjectId;
  importRef?: string;
  isDeleted: boolean;
  // Their personal details were removed (18 §E). Never the same as deleted.
  removedAt?: Date;
  // Only so that two saves at once meet (hold.ts). Its value means nothing.
  holds?: number;
  deletedAt?: Date;
  deletedBy?: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
  softDelete(deletedBy: Types.ObjectId, session?: ClientSession): Promise<IBuyer>;
}

// The details a person types (create and edit).
export interface IBuyerDetailsInput {
  name: string;
  phone: string;
  source: BuyerSource;
  locationType: BuyerLocationType;
  countryCode?: string;
  city?: string;
  budgetMinMinor?: number;
  budgetMaxMinor?: number;
  interests?: { estateIds?: string[]; unitTypes?: UnitType[]; notes?: string };
  preferredChannel?: PreferredChannel;
  notes?: string;
}

export interface ICreateBuyerInput extends IBuyerDetailsInput {
  enquiredAt?: Date;
  stage?: BuyerStage;
  nextAction?: string;
  nextActionAt?: Date;
  assignedUserId?: string;
  campaignId?: string;
  // "Add anyway" after the similar-name warning (Q34).
  confirmSimilar?: boolean;
  campaignCapturedVia?: CapturedVia;
}

export interface IListBuyersQuery {
  stage?: BuyerStage;
  search?: string;
  assignedUserId?: string;
  unassigned?: boolean;
  // Brought in by an import (Phase 6: the Owner's "imported buyers with no rep").
  imported?: boolean;
  // First enquiry on or after this time (the dashboard's "this month").
  enquiredFrom?: Date;
  limit: number;
  cursor?: string;
}

export interface IStageInput {
  stage: BuyerStage;
  lostReason?: LostReason;
  lostNote?: string;
}

export interface IAssignInput {
  assignedUserId: string | null;
}

// 5d (correction 2.3): why a person undoes "asked not to be contacted".
export interface IUndoOptOutInput {
  reason: string;
}

export interface INextActionInput {
  nextAction: string | null;
  nextActionAt: Date | null;
  // Phase 6: the one the person saw; 409 when it has changed since (15 §4.5).
  seen?: ISeenFollowUp;
}

export interface ISeenFollowUp {
  nextAction: string | null;
  nextActionAt: Date | null;
}

export interface IFollowUpInput {
  choice: FollowUpChoice;
  nextAction?: string;
  nextActionAt?: Date;
  seen?: ISeenFollowUp;
}

export interface ISwitchesInput {
  salesAutomation?: boolean;
  paymentReminders?: boolean;
  // Phase 6 (15 §5.3): reminders stop until this day comes; null lifts it.
  paymentRemindersPausedUntil?: Date | null;
  pauseReason?: string;
}

export interface IBuyerTimelineQuery {
  limit: number;
  cursor?: string;
}

export interface IPublicBuyerSummary {
  id: string;
  name: string;
  phoneE164?: string;
  stage: BuyerStage;
  source: BuyerSource;
  assignedUser?: { id: string; name: string };
  nextAction?: string;
  nextActionAt?: Date;
  lastContactAt?: Date;
  enquiredAt: Date;
  updatedAt: Date;
  optedOut: boolean;
}

export interface IPublicBuyer extends IPublicBuyerSummary {
  locationType: BuyerLocationType;
  countryCode: string;
  city?: string;
  timezone: string;
  budgetMinMinor?: number;
  budgetMaxMinor?: number;
  currency: string;
  interests: { estateIds: string[]; unitTypes: UnitType[]; notes?: string };
  stageChangedAt: Date;
  lostReason?: LostReason;
  lostNote?: string;
  preferredChannel: PreferredChannel;
  optedOutAt?: Date;
  optedOutBy?: { id: string; name?: string };
  aiSummary?: { text: string; keptAt: Date; keptBy: { id: string; name?: string }; chatImportId: string; readFrom?: Date; readTo?: Date; readMessages?: number; ofMessages?: number };
  salesAutomation: boolean;
  paymentReminders: boolean;
  // Only while the pause lasts.
  paymentRemindersPausedUntil?: Date;
  pauseReason?: string;
  hasSale: boolean;
  notes?: string;
  campaignId?: string;
  createdAt: Date;
}

export type IStageCounts = Record<BuyerStage, number> & { total: number };

// POST /buyers/:id/notes
export interface INoteInput {
  body: string;
}

// POST /buyers/:id/notes/:noteId/hide
export interface INoteParams {
  id: string;
  noteId: string;
}

// POST /buyers/:id/calls (a call made or taken outside Estapath)
export interface ICallLogInput {
  direction: CallDirection;
  outcome: CallOutcome;
  startedAt: Date;
  durationSeconds?: number;
  notes?: string;
  // Phase 6, a call made from the daily list: what it was about, and the
  // next follow-up when it was answered.
  purpose?: MessagePurpose;
  followUp?: IFollowUpInput;
}

// PATCH /buyers/:id/campaign: a campaign found in the buyer's message, or chosen.
export interface IBuyerCampaignInput {
  campaignId: string;
  capturedVia: CapturedVia;
}

// A buyer named on a sale, a payment or a receipt. Removed: the name is
// "Removed buyer", there is no page to open and no way to contact them.
export interface IBuyerRef {
  id: string;
  name: string;
  isRemoved?: true;
}
