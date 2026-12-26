import { Types } from "mongoose";
import { IBuyer } from "../buyer/interface";
import { ISaleAccount } from "../saleAccount/interface";
import { DueTiming, ReminderStop } from "./enum";

export type ReminderBuyer = Pick<IBuyer, "optedOut" | "hasSale" | "paymentReminders" | "paymentRemindersPausedUntil" | "pauseReason">;
export type ReminderAccount = Pick<ISaleAccount, "saleId" | "instalments" | "isActive" | "isFullyPaid">;

// Money waiting to be checked on the sale: the instalments it names, or none.
export interface IPendingMoney {
  amountMinor: number;
  expectedInstalmentIds: Types.ObjectId[];
}

export interface IReminderInput {
  buyer: ReminderBuyer;
  // The buyer's sale account; none when they have no sale.
  account?: ReminderAccount;
  pending: IPendingMoney[];
  now: Date;
  timeZone: string;
}

export interface IReminderInstalment {
  instalmentId: Types.ObjectId;
  sequence: number;
  dueDate: string;
  owedMinor: number;
  timing: DueTiming;
  allowed: boolean;
  stop?: ReminderStop.PaymentBeingChecked;
}

export interface IReminderEligibility {
  // Set when nothing on this sale may be reminded about.
  stop?: Exclude<ReminderStop, ReminderStop.PaymentBeingChecked>;
  pausedUntil?: Date;
  pauseReason?: string;
  // Still owed and due within the next days, or overdue; oldest first.
  instalments: IReminderInstalment[];
}
