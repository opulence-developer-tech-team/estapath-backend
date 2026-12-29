import { BuyerSource, BuyerStage } from "../buyer/enum";
import { ReminderStop } from "../reminder/enum";
import { words } from "../utils/words";
import { zonedTime } from "../utils/zonedTime";
import { DAILY_LIMITS } from "./constants";
import { ContactKind, DailyReason } from "./enum";
import { DailyInspection, IDailyContact, IDailyReason, IDailyRow } from "./interface";

export interface ILineContext {
  now: Date;
  timeZone: string;
  currency: string;
  locale: string;
  units: Map<string, string>;
  estates: Map<string, string>;
}

const SOURCE_WORDS: Record<BuyerSource, string> = {
  [BuyerSource.WhatsApp]: "from WhatsApp",
  [BuyerSource.Facebook]: "from Facebook",
  [BuyerSource.Instagram]: "from Instagram",
  [BuyerSource.TikTok]: "from TikTok",
  [BuyerSource.X]: "from X",
  [BuyerSource.Snapchat]: "from Snapchat",
  [BuyerSource.PhoneCall]: "by phone",
  [BuyerSource.Sms]: "by SMS",
  [BuyerSource.Referral]: "through a referral",
  [BuyerSource.Realtor]: "through a realtor",
  [BuyerSource.WalkIn]: "in person",
  [BuyerSource.Import]: "",
  [BuyerSource.Other]: "",
};

// "today", "yesterday" or "8 Jan".
const relativeDay = (at: Date, context: ILineContext) => {
  const date = zonedTime.calendarDate(at, context.timeZone);
  const ago = zonedTime.daysBetween(date, zonedTime.calendarDate(context.now, context.timeZone));
  return ago === 0 ? "today" : ago === 1 ? "yesterday" : words.dayNear(date, zonedTime.calendarDate(context.now, context.timeZone));
};
const daysAgo = (at: Date, context: ILineContext) => zonedTime.daysBetween(zonedTime.calendarDate(at, context.timeZone), zonedTime.calendarDate(context.now, context.timeZone));

const place = (inspection: DailyInspection, context: ILineContext) =>
  [context.estates.get(String(inspection.estateId)), inspection.unitId && context.units.get(String(inspection.unitId))].filter(Boolean).join(", ");
const withPlace = (text: string, inspection: DailyInspection, context: ILineContext) => {
  const where = place(inspection, context);
  return where ? `${text}, ${where}` : text;
};

const debtLine = (row: IDailyRow, context: ILineContext) => {
  const total = row.debts.reduce((sum, debt) => sum + debt.overdueMinor, 0);
  const since = row.debts.map((debt) => debt.overdueSince).sort()[0];
  const late = zonedTime.daysBetween(since, zonedTime.calendarDate(context.now, context.timeZone));
  const unit = row.debts.length === 1 ? context.units.get(String(row.debts[0].sale.unitId)) : `${row.debts.length} plots`;
  return `${words.money(total, context.currency, context.locale)} overdue since ${words.dayNear(since, zonedTime.calendarDate(context.now, context.timeZone))} (${words.days(late)})${unit ? `, ${unit}` : ""}`;
};

/** The reason in one line, written by code from the records (15 §2.5). */
export const lineFor = (row: IDailyRow, { reason, inspection, hasCame }: IDailyReason, context: ILineContext): string => {
  const { buyer } = row;
  switch (reason) {
    case DailyReason.InspectionToday:
      return withPlace(`Inspection today at ${words.time(inspection!.scheduledAt, context.timeZone)}`, inspection!, context);
    case DailyReason.InspectionTomorrow:
      return withPlace(`Inspection tomorrow at ${words.time(inspection!.scheduledAt, context.timeZone)}`, inspection!, context);
    case DailyReason.InspectionOutcome:
      return `${hasCame ? "Came" : "Inspection was"} on ${words.dayOf(inspection!.scheduledAt, context.now, context.timeZone)}. How did it go?`;
    case DailyReason.NewBuyer: {
      const day = relativeDay(buyer.enquiredAt, context);
      const when = day === "today" ? `today at ${words.time(buyer.enquiredAt, context.timeZone)}` : day === "yesterday" ? day : `on ${day}`;
      const source = SOURCE_WORDS[buyer.source];
      const tail = !buyer.assignedUserId ? "No rep yet" : "Not contacted yet";
      return `${buyer.stage === BuyerStage.Enquiry ? "New buyer" : "Buyer"}, enquired ${when}${source ? ` ${source}` : ""}. ${tail}`;
    }
    case DailyReason.FollowUpOverdue:
      return `Follow-up was due ${words.dayOf(buyer.nextActionAt!, context.now, context.timeZone)} (${words.days(daysAgo(buyer.nextActionAt!, context))} ago)${buyer.nextAction ? `: ${buyer.nextAction}` : ""}`;
    case DailyReason.FollowUpToday:
      return `Follow-up due today${buyer.nextAction ? `: ${buyer.nextAction}` : ""}`;
    case DailyReason.InstalmentOverdue:
      return debtLine(row, context);
    case DailyReason.NoNextStep: {
      if (buyer.nextAction) return `No date set for: ${buyer.nextAction}`;
      // A visit they came to since the last contact is what happened last.
      const { lastCameAt } = row;
      const hasCome = lastCameAt && (!buyer.lastContactAt || lastCameAt > buyer.lastContactAt);
      const at = hasCome ? lastCameAt : (buyer.lastContactAt ?? buyer.enquiredAt);
      const ago = daysAgo(at, context);
      if (hasCome) return `No next step. Came on ${words.dayOf(at, context.now, context.timeZone)}${ago < 2 ? "" : ` (${words.days(ago)} ago)`}`;
      const day = ago < 2 ? relativeDay(at, context) : `${words.dayOf(at, context.now, context.timeZone)} (${words.days(ago)} ago)`;
      return buyer.lastContactAt ? `No next step. Last contact ${day}` : `No next step. Enquired ${day}, not contacted yet`;
    }
  }
};

// The buyer's other reasons, as small labels.
export const labelFor = (row: IDailyRow, { reason, inspection }: IDailyReason, context: ILineContext): string => {
  switch (reason) {
    case DailyReason.InstalmentOverdue:
      return `${words.money(row.debts.reduce((sum, debt) => sum + debt.overdueMinor, 0), context.currency, context.locale)} overdue`;
    case DailyReason.FollowUpOverdue:
      return "Follow-up overdue";
    case DailyReason.FollowUpToday:
      return "Follow-up today";
    case DailyReason.NewBuyer:
      return "New buyer";
    case DailyReason.InspectionOutcome:
      return "Inspection to record";
    case DailyReason.InspectionToday:
      return `Inspection today at ${words.time(inspection!.scheduledAt, context.timeZone)}`;
    case DailyReason.InspectionTomorrow:
      return "Inspection tomorrow";
    case DailyReason.NoNextStep:
      return "No next step";
  }
};

/** What stands in the way, or happened last. One at most: the first that holds. */
export const noteFor = (row: IDailyRow, context: ILineContext): string | undefined => {
  if (row.reasons[0].reason === DailyReason.InstalmentOverdue && !row.buyer.optedOut) {
    const paused = row.debts.find((debt) => debt.eligibility.stop === ReminderStop.Paused)?.eligibility;
    if (paused) return `Paused until ${words.dayOf(paused.pausedUntil!, context.now, context.timeZone)}${paused.pauseReason ? `: ${paused.pauseReason}` : ""}`;
    if (row.debts.some((debt) => debt.eligibility.stop === ReminderStop.RemindersOff)) return "Reminders are off for this buyer";
    const pending = row.debts.reduce((sum, debt) => sum + debt.pendingMinor, 0);
    if (pending > 0) return `${words.money(pending, context.currency, context.locale)} is waiting to be checked`;
    if (row.remindersSent >= DAILY_LIMITS.remindersBeforeCall) return `${row.remindersSent} reminders sent, no payment yet`;
  }
  if (row.missedCallAt) {
    const day = relativeDay(row.missedCallAt, context);
    return `Called ${day === "today" ? `at ${words.time(row.missedCallAt, context.timeZone)}` : day}, no answer`;
  }
  return undefined;
};

/** "Ada called at 10:12 am": why an opened row has gone (15 §4.5). */
export const happenedLine = (contact: IDailyContact, names: Map<string, string>, timeZone: string) => {
  const who = names.get(String(contact.byUserId)) || "Someone";
  return `${who} ${contact.kind === ContactKind.Message ? "sent a message" : "called"} at ${words.time(contact.at, timeZone)}`;
};
