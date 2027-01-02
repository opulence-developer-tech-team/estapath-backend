import { AiSuggestionKind } from "../aiSuggestion/enum";
import { Types } from "mongoose";
import { BuyerSource, BuyerStage } from "../buyer/enum";
import { CampaignPlatform } from "../campaign/enum";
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
  // How many it stands for, when the database has added them up: a figure
  // needs only their number and their total. Missing: one.
  count?: number;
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
  // The sale it is about, when the fact is a buyer's or a payment's.
  saleId?: Types.ObjectId;
  paymentId?: Types.ObjectId;
  // Overdue today, but payments being checked cover it (Q39).
  isCovered?: boolean;
  // A reminder in the period is still inside its 14 days.
  isOpen?: boolean;
}

// The buyer fields the metrics read. Enquirers are never deleted, so for them
// isDeleted isn't read.
export interface IMetricBuyer {
  _id: Types.ObjectId;
  enquiredAt: Date;
  source: BuyerSource;
  importBatchId?: Types.ObjectId;
  assignedUserId?: Types.ObjectId;
  isDeleted?: boolean;
}

export interface IStageStep {
  at: Date;
  to: BuyerStage;
}

// What happened to one buyer, in order, as the timeline kept it.
// Whether this person was a sales rep at that moment.
export type WasRep = (userId: string, at: Date) => boolean;

export interface IBuyerStory {
  createdStage?: BuyerStage;
  stages: IStageStep[];
  // Who had the buyer, from when. The first is the rep given at the start.
  reps: { at?: Date; repId?: string }[];
}

export interface IFigure {
  value: number | null;
  earlier?: number;
  // Now less earlier; missing when the two can't be compared.
  difference?: number;
  // Typed for the whole month before, while only part of a month is chosen:
  // shown beside it, never compared (16 §9.4).
  wholeMonth?: number;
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
  comparison: IComparisonDates & {
    basis: ComparisonBasis;
    // The earlier month, when Estapath didn't measure it: figures for it may
    // be typed.
    baselineMonth?: string;
  };
  person?: { id: string; name: string; hasAccess: boolean };
}

// One bar of a chart. isSoFar: the month isn't over.
export interface IMonthFigure {
  from: string;
  to: string;
  value: number;
  isSoFar?: true;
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
  // typedFollowUps: what was typed for the month before.
  now: { at: Date; overdueFollowUps: number; typedFollowUps?: number };
  // Enquiries in the last six months, whatever dates are chosen.
  months: IMonthFigure[];
}

export interface ICollectionsMetrics {
  period: IPeriodHeader;
  currency: string;
  figures: Partial<Record<MetricKey, IFigure>>;
  collectedCount: number;
  // The day the standing figures are for: the last of the period.
  asOf: string;
  // Today only: overdue on sales that payments being checked cover (Q39).
  // The figures leave them out, as Collections does; the comparison counts
  // them on both sides, because no record says what was covered on a past day.
  coveredMinor: number;
  coveredSales: number;
  // Reminders not compared: some in one of the periods can still be answered.
  reminders: { stillOpen: number; isCompared: boolean };
  now: { at: Date; waitingMinor: number; waitingCount: number };
  // Collected in the last six months, whatever dates are chosen.
  months: IMonthFigure[];
}

export interface IRepFigures {
  enquiries: number;
  qualified: number;
  booked: number;
  completed: number;
  purchases: number;
  valueMinor: number;
  firstContactMinutes: number | null;
  timed: number;
  collectedMinor: number;
  outstandingMinor: number;
  overdueMinor: number;
}

export interface IRepsMetrics {
  period: IPeriodHeader;
  currency: string;
  everyone: IRepFigures;
  people: (IRepFigures & { id: string; name: string; hasAccess: boolean })[];
  // What belongs to nobody yet; left out when there is nothing.
  noRep?: IRepFigures;
}

export interface ISourceFigures {
  enquiries: number;
  qualified: number;
  completed: number;
  purchases: number;
  valueMinor: number;
  collectedMinor: number;
}

interface ICampaignName {
  id: string;
  name: string;
  platform: CampaignPlatform;
  isRemoved?: true;
}

// Since the campaign began, whatever the dates: its spend was typed as one
// amount, with no days. A cost is missing when no spend was typed, or when
// nobody came.
export interface ICampaignCost extends ICampaignName {
  spentMinor?: number;
  enquiries: number;
  completed: number;
  sales: number;
  perEnquiryMinor?: number;
  perInspectionMinor?: number;
  perSaleMinor?: number;
}

export interface ISourcesMetrics {
  period: IPeriodHeader;
  currency: string;
  everything: ISourceFigures;
  sources: (ISourceFigures & { source: BuyerSource })[];
  campaigns: (ISourceFigures & ICampaignName)[];
  noCampaign: ISourceFigures;
  costs: ICampaignCost[];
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
  paymentId?: string;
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

// What became of the AI's suggestions (16 §10).
export interface IAiAnswers {
  used: number;
  changed: number;
  turnedDown: number;
  notAnswered: number;
  waiting: number;
}

export type AiDecisions = Pick<IAiAnswers, "used" | "changed" | "turnedDown">;

export interface IAiMetrics {
  period: IPeriodHeader;
  everything: IAiAnswers;
  // Kinds with nothing made in the dates are left out.
  kinds: (IAiAnswers & { kind: AiSuggestionKind })[];
  // By who decided them, by name.
  people: (AiDecisions & { id: string; name: string; hasAccess: boolean })[];
  noOne: Pick<IAiAnswers, "notAnswered" | "waiting">;
}
