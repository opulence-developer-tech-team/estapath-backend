import { ClientSession, Document, Types } from "mongoose";
import { InspectionStatus, InspectionType, InterestLevel } from "./enum";

export interface IInspectionOutcome {
  interestLevel?: InterestLevel;
  objections: string[];
  notes?: string;
  unitIdsOfInterest: Types.ObjectId[];
  nextAction?: string;
  nextActionAt?: Date;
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
}

export interface IInspectionStatusInput {
  status: InspectionStatus;
  cancelReason?: string;
  outcome?: IOutcomeInput;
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
  };
  handledBy?: { id: string; name: string };
  createdAt: Date;
}
