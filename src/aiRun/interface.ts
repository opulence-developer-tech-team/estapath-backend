import { Document, Types } from "mongoose";
import { AiErrorCode, AiModel, AiRunOutcome, AiTask, LlmProviderName } from "../llm/enum";

// What a run was about: the record its input came from.
export interface IAiInputRef {
  entity: string;
  id: Types.ObjectId;
}

// One call to Estapath AI, or one refused before the call (07 §6 AiRun).
// Append-only: the audit of every run and the meter of every cent.
export interface IAiRun extends Document {
  _id: Types.ObjectId;
  organizationId: Types.ObjectId;
  task: AiTask;
  provider: LlmProviderName;
  llmModel: AiModel;
  promptVersion: string;
  // A hash of what was sent, never the text.
  inputDigest?: string;
  inputRef: IAiInputRef;
  // The estate it was about (every estate task is gated on it).
  estateId?: Types.ObjectId;
  // The approved property information version it used.
  propertyInfoVersion?: number;
  untrustedSections: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  costMicroUsd: number;
  latencyMs: number;
  outcome: AiRunOutcome;
  errorCode?: AiErrorCode;
  // Paths and codes of a rejected answer, never its text.
  errorDetail?: string;
  providerRequestId?: string;
  suggestionCount: number;
  requestedBy: Types.ObjectId;
  createdAt: Date;
}

export type IAiRunInput = Omit<IAiRun, keyof Document | "_id" | "organizationId" | "createdAt">;

export interface IAiRunSummary {
  id: string;
  task: AiTask;
  model: AiModel;
  outcome: AiRunOutcome;
  errorCode?: AiErrorCode;
  estate?: { id: string; name: string };
  inputTokens: number;
  outputTokens: number;
  costMicroUsd: number;
  latencyMs: number;
  suggestionCount: number;
  requestedBy: { id: string; name: string } | null;
  createdAt: Date;
}
