import { Types } from "mongoose";
import { BuyerStage } from "../buyer/enum";
import { words } from "../utils/words";
import { zonedTime } from "../utils/zonedTime";
import { BriefLine, ContactKind } from "./enum";
import { IBriefLine, IDailyFacts, IOpenBuyer } from "./interface";
import { ILineContext } from "./lines";

const CONTACT_WORDS: Record<ContactKind, string> = {
  [ContactKind.Message]: "message sent",
  [ContactKind.AnsweredCall]: "call answered",
  [ContactKind.MissedCall]: "call not answered",
};

const dayWords = (at: Date, context: ILineContext) => {
  const date = zonedTime.calendarDate(at, context.timeZone);
  const ahead = zonedTime.daysBetween(zonedTime.calendarDate(context.now, context.timeZone), date);
  return ahead === 0 ? "Today" : ahead === 1 ? "Tomorrow" : words.dayNear(date, zonedTime.calendarDate(context.now, context.timeZone));
};

export const lastReached = (facts: IDailyFacts) =>
  facts.contacts.filter((contact) => contact.kind !== ContactKind.MissedCall).sort((a, b) => b.at.getTime() - a.at.getTime())[0];

/**
 * What to know before a call or a visit (15 §9). Code, from what the row
 * already read: no AI call. A line with nothing to say is left out.
 */
export const briefFor = (buyer: IOpenBuyer, facts: IDailyFacts, names: Map<string, string>, context: ILineContext): IBriefLine[] => {
  const money = (minor: number) => words.money(minor, context.currency, context.locale);
  const day = (at: Date) => words.dayOf(at, context.now, context.timeZone);
  const lines: IBriefLine[] = [];
  const add = (line: BriefLine, text: string | undefined) => text && lines.push({ line, text });

  const { budgetMinMinor: low, budgetMaxMinor: high } = buyer;
  if (low !== undefined && high !== undefined && low !== high) add(BriefLine.Budget, `${money(low)} to ${money(high)}`);
  else if (high !== undefined) add(BriefLine.Budget, low === undefined ? `Up to ${money(high)}` : money(high));
  else if (low !== undefined) add(BriefLine.Budget, `From ${money(low)}`);

  const place = (estateId: Types.ObjectId, unitId?: Types.ObjectId) => [context.estates.get(String(estateId)), unitId && context.units.get(String(unitId))].filter(Boolean).join(", ");
  add(BriefLine.InterestedIn, (buyer.interests?.estateIds ?? []).map((id) => context.estates.get(String(id))).filter(Boolean).join(", "));

  const last = lastReached(facts);
  if (buyer.lastContactAt) add(BriefLine.LastContact, last && last.at.getTime() === buyer.lastContactAt.getTime() ? `${day(last.at)}, ${CONTACT_WORDS[last.kind]}` : day(buyer.lastContactAt));
  else if (buyer.stage === BuyerStage.Enquiry) add(BriefLine.LastContact, "Not contacted yet");

  const today = zonedTime.calendarDate(context.now, context.timeZone);
  const visit = facts.inspections.filter((inspection) => zonedTime.calendarDate(inspection.scheduledAt, context.timeZone) >= today).sort((a, b) => a.scheduledAt.getTime() - b.scheduledAt.getTime())[0];
  if (visit) add(BriefLine.NextInspection, [`${dayWords(visit.scheduledAt, context)} ${words.time(visit.scheduledAt, context.timeZone)}`, place(visit.estateId, visit.unitId)].filter(Boolean).join(", "));

  if (facts.debts.length) {
    const overdue = facts.debts.reduce((sum, debt) => sum + debt.overdueMinor, 0);
    const left = facts.debts.reduce((sum, debt) => sum + debt.leftMinor, 0);
    const since = facts.debts.map((debt) => debt.overdueSince).sort()[0];
    add(BriefLine.Overdue, `${money(overdue)} since ${words.dayNear(since, zonedTime.calendarDate(context.now, context.timeZone))} (${money(left)} left to pay)`);
  }

  const summary = buyer.aiSummary;
  if (summary) {
    const read = summary.readFrom && summary.readTo ? ` of ${day(summary.readFrom)} to ${words.dayYear(zonedTime.calendarDate(summary.readTo, context.timeZone))}` : "";
    const keptBy = names.get(String(summary.keptBy));
    lines.push({ line: BriefLine.Summary, text: summary.text, source: `By Estapath AI from the chat${read}${keptBy ? `, kept by ${keptBy}` : ""}` });
  }
  return lines;
};
