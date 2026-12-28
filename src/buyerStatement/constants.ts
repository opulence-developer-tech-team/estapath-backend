import { PaymentMethod } from "../payment/enum";
import { InstalmentStanding } from "./enum";

export const STANDING_WORDS: Record<InstalmentStanding, string> = {
  [InstalmentStanding.Paid]: "Paid",
  [InstalmentStanding.PartPaid]: "Part paid",
  [InstalmentStanding.Overdue]: "Overdue",
  [InstalmentStanding.DueThatDay]: "Due this day",
  [InstalmentStanding.NotDueYet]: "Not due yet",
};

export const METHOD_WORDS: Record<PaymentMethod, string> = {
  [PaymentMethod.BankTransfer]: "Bank transfer",
  [PaymentMethod.Cash]: "Cash",
  [PaymentMethod.Pos]: "Card (POS)",
  [PaymentMethod.Cheque]: "Cheque",
  [PaymentMethod.Other]: "Another way",
};

export const NOTHING_TO_SAY = "This buyer had bought and paid nothing by this day, so there is no statement.";
export const ACCOUNT_CHANGED = "This buyer's account has changed since the statement was made. Make it again.";
