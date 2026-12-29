import { ClientSession, Document, Types } from "mongoose";
import { BuyerStage, LostReason } from "../buyer/enum";
import { IFollowUpInput, IBuyerRef } from "../buyer/interface";
import { InspectionStatus, InspectionType, InterestLevel, OutcomeField } from "./enum";

export interface IInspectionOutcome {
  interestLevel?: InterestLevel;
  objections: string[];
  notes?: string;
  unitIdsOfInterest: Types.ObjectId[];
  nextAction?: string;
  nextActionAt?: Date;
  // 5d (correction 2.7): the rep's own note, exactly as typed, never cut.
  repNote?: string;
  // The suggestion that filled the form, when the rep used Fill in with AI.
  aiSuggestionId?: Types.ObjectId;
}

// "Came" or "Didn't come", marked on a group day (17 §B4).
export interface IMark {
  // When it was tapped.
  at: Date;
  byUserId: Types.ObjectId;
  // When it reached Estapath, for one that arrived late.
  lateAt?: Date;
  // The stage the mark moved the buyer from, and when it did: undone only if
  // nothing has changed the stage since.
  stageBefore?: { stage: BuyerStage; changedAt: Date; lostReason?: LostReason; lostNote?: string };
  stageMovedAt?: Date;
}

export interface IInspection extends Document {
  _id: Types.ObjectId;
  organizationId: Types.ObjectId;
  buyerId: Types.ObjectId;
  estateId: Types.ObjectId;
  unitId?: Types.ObjectId;
  type: InspectionType;
  scheduledAt: Date;
  timezone: string;
  status: InspectionStatus;
  statusChangedAt: Date;
  cancelReason?: string;
  outcome?: IInspectionOutcome;
  handledByUserId?: Types.ObjectId;
  createdBy: Types.ObjectId;
  // Phase 7b (17 §B1): the group day it is part of. Someone taken off keeps
  // the link, with `isOnDay` off; someone who moved their visit has neither.
  inspectionDayId?: Types.ObjectId;
  isOnDay?: boolean;
  onDaySince?: Date;
  // How many come with the buyer.
  guests?: number;
  // Came without a booking.
  arrivedUnbooked?: boolean;
  mark?: IMark;
  // The buyer's details were removed (18 §E): kept for the figures, in no list.
  buyerRemovedAt?: Date;
  isDeleted: boolean;
  createdAt: Date;
  updatedAt: Date;
  softDelete(userId: Types.ObjectId, session?: ClientSession): Promise<void>;
}

export interface IScheduleInspectionInput {
  buyerId: string;
  estateId: string;
  unitId?: string | null;
  type: InspectionType;
  scheduledAt: Date;
  handledByUserId?: string | null;
}

export interface IRescheduleInput {
  // The person has read that this takes the buyer off the group day.
  leaveDay?: boolean;
  estateId: string;
  unitId?: string | null;
  type: InspectionType;
  scheduledAt: Date;
  handledByUserId?: string | null;
}

export interface IOutcomeInput {
  interestLevel?: InterestLevel;
  objections?: string[];
  notes?: string;
  unitIdsOfInterest?: string[];
  nextAction?: string;
  nextActionAt?: Date;
  repNote?: string;
}

export interface IInspectionStatusInput {
  status: InspectionStatus;
  cancelReason?: string;
  outcome?: IOutcomeInput;
  // 5d (13 §8): the Fill in with AI suggestion this outcome came from.
  outcomeSuggestionId?: string;
  // Phase 6 (15 §4.2a): the next follow-up after a no-show.
  followUp?: IFollowUpInput;
}

// How it went, for a visit marked completed before (17 §B4).
export interface IAddOutcomeInput {
  outcome: IOutcomeInput;
  outcomeSuggestionId?: string;
}

export interface IOutcomeDraftInput {
  note: string;
}

// 5d (13 §8): an outcome as Estapath AI proposed it from a rep's note, after
// code checked it, or as the rep saved it. Ids as strings; no note.
export interface IInspectionProposal {
  interestLevel: InterestLevel | null;
  objections: string[];
  notes: string | null;
  unitIdsOfInterest: string[];
  nextAction: string | null;
  nextActionAt: Date | null;
}

// What an inspection_outcome suggestion keeps.
export interface IInspectionSuggestion {
  inspectionId: Types.ObjectId;
  proposal: IInspectionProposal;
  // The units the note names that this estate doesn't have.
  unitsNotFound: string[];
  // Fields left empty because they held a figure not in the note, or a
  // date that isn't after today.
  dropped: OutcomeField[];
}

export interface IPublicOutcomeDraft {
  suggestionId: string;
  proposal: Omit<IInspectionProposal, "unitIdsOfInterest"> & { units: { id: string; label: string }[] };
  unitsNotFound: string[];
  dropped: OutcomeField[];
  expiresAt: Date;
}

export interface IListInspectionsQuery {
  buyerId?: string;
  status?: InspectionStatus;
  from?: Date;
  to?: Date;
  limit: number;
}

export interface IPublicInspection {
  id: string;
  buyer: IBuyerRef;
  estate: { id: string; name: string };
  unit?: { id: string; label: string };
  type: InspectionType;
  scheduledAt: Date;
  timezone: string;
  status: InspectionStatus;
  statusChangedAt: Date;
  cancelReason?: string;
  // They came, and nobody has written how it went: it can be added, once.
  needsOutcome: boolean;
  outcome?: {
    interestLevel?: InterestLevel;
    objections: string[];
    notes?: string;
    unitIdsOfInterest: string[];
    nextAction?: string;
    nextActionAt?: Date;
    repNote?: string;
    aiSuggestionId?: string;
  };
  handledBy?: { id: string; name: string };
  // The group day it is on.
  day?: { id: string; guests: number };
  createdAt: Date;
}
