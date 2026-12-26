import { Types } from "mongoose";
import { IBuyer } from "../buyer/interface";
import { BuyerStage } from "../buyer/enum";
import { IInspection } from "../inspection/interface";
import { ISale } from "../sale/interface";
import { IReminderEligibility } from "../reminder/interface";
import { IOverdueRow } from "../collections/overdue";
import { MessagePurpose } from "../timeline/enum";
import { ContactKind, DailyAction, DailyReason } from "./enum";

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
  | "hasSale"
  | "paymentReminders"
  | "paymentRemindersPausedUntil"
  | "pauseReason"
  | "importBatchId"
>;

export type DailyInspection = Pick<IInspection, "_id" | "buyerId" | "estateId" | "unitId" | "scheduledAt">;

// An overdue sale that pending money doesn't cover, with what a reminder may say.
export interface IDailyDebt extends IOverdueRow {
  sale: Pick<ISale, "_id" | "buyerId" | "unitId" | "estateId">;
  // The oldest instalment still owed: reminders are counted against it.
  oldestInstalmentId: Types.ObjectId;
  eligibility: IReminderEligibility;
}

export interface IDailyContact {
  buyerId: Types.ObjectId;
  kind: ContactKind;
  at: Date;
  purpose?: MessagePurpose;
  instalmentIds?: Types.ObjectId[];
  inspectionId?: Types.ObjectId;
}

export interface IDailyFacts {
  buyer: DailyBuyer;
  // Still scheduled, whatever their day.
  inspections: DailyInspection[];
  debts: IDailyDebt[];
  contacts: IDailyContact[];
}

// One reason a buyer has, with its order inside the same reason.
export interface IDailyReason {
  reason: DailyReason;
  order: [number, number];
  inspection?: DailyInspection;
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
