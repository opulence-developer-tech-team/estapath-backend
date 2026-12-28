import { isLaterFollowUp } from "../buyer/followUp";
import { FollowUpChoice } from "../buyer/enum";
import { MessagePurpose } from "../timeline/enum";
import { SentPurpose } from "../timeline/interface";
import { zonedTime } from "../utils/zonedTime";
import { DAILY_LIMITS } from "./constants";
import { DailyReason, FollowUpWhen } from "./enum";
import { DailyBuyer, IFollowUpDate, IPublicFollowUp, ISuggestedFollowUp } from "./interface";

// What a call or message about each reason is about (15 §6.1).
export const REASON_PURPOSE: Partial<Record<DailyReason, MessagePurpose>> = {
  [DailyReason.InspectionToday]: MessagePurpose.InspectionConfirm,
  [DailyReason.NewBuyer]: MessagePurpose.FirstContact,
  [DailyReason.FollowUpOverdue]: MessagePurpose.FollowUp,
  [DailyReason.InstalmentOverdue]: MessagePurpose.InstalmentOverdue,
  [DailyReason.FollowUpToday]: MessagePurpose.FollowUp,
  [DailyReason.InspectionTomorrow]: MessagePurpose.InspectionReminder,
  [DailyReason.NoNextStep]: MessagePurpose.FollowUp,
};

// The next follow-up code suggests after each (15 §4.2). None after an
// inspection reminder or confirmation: the inspection is the next step.
const SUGGESTED: Partial<Record<SentPurpose, { days: number; nextAction: string }>> = {
  [MessagePurpose.FirstContact]: { days: 1, nextAction: "Check if they replied" },
  [MessagePurpose.FollowUp]: { days: 3, nextAction: "Follow up again" },
  [MessagePurpose.AfterInspection]: { days: 2, nextAction: "Ask what they decided after the inspection" },
  [MessagePurpose.AfterNoShow]: { days: 1, nextAction: "Agree a new inspection day" },
  [MessagePurpose.InstalmentOverdue]: { days: DAILY_LIMITS.restDays, nextAction: "Check if the payment came in" },
  [MessagePurpose.InstalmentDueToday]: { days: DAILY_LIMITS.restDays, nextAction: "Check if the payment came in" },
  [MessagePurpose.InstalmentDueSoon]: { days: DAILY_LIMITS.restDays, nextAction: "Check if the payment came in" },
};

const isSunday = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay() === 0;

/** A day some days on, in the organisation's morning. A Sunday moves to Monday. */
export const followUpDate = (days: number, now: Date, timeZone: string): IFollowUpDate => {
  const day = zonedTime.addCalendarDays(zonedTime.calendarDate(now, timeZone), days);
  const date = isSunday(day) ? zonedTime.addCalendarDays(day, 1) : day;
  return { date, at: zonedTime.localInstant(date, DAILY_LIMITS.followUpHour, 0, 0, timeZone) };
};

export const suggestFollowUp = (purpose: SentPurpose | undefined, now: Date, timeZone: string): ISuggestedFollowUp | null => {
  const suggestion = purpose && SUGGESTED[purpose];
  return suggestion ? { nextAction: suggestion.nextAction, ...followUpDate(suggestion.days, now, timeZone) } : null;
};

/** The follow-up now, the one suggested, which is chosen already, and the other days. */
export const followUpFor = (buyer: Pick<DailyBuyer, "nextAction" | "nextActionAt">, purpose: SentPurpose | undefined, now: Date, timeZone: string): IPublicFollowUp => {
  const suggested = suggestFollowUp(purpose, now, timeZone);
  return {
    current: buyer.nextAction ? { nextAction: buyer.nextAction, nextActionAt: buyer.nextActionAt ?? null } : null,
    chosen: isLaterFollowUp(buyer, now, timeZone) ? FollowUpChoice.Keep : suggested ? FollowUpChoice.Set : FollowUpChoice.None,
    suggested,
    days: [
      { when: FollowUpWhen.Tomorrow, ...followUpDate(1, now, timeZone) },
      { when: FollowUpWhen.InThreeDays, ...followUpDate(3, now, timeZone) },
      { when: FollowUpWhen.NextWeek, ...followUpDate(7, now, timeZone) },
    ],
  };
};
