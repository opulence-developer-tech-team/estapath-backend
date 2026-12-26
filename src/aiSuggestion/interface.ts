import { Document, Types } from "mongoose";
import { AiEffect, AiSuggestionKind, AiSuggestionStatus } from "./enum";
import { AiModel } from "../llm/enum";
import { IReceiptSuggestionEdit, IReceiptSuggestionOutput } from "../receipt/interface";
import { IChatSuggestion, IChatSuggestionEdit } from "../chatImport/interface";
import { IDraftSuggestion } from "../buyerMessage/interface";
import { IInspectionProposal, IInspectionSuggestion } from "../inspection/interface";

export interface IBuyerQuestionOutput {
  question: string;
  reason: string;
}

export interface IAppliedEffect {
  effect: AiEffect;
  entity: string;
  entityId: Types.ObjectId;
}

// One thing the AI proposes (07 §6). It changes nothing until a person
// accepts it; the decision is made once, from pending.
export interface IAiSuggestion extends Document {
  _id: Types.ObjectId;
  organizationId: Types.ObjectId;
  kind: AiSuggestionKind;
  subjectEntity: string;
  subjectId: Types.ObjectId;
  aiRunId: Types.ObjectId;
  llmModel: AiModel;
  // buyer_question only.
  output?: IBuyerQuestionOutput;
  // receipt_match only (11 §9).
  receipt?: IReceiptSuggestionOutput;
  editedReceipt?: IReceiptSuggestionEdit;
  // 5d chat kinds only (13 §6).
  chat?: IChatSuggestion;
  editedChat?: IChatSuggestionEdit;
  // 5d inspection_outcome only (13 §8).
  inspection?: IInspectionSuggestion;
  editedInspection?: IInspectionProposal;
  // Phase 6 draft_message only (15 §10).
  draft?: IDraftSuggestion;
  schemaVersion: number;
  reasons: string[];
  status: AiSuggestionStatus;
  editedOutput?: IBuyerQuestionOutput;
  appliedEffects: IAppliedEffect[];
  decidedBy?: Types.ObjectId;
  decidedAt?: Date;
  expiresAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

export interface IListSuggestionsQuery {
  estateId: string;
  status?: AiSuggestionStatus;
}

export interface IAcceptSuggestionInput {
  // Present when the person changed the question before accepting.
  question?: string;
}

export interface IPublicAiSuggestion {
  id: string;
  kind: AiSuggestionKind;
  estateId: string;
  model: AiModel;
  question: string;
  reason: string;
  status: AiSuggestionStatus;
  editedQuestion?: string;
  decidedAt?: Date;
  expiresAt: Date;
  createdAt: Date;
}
