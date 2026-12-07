import { Types } from "mongoose";
import { AiImpactChange, AiLimitLevel, AiReadinessItem, EstateAiState } from "./enum";
import { AiModel, AiTask } from "../llm/enum";
import { IAiRunSummary } from "../aiRun/interface";
import { AiPlan } from "../organization/enum";

export interface IReadinessPlan {
  _id: Types.ObjectId;
  name: string;
  isActive: boolean;
}

// One thing the AI still needs, with what to do about it.
export interface IMissingItem {
  item: AiReadinessItem;
  label: string;
  details: string[];
}

export interface IEstateReadiness {
  ready: boolean;
  // The approved version checked (null: nothing approved yet).
  approvedVersion: number | null;
  missing: IMissingItem[];
  // Every detail counted: "AI not active: N items missing".
  missingCount: number;
}

export interface IEstateAiStatus {
  enabled: boolean;
  state: EstateAiState;
  changedAt?: Date;
  readiness: IEstateReadiness;
}

export interface IEstateAiSwitchInput {
  enabled: boolean;
}

export interface IAiImpactQuery {
  change: AiImpactChange;
  // The draft to approve or the plan to stop/delete (not for archiving).
  targetId?: string;
}

export interface IAiImpact {
  enabled: boolean;
  readyNow: boolean;
  readyAfter: boolean;
  // True when the AI is on and would stop working for this estate.
  wouldDeactivate: boolean;
  missingAfter: IMissingItem[];
}

export interface IAiLimit {
  allowanceMicroUsd: number;
  spentMicroUsd: number;
  percent: number;
  level: AiLimitLevel;
}

export interface IAiUsage {
  month: string;
  plan: AiPlan;
  organization: IAiLimit;
  warnAtPercent: number;
  models: Record<AiTask, AiModel>;
  totals: { task: AiTask; runs: number; costMicroUsd: number; inputTokens: number; outputTokens: number }[];
  runs: IAiRunSummary[];
}

export interface IUsageQuery {
  month?: string;
}
