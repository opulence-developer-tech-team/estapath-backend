import { ClientSession, Document, Types } from "mongoose";
import { IFollowUpInput } from "../buyer/interface";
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
  buyer: { id: string; name: string };
  estate: { id: string; name: string };
  unit?: { id: string; label: string };
  type: InspectionType;
  scheduledAt: Date;
  timezone: string;
  status: InspectionStatus;
  statusChangedAt: Date;
  cancelReason?: string;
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
  createdAt: Date;
}
