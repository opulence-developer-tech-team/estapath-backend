import { BuyerStage } from "../buyer/enum";
import { DailyReason } from "./enum";

// The place of each reason on the list (15 §2.1).
export const REASON_RANK: Record<DailyReason, number> = {
  [DailyReason.InspectionToday]: 1,
  [DailyReason.NewBuyer]: 2,
  [DailyReason.FollowUpOverdue]: 3,
  [DailyReason.InstalmentOverdue]: 4,
  [DailyReason.FollowUpToday]: 5,
  [DailyReason.InspectionOutcome]: 6,
  [DailyReason.InspectionTomorrow]: 7,
  [DailyReason.NoNextStep]: 8,
};

// Before a sale: the stages a buyer needs a next step in (15 §2.3). After
// one the ledger follows them.
export const OPEN_STAGES: readonly BuyerStage[] = [
  BuyerStage.Enquiry,
  BuyerStage.Contacted,
  BuyerStage.Qualified,
  BuyerStage.InspectionScheduled,
  BuyerStage.InspectionCompleted,
  BuyerStage.Negotiation,
];

export const DAILY_LIMITS = {
  page: 20,
  noNextStep: 10,
  // A rep's new buyer who was never contacted moves to "No next step" after this.
  newBuyerDays: 14,
  // A debt rests this many calendar days after a reminder (15 §4.3).
  restDays: 3,
  // A follow-up date set for a debt rests it at most this long.
  restDateDays: 14,
  // After this many reminders the main action is a call.
  remindersBeforeCall: 3,
  // A follow-up suggested for a day is due at this hour, organisation time.
  followUpHour: 9,
  // "How did it go?" after a group day is asked on this many days, the day
  // itself the first (17 §B4).
  cameDays: 7,
  // How far back calls and messages are read.
  contactDays: 90,
  // Follow-up moved this many times with no contact: the grey label.
  movesShown: 3,
} as const;
