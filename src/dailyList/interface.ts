import { Types } from "mongoose";
import { IBuyer } from "../buyer/interface";
import { BuyerStage, ContactStop, FollowUpChoice } from "../buyer/enum";
import { IInspection } from "../inspection/interface";
import { ISale } from "../sale/interface";
import { IReminderEligibility } from "../reminder/interface";
import { IOverdueRow } from "../collections/overdue";
import { MessagePurpose } from "../timeline/enum";
import { SentPurpose } from "../timeline/interface";
import { IReceiptToTell } from "../issuedReceipt/interface";
import { IPublicMessage, IPublicQuestion } from "../buyerMessage/interface";
import { MessageLanguage } from "../buyerMessage/enum";
import { BriefLine, ContactKind, DailyAction, DailyReason, DailySection, FollowUpWhen } from "./enum";

export type DailyBuyer = Pick<
  IBuyer,
  | "_id"
  | "name"
  | "phoneE164"
  | "stage"
  | "source"
  | "assignedUserId"
  | "nextAction"
  | "nextActionAt"
  | "nextActionSetAt"
  | "nextActionMoves"
  | "lastContactAt"
  | "enquiredAt"
  | "preferredChannel"
  | "optedOut"
  | "optedOutAt"
  | "locationType"
  | "timezone"
  | "countryCode"
  | "hasSale"
  | "paymentReminders"
  | "paymentRemindersPausedUntil"
  | "pauseReason"
  | "importBatchId"
  | "openMessages"
>;

export type DailyInspection = Pick<IInspection, "_id" | "buyerId" | "estateId" | "unitId" | "scheduledAt">;

// An overdue sale that pending money doesn't cover, with what a reminder may say.
export interface IDailyDebt extends IOverdueRow {
  sale: Pick<ISale, "_id" | "buyerId" | "unitId" | "estateId">;
  // The oldest instalment still owed: reminders are counted against it.
  oldestInstalmentId: Types.ObjectId;
  // Everything still to pay on this sale.
  leftMinor: number;
  eligibility: IReminderEligibility;
}

export interface IDailyContact {
  buyerId: Types.ObjectId;
  kind: ContactKind;
  at: Date;
  byUserId?: Types.ObjectId;
  purpose?: SentPurpose;
  instalmentIds?: Types.ObjectId[];
  inspectionId?: Types.ObjectId;
}

export interface IDailyFacts {
  buyer: DailyBuyer;
  // Still scheduled, whatever their day.
  inspections: DailyInspection[];
  // Came to a group day, and nobody has written how it went (17 §B4).
  came?: DailyInspection[];
  // The last visit they came to, for the words of "No next step".
  lastCameAt?: Date;
  debts: IDailyDebt[];
  contacts: IDailyContact[];
}

// One reason a buyer has, with its order inside the same reason.
export interface IDailyReason {
  reason: DailyReason;
  order: [number, number];
  inspection?: DailyInspection;
  // The visit is marked as Came: only how it went is missing.
  hasCame?: boolean;
}

// Where a row stands: reason, two order keys, then the buyer's id, so the
// same data always gives the same order (15 §2.2).
export type DailyPosition = [number, number, number, string];

export interface IDailyRow {
  buyer: DailyBuyer;
  reasons: IDailyReason[];
  position: DailyPosition;
  action: DailyAction;
  debts: IDailyDebt[];
  remindersSent: number;
  // The last call nobody answered, when nothing has reached the buyer since.
  missedCallAt?: Date;
  lastCameAt?: Date;
}

export interface IDailyListResult {
  rows: IDailyRow[];
  // Contacted today; the visit's time hasn't come (15 §4.1).
  laterToday: IDailyRow[];
  noNextStep: IDailyRow[];
}

export interface IDailyListQuery {
  repId?: string;
  after?: string;
}

export interface IPublicDailyLabel {
  reason: DailyReason;
  text: string;
}

export interface IPublicDailyRow {
  buyer: { id: string; name: string; stage: BuyerStage };
  reason: DailyReason;
  // The reason in one line, written by code (15 §2.5).
  line: string;
  labels: IPublicDailyLabel[];
  // What stands in the way or happened last: "Paused until 13 Jan".
  note?: string;
  action: DailyAction;
  noRep: boolean;
  optedOut?: { at?: Date };
  // Lives abroad: their time zone, to show the time it is for them.
  timezone?: string;
  movedTimes?: number;
  inspectionId?: string;
  // Marked as Came already: only "How did it go?" is asked.
  hasCame?: boolean;
  saleId?: string;
}

export interface IDailyPerson {
  id: string;
  name: string;
  active: boolean;
  buyers: number;
}

export interface IPublicDailyList {
  // The day it was worked out for, in the organisation's time zone.
  today: string;
  // Whose list: null is the caller's own.
  person: { id: string; name: string; active: boolean } | null;
  total: number;
  counts: Partial<Record<DailyReason, number>>;
  rows: IPublicDailyRow[];
  nextCursor: string | null;
  laterToday: IPublicDailyRow[];
  noNextStep: { count: number; rows: IPublicDailyRow[] };
  // Messages the caller opened and hasn't said "Yes" or "Not sent" to (15 §8.2).
  questions: IPublicQuestion[];
  // Buyers holding a receipt that is no longer true, who haven't been told
  // (17 §A2). First page only.
  receiptsToTell: IReceiptToTell[];
  // How many buyers the list was made from (0: the first day).
  buyers: number;
  // Owner/Admin only (15 §3).
  team?: {
    people: IDailyPerson[];
    noRepOverdue: { buyers: number; overdueMinor: number; currency: string } | null;
    noRepImported: number;
    withoutAccess: IDailyPerson[];
  };
}

// GET /daily-list/buyers/:id: one buyer, read again as their row opens.
export type IOpenBuyer = DailyBuyer & Pick<IBuyer, "budgetMinMinor" | "budgetMaxMinor" | "interests" | "aiSummary" | "messageDrafts">;

export interface IBriefLine {
  line: BriefLine;
  text: string;
  // Who wrote it and from what (the kept AI summary).
  source?: string;
}

export interface IFollowUpDate {
  date: string;
  at: Date;
}

export interface ISuggestedFollowUp extends IFollowUpDate {
  nextAction: string;
}

export interface IPublicFollowUp {
  current: { nextAction: string; nextActionAt: Date | null } | null;
  // The choice already made for the person (15 §4.2).
  chosen: FollowUpChoice;
  suggested: ISuggestedFollowUp | null;
  days: ({ when: FollowUpWhen } & IFollowUpDate)[];
}

export interface IPublicOpenRow {
  section: DailySection;
  row: IPublicDailyRow | null;
  // The row has gone, or is resting: what happened last today.
  happened?: string;
  brief: IBriefLine[];
  // What a call made from this row is about.
  purpose?: MessagePurpose;
  followUp: IPublicFollowUp;
  // After "How did it go?": the follow-up a no-show suggests.
  afterNoShow?: IPublicFollowUp;
  // A phone number only when the buyer may be contacted (correction 3.6).
  contact: { stop?: ContactStop; phoneE164?: string };
  // The plain message, ready to send. None for a buyer who asked not to be
  // contacted, or in a market without a playbook.
  message?: IPublicMessage;
  question?: IPublicQuestion;
  // Someone else opened a message to this buyer and hasn't answered for it.
  openedByOther?: { name: string; at: Date };
}

export interface IOpenRowQuery {
  purpose?: MessagePurpose;
  language?: MessageLanguage;
}
