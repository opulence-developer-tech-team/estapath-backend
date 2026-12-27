import { Document, Types } from "mongoose";
import { BaselineField } from "./enum";

// Every field is optional: a missing one is "not known", never 0.
export type BaselineMetrics = Partial<Record<BaselineField, number>>;

// What a company knew about a month before Estapath, for everyone (userId
// null) or for one person. Corrected in place; the activity log keeps the old
// and new values.
export interface IMetricBaseline extends Document {
  _id: Types.ObjectId;
  organizationId: Types.ObjectId;
  userId: Types.ObjectId | null;
  month: string;
  metrics: BaselineMetrics;
  currency: string;
  enteredBy: Types.ObjectId;
  // Goes up with every save, so two people at once can't undo each other.
  version: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface IPublicBaseline {
  month: string;
  metrics: BaselineMetrics;
  version: number;
  updatedAt: Date;
}

export interface IBaselines {
  currency: string;
  // The latest month that may be typed: finished, and before Estapath.
  lastMonth: string;
  baselines: IPublicBaseline[];
}

export interface IBaselineQuery {
  userId?: string;
}

export interface IBaselineParams {
  month: string;
}

export interface ISaveBaselineInput {
  userId?: string | null;
  // The version the form was opened with; 0 when nothing was saved.
  version: number;
  metrics: Partial<Record<BaselineField, number | null>>;
}
