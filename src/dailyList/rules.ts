import { BuyerStage, PreferredChannel } from "../buyer/enum";
import { contactGate } from "../buyer/contactGate";
import { isOverdueFollowUp } from "../buyer/followUp";
import { MessagePurpose } from "../timeline/enum";
import { DueTiming, ReminderStop } from "../reminder/enum";
import { zonedTime } from "../utils/zonedTime";
import { DAILY_LIMITS, OPEN_STAGES, REASON_RANK } from "./constants";
import { ContactKind, DailyAction, DailyReason } from "./enum";
import { DailyBuyer, DailyPosition, IDailyContact, IDailyDebt, IDailyFacts, IDailyListResult, IDailyReason, IDailyRow } from "./interface";

interface IDay {
  now: Date;
  timeZone: string;
  today: string;
  tomorrow: string;
}

const isOpenStage = (buyer: DailyBuyer) => OPEN_STAGES.includes(buyer.stage);
// By their own record alone; a visit ahead is a next step too (15 §2.3).
export const mayNeedNextStep = (buyer: DailyBuyer) => Boolean(buyer.assignedUserId) && isOpenStage(buyer) && !buyer.nextActionAt && !buyer.optedOut;
const dateNumber = (date: string) => Number(date.replaceAll("-", ""));
const reached = (contact: IDailyContact) => contact.kind !== ContactKind.MissedCall;

// Which debts the buyer has that the list should show today (15 §4.3). The
// debt stays overdue in Collections; only the row rests.
export const debtRests = (buyer: DailyBuyer, debts: IDailyDebt[], contacts: IDailyContact[], day: IDay) => {
  const dateOf = (at: Date) => zonedTime.calendarDate(at, day.timeZone);
  // Three calendar days after a reminder, or an answered call about it.
  const reminded = contacts.some(
    (contact) =>
      reached(contact) &&
      contact.purpose === MessagePurpose.InstalmentOverdue &&
      zonedTime.addCalendarDays(dateOf(contact.at), DAILY_LIMITS.restDays) > day.today
  );
  if (reminded) return true;
  // Or until the date a person set for it: only one set since the debt
  // became overdue, and for at most 14 days.
  if (!buyer.nextActionAt || !buyer.nextActionSetAt) return false;
  const since = debts.reduce((oldest, debt) => (debt.overdueSince < oldest ? debt.overdueSince : oldest), debts[0].overdueSince);
  const setOn = dateOf(buyer.nextActionSetAt);
  return setOn > since && dateOf(buyer.nextActionAt) > day.today && zonedTime.addCalendarDays(setOn, DAILY_LIMITS.restDateDays) > day.today;
};

const debtReason = (debts: IDailyDebt[]): IDailyReason => {
  const since = debts.reduce((oldest, debt) => (debt.overdueSince < oldest ? debt.overdueSince : oldest), debts[0].overdueSince);
  return { reason: DailyReason.InstalmentOverdue, order: [dateNumber(since), -debts.reduce((sum, debt) => sum + debt.overdueMinor, 0)] };
};

const isNewBuyer = (buyer: DailyBuyer, day: IDay) => {
  if (buyer.importBatchId || buyer.optedOut || !isOpenStage(buyer)) return false;
  // Nobody has them yet: here until a rep is given (15 §3.1).
  if (!buyer.assignedUserId) return true;
  if (buyer.stage !== BuyerStage.Enquiry || buyer.lastContactAt || buyer.nextAction || buyer.nextActionAt) return false;
  const enquired = zonedTime.calendarDate(buyer.enquiredAt, day.timeZone);
  return zonedTime.addCalendarDays(enquired, DAILY_LIMITS.newBuyerDays) > day.today;
};

// Every reason this buyer has today, most urgent first, and whether a visit
// later today is waiting with nothing left to do before it.
const reasonsFor = ({ buyer, inspections, came = [], debts, contacts }: IDailyFacts, day: IDay) => {
  const dateOf = (at: Date) => zonedTime.calendarDate(at, day.timeZone);
  const contactedToday = contacts.some((contact) => reached(contact) && dateOf(contact.at) === day.today);
  const calledToday = contacts.some((contact) => contact.kind === ContactKind.AnsweredCall && dateOf(contact.at) === day.today);
  const reasons: IDailyReason[] = [];
  let waiting: IDailyReason | undefined;
  let visitAhead = false;

  for (const inspection of inspections) {
    const date = dateOf(inspection.scheduledAt);
    const order: [number, number] = [inspection.scheduledAt.getTime(), 0];
    if (date === day.today) {
      const row = { reason: DailyReason.InspectionToday, order, inspection };
      visitAhead = visitAhead || inspection.scheduledAt > day.now;
      if (contactedToday && inspection.scheduledAt > day.now) waiting = waiting && waiting.order[0] <= order[0] ? waiting : row;
      else reasons.push(row);
    } else if (date < day.today) {
      reasons.push({ reason: DailyReason.InspectionOutcome, order, inspection });
    } else {
      visitAhead = true;
      if (date !== day.tomorrow) continue;
      const reminded = contacts.some((contact) => contact.purpose === MessagePurpose.InspectionReminder && String(contact.inspectionId) === String(inspection._id));
      if (!reminded && !calledToday) reasons.push({ reason: DailyReason.InspectionTomorrow, order, inspection });
    }
  }

  for (const inspection of came) {
    if (zonedTime.addCalendarDays(dateOf(inspection.scheduledAt), DAILY_LIMITS.cameDays) > day.today) reasons.push({ reason: DailyReason.InspectionOutcome, order: [inspection.scheduledAt.getTime(), 0], inspection, hasCame: true });
  }

  if (isNewBuyer(buyer, day)) reasons.push({ reason: DailyReason.NewBuyer, order: [buyer.enquiredAt.getTime(), 0] });

  if (buyer.nextActionAt && buyer.stage !== BuyerStage.Lost) {
    const order: [number, number] = [buyer.nextActionAt.getTime(), 0];
    if (isOverdueFollowUp(buyer, day.now, day.timeZone)) reasons.push({ reason: DailyReason.FollowUpOverdue, order });
    else if (dateOf(buyer.nextActionAt) === day.today) reasons.push({ reason: DailyReason.FollowUpToday, order });
  }

  // With no rep, all their debts are one line on the Owner's list (15 §3.1).
  if (debts.length && buyer.assignedUserId && !debtRests(buyer, debts, contacts, day)) reasons.push(debtReason(debts));

  reasons.sort((a, b) => REASON_RANK[a.reason] - REASON_RANK[b.reason] || a.order[0] - b.order[0] || a.order[1] - b.order[1]);
  return { reasons, waiting, visitAhead };
};

const debtAction = (buyer: DailyBuyer, debts: IDailyDebt[], remindersSent: number): DailyAction => {
  const stops = debts.map((debt) => debt.eligibility.stop);
  if (stops.some((stop) => stop === ReminderStop.RemindersOff)) return DailyAction.TurnOnReminders;
  if (stops.some((stop) => stop === ReminderStop.Paused)) return DailyAction.ChooseDate;
  if (!debts.some((debt) => debt.eligibility.instalments.some((row) => row.allowed && row.timing === DueTiming.Overdue))) return DailyAction.CheckPayment;
  if (remindersSent >= DAILY_LIMITS.remindersBeforeCall || buyer.preferredChannel === PreferredChannel.Call) return DailyAction.Call;
  return DailyAction.SendMessage;
};

// A message or a call, as their number allows: none, or a landline (15 §7.4).
const reachBy = (buyer: DailyBuyer, action: DailyAction.SendMessage | DailyAction.Call): DailyAction => {
  const gate = contactGate(buyer);
  if (gate.stop) return DailyAction.AddPhone;
  return gate.canMessage ? action : DailyAction.Call;
};

// The row's one main action (15 §4.1, §5.2).
export const actionFor = (buyer: DailyBuyer, first: IDailyReason, debts: IDailyDebt[], remindersSent: number, now: Date): DailyAction => {
  const { reason, inspection } = first;
  if (reason === DailyReason.InspectionOutcome) return DailyAction.RecordOutcome;
  if (reason === DailyReason.InspectionToday && inspection && inspection.scheduledAt <= now) return DailyAction.RecordOutcome;
  if (reason === DailyReason.NoNextStep) return DailyAction.SetNextStep;
  if (buyer.optedOut) {
    return reason === DailyReason.InspectionToday || reason === DailyReason.InspectionTomorrow ? DailyAction.OpenInspection : DailyAction.ChooseDate;
  }
  if (reason === DailyReason.NewBuyer && !buyer.assignedUserId) return DailyAction.GiveToRep;
  if (reason === DailyReason.InstalmentOverdue) {
    const action = debtAction(buyer, debts, remindersSent);
    return action === DailyAction.SendMessage || action === DailyAction.Call ? reachBy(buyer, action) : action;
  }
  return reachBy(buyer, buyer.preferredChannel === PreferredChannel.Call ? DailyAction.Call : DailyAction.SendMessage);
};

const lastMissedCall = (contacts: IDailyContact[]) => {
  const newest = contacts.reduce<IDailyContact | undefined>((last, contact) => (!last || contact.at > last.at ? contact : last), undefined);
  return newest?.kind === ContactKind.MissedCall ? newest.at : undefined;
};

const comparePositions = (a: DailyPosition, b: DailyPosition) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2] || (a[3] < b[3] ? -1 : a[3] > b[3] ? 1 : 0);

/**
 * The daily list, worked out from facts already read (15 §2). Pure: no
 * database, no clock of its own. Nothing is stored; a row is here because of
 * what the records say now, and goes only when they change.
 */
export const buildDailyList = (facts: IDailyFacts[], now: Date, timeZone: string): IDailyListResult => {
  const today = zonedTime.calendarDate(now, timeZone);
  const day: IDay = { now, timeZone, today, tomorrow: zonedTime.addCalendarDays(today, 1) };
  const result: IDailyListResult = { rows: [], laterToday: [], noNextStep: [] };

  for (const fact of facts) {
    const { buyer, debts, contacts } = fact;
    const { reasons, waiting, visitAhead } = reasonsFor(fact, day);
    const shownDebts = reasons.some(({ reason }) => reason === DailyReason.InstalmentOverdue) ? debts : [];
    const oldest = new Set(debts.map((debt) => String(debt.oldestInstalmentId)));
    const remindersSent = contacts.filter(
      (contact) => contact.kind === ContactKind.Message && contact.purpose === MessagePurpose.InstalmentOverdue && contact.instalmentIds?.some((id) => oldest.has(String(id)))
    ).length;
    const rowOf = (list: IDailyReason[]): IDailyRow => ({
      buyer,
      reasons: list,
      position: [REASON_RANK[list[0].reason], ...list[0].order, String(buyer._id)],
      action: actionFor(buyer, list[0], shownDebts, remindersSent, now),
      debts: shownDebts,
      remindersSent,
      missedCallAt: lastMissedCall(contacts),
      lastCameAt: fact.lastCameAt,
    });
    if (reasons.length) result.rows.push(rowOf(reasons));
    else if (waiting) result.laterToday.push(rowOf([waiting]));
    else if (mayNeedNextStep(buyer) && !visitAhead) {
      // Longest since the last contact, or since they enquired.
      result.noNextStep.push(rowOf([{ reason: DailyReason.NoNextStep, order: [(buyer.lastContactAt ?? buyer.enquiredAt).getTime(), 0] }]));
    }
  }
  for (const list of Object.values(result) as IDailyRow[][]) list.sort((a, b) => comparePositions(a.position, b.position));
  return result;
};

// A page starts after a position, not after a number of rows: clearing rows
// while paging never skips or repeats a buyer (15 §2.6).
export const dailyCursor = {
  pattern: /^\d_-?\d{1,16}_-?\d{1,16}_[a-f0-9]{24}$/,
  encode: (position: DailyPosition) => position.join("_"),
  after(rows: IDailyRow[], cursor?: string) {
    if (!cursor) return rows;
    const [rank, first, second, id] = cursor.split("_");
    const from: DailyPosition = [Number(rank), Number(first), Number(second), id];
    return rows.filter((row) => comparePositions(row.position, from) > 0);
  },
};
