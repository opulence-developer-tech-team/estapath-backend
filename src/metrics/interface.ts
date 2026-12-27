import { Types } from "mongoose";
import { BuyerSource, BuyerStage } from "../buyer/enum";
import { ComparisonBasis, ComparisonKind, MetricKey, RateStep } from "./enum";

// Calendar dates, first and last day included, and the instants they cover.
export interface IRange {
  from: string;
  to: string;
  start: Date;
  end: Date;
}

export interface IComparisonDates {
  kind: ComparisonKind;
  from: string;
  to: string;
}

// One thing that counts once in one figure. A figure is the number of its
// facts, or the sum of their amounts, so the list behind it always agrees.
export interface IFact {
  metric: MetricKey;
  // The record itself: a buyer, an inspection, a sale or a payment.
  id: Types.ObjectId;
  // When it counts: an instant, or a calendar date where that is what's kept.
  at?: Date;
  date?: string;
  buyerId?: Types.ObjectId;
  // The rep it belongs to (16 §7.3); none: "No rep".
  repId?: string;
  amountMinor?: number;
  // Time to first contact, from the enquiry, and from when the rep had them.
  minutes?: number;
  repMinutes?: number;
  // The buyer came with an import: never an enquiry, so not in a rate.
  isImported?: boolean;
  isCancelled?: boolean;
}

// The buyer fields the metrics read.
export interface IMetricBuyer {
  _id: Types.ObjectId;
  enquiredAt: Date;
  source: BuyerSource;
  importBatchId?: Types.ObjectId;
  assignedUserId?: Types.ObjectId;
  isDeleted: boolean;
}

export interface IStageStep {
  at: Date;
  to: BuyerStage;
}

// What happened to one buyer, in order, as the timeline kept it.
export interface IBuyerStory {
  createdStage?: BuyerStage;
  stages: IStageStep[];
  // Who had the buyer, from when. The first is the rep given at the start.
  reps: { at?: Date; repId?: string }[];
  // Every time someone from the team really reached them.
  contacts: Date[];
}

export interface IFigure {
  value: number | null;
  earlier?: number;
  // Now less earlier; missing when the two can't be compared.
  difference?: number;
}

export interface IRate {
  step: RateStep;
  count: number;
  of: number;
  // Missing below 20 enquiries (16 §4.7).
  per100?: number;
}

export interface IPeriodHeader {
  from: string;
  to: string;
  today: string;
  comparison: IComparisonDates & { basis: ComparisonBasis };
  person?: { id: string; name: string; hasAccess: boolean };
}

export interface ISalesMetrics {
  period: IPeriodHeader;
  currency: string;
  figures: Partial<Record<MetricKey, IFigure>>;
  // Of the booked visits, how many were cancelled later.
  bookedThenCancelled: number;
  cancelledValueMinor: number;
  rates: IRate[];
  // Imported buyers' purchases, left out of the rate.
  importedPurchases: number;
  firstContact: { average: IFigure; median: IFigure; timed: number };
  now: { at: Date; overdueFollowUps: number };
}

export interface IPeriodQuery {
  from?: string;
  to?: string;
  // A person's id, or "none" for the buyers with no rep. Owner/Admin only.
  userId?: string;
}

export interface IRowsQuery extends IPeriodQuery {
  metric: MetricKey;
  page: number;
}

export interface IMetricRow {
  // The buyer is now another rep's (or nobody's): nothing about them is said.
  isAnotherRep?: true;
  buyer?: { id: string; name: string; phoneE164?: string; stage: BuyerStage; isRemoved?: true };
  sale?: { id: string; unitLabel: string; estateName: string };
  inspectionId?: string;
  amountMinor?: number;
  at?: Date;
  date?: string;
  isCancelled?: boolean;
}

export interface IMetricRows {
  metric: MetricKey;
  period: { from: string; to: string };
  currency: string;
  count: number;
  totalMinor?: number;
  rows: IMetricRow[];
  nextPage: number | null;
}
