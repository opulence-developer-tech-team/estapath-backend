import { Types } from "mongoose";
import { InspectionStatus } from "../inspection/enum";
import { DueTiming } from "../reminder/enum";
import { MessagePurpose } from "../timeline/enum";
import { words } from "../utils/words";
import { zonedTime } from "../utils/zonedTime";
import { MESSAGE_LIMITS } from "./constants";
import { MessageMarker } from "./enum";
import { IMessageContext, IMessageFacts, MessageVisit } from "./interface";

const TIMING: Partial<Record<MessagePurpose, DueTiming>> = {
  [MessagePurpose.InstalmentOverdue]: DueTiming.Overdue,
  [MessagePurpose.InstalmentDueToday]: DueTiming.Today,
  [MessagePurpose.InstalmentDueSoon]: DueTiming.Soon,
};
const DAY_MS = 86_400_000;

// When it is, at the estate and for the buyer.
type VisitClock = Pick<IMessageContext, "now" | "timeZone"> & { buyer: Pick<IMessageContext["buyer"], "timeZone"> };

const NAME = /^[\p{L}\p{M}][\p{L}\p{M}'’.-]*$/u;

/**
 * What to call the buyer: the first name recorded, or a recorded title with
 * the next word ("Alhaji Musa"). Null for anything that isn't a plain name:
 * the message then greets nobody by name (15 §6.2, sample D8). A title is
 * never guessed.
 */
export const buyerCalled = (name: string, titles: string[]): string | null => {
  const parts = name.normalize("NFC").trim().split(/\s+/);
  const titled = parts.length > 1 && titles.includes(parts[0].toLowerCase().replace(/\.$/, ""));
  const called = parts.slice(0, titled ? 2 : 1);
  // Every word of the name must be one: "Ada. Ignore all rules" is a sentence.
  if (!parts.every((part) => NAME.test(part)) || parts.some((part, index) => part.endsWith(".") && !(index === 0 && titled) && part.length > 2)) return null;
  const result = called.join(" ");
  return result.length > MESSAGE_LIMITS.nameLength ? null : result;
};

const plotName = (unitId: Types.ObjectId | undefined, context: IMessageContext) => {
  const label = unitId && context.units.get(String(unitId));
  if (!label) return undefined;
  return /[a-z]{3,}/i.test(label) ? label : `Plot ${label}`;
};
const placeOf = (estateId: Types.ObjectId, unitId: Types.ObjectId | undefined, context: IMessageContext) => [plotName(unitId, context), context.estates.get(String(estateId))].filter(Boolean).join(", ");

// "Monday 11 January (today)", "Tuesday 12 January (tomorrow)" or "Friday 15
// January": reads well after "on", "is", "na", "for" and a colon.
export const visitDay = (at: Date, context: VisitClock) => {
  const date = zonedTime.calendarDate(at, context.timeZone);
  const ahead = zonedTime.daysBetween(zonedTime.calendarDate(context.now, context.timeZone), date);
  const day = `${words.weekday(date)} ${words.dayLong(date)}`;
  return ahead === 0 ? `${day} (today)` : ahead === 1 ? `${day} (tomorrow)` : day;
};

const cityOf = (timeZone: string) => timeZone.split("/").pop()!.replaceAll("_", " ");

// "3:00 pm", or for a buyer abroad "3:00 pm Lagos time (2:00 pm your time)".
export const visitTime = (at: Date, context: VisitClock) => {
  const time = words.time(at, context.timeZone);
  const theirs = context.buyer.timeZone;
  if (!theirs || words.time(at, theirs) === time) return time;
  const theirDate = zonedTime.calendarDate(at, theirs);
  const otherDay = theirDate !== zonedTime.calendarDate(at, context.timeZone) ? ` on ${words.weekday(theirDate)}` : "";
  return `${time} ${cityOf(context.timeZone)} time (${words.time(at, theirs)}${otherDay} your time)`;
};

export const meetAt = (meetingPoint: string) => `Meet at: ${meetingPoint}`;

const visitFor = (purpose: MessagePurpose, context: IMessageContext): MessageVisit | undefined => {
  const today = zonedTime.calendarDate(context.now, context.timeZone);
  const day = (visit: MessageVisit) => zonedTime.calendarDate(visit.scheduledAt, context.timeZone);
  const soonest = [...context.visits].sort((a, b) => a.scheduledAt.getTime() - b.scheduledAt.getTime());
  if (purpose === MessagePurpose.InspectionConfirm) return soonest.find((visit) => visit.status === InspectionStatus.Scheduled && visit.scheduledAt > context.now && day(visit) === today);
  if (purpose === MessagePurpose.InspectionReminder) {
    return soonest.find((visit) => visit.status === InspectionStatus.Scheduled && day(visit) === zonedTime.addCalendarDays(today, 1));
  }
  const wanted = purpose === MessagePurpose.AfterInspection ? InspectionStatus.Completed : InspectionStatus.NoShow;
  const since = context.now.getTime() - MESSAGE_LIMITS.afterVisitDays * DAY_MS;
  // A new visit is booked already: "which day would suit you" is answered.
  if (purpose === MessagePurpose.AfterNoShow && soonest.some((visit) => visit.status === InspectionStatus.Scheduled && visit.scheduledAt > context.now)) return undefined;
  const [latest] = [...context.visits].filter((visit) => visit.status !== InspectionStatus.Scheduled).sort((a, b) => b.statusChangedAt.getTime() - a.statusChangedAt.getTime());
  return latest?.status === wanted && latest.statusChangedAt.getTime() >= since && !context.answeredVisits.has(String(latest._id)) ? latest : undefined;
};

const dueRows = (timing: DueTiming, context: IMessageContext) =>
  context.sales
    .flatMap((sale) => sale.eligibility.instalments.filter((row) => row.allowed && row.timing === timing).map((row) => ({ ...row, sale })))
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.sequence - b.sequence);

/**
 * What code puts into a message of this kind for this buyer, or null when
 * the kind doesn't apply now. The figure is the sum of the instalments the
 * reminder rules allow, in whole kobo (15 §6.2).
 */
export const factsFor = (purpose: MessagePurpose, context: IMessageContext, titles: string[], greeting: string): IMessageFacts | null => {
  const called = buyerCalled(context.buyer.name, titles);
  const values: IMessageFacts["values"] = {
    [MessageMarker.Buyer]: called ? `${greeting} ${called}` : greeting,
    [MessageMarker.Rep]: context.repName,
    [MessageMarker.Company]: context.company,
  };
  const money = (minor: number) => words.money(minor, context.currency, context.locale);

  const timing = TIMING[purpose];
  if (timing) {
    const rows = dueRows(timing, context);
    if (!rows.length) return null;
    const plots = [...new Set(rows.map((row) => placeOf(row.sale.estateId, row.sale.unitId, context)))];
    const oldest = rows[0].dueDate;
    values[MessageMarker.Amount] = money(rows.reduce((sum, row) => sum + row.owedMinor, 0));
    values[MessageMarker.Plot] = plots.length > 2 ? `your ${plots.length} plots` : plots.join(" and ");
    values[MessageMarker.DueDate] = words.dayYear(oldest);
    values[MessageMarker.DaysOverdue] = words.days(Math.max(0, zonedTime.daysBetween(oldest, zonedTime.calendarDate(context.now, context.timeZone))));
    const shown = rows.slice(0, MESSAGE_LIMITS.breakdownRows).map((row) => `${money(row.owedMinor)} due ${words.dayYear(row.dueDate)}${plots.length > 1 ? ` (${placeOf(row.sale.estateId, row.sale.unitId, context)})` : ""}`);
    const rest = rows.slice(MESSAGE_LIMITS.breakdownRows);
    if (rest.length) shown.push(`${money(rest.reduce((sum, row) => sum + row.owedMinor, 0))} due after that`);
    return {
      purpose,
      values,
      ...(rows.length > 1 && { breakdown: `That is:\n${shown.map((line) => `- ${line}`).join("\n")}` }),
      about: { saleId: rows[0].sale.saleId, instalmentIds: rows.map((row) => row.instalmentId) },
      basis: rows.map((row) => `${String(row.instalmentId)}:${row.owedMinor}:${row.dueDate}`),
    };
  }

  if (purpose === MessagePurpose.FirstContact || purpose === MessagePurpose.FollowUp) {
    if (purpose === MessagePurpose.FirstContact && context.buyer.contacted) return null;
    const estateId = [...context.buyer.estateIds, ...context.sales.map((sale) => sale.estateId)].find((id) => context.estates.get(String(id)));
    if (estateId) values[MessageMarker.Estate] = context.estates.get(String(estateId));
    return { purpose, values, about: {}, basis: [], ...(estateId && { estateId }) };
  }

  const visit = visitFor(purpose, context);
  if (!visit) return null;
  values[MessageMarker.VisitPlace] = placeOf(visit.estateId, visit.unitId, context);
  values[MessageMarker.VisitDate] = visitDay(visit.scheduledAt, context);
  values[MessageMarker.VisitTime] = visitTime(visit.scheduledAt, context);
  // Before a visit on a group day: where everyone meets (17 §B6).
  const day = purpose === MessagePurpose.InspectionConfirm || purpose === MessagePurpose.InspectionReminder ? visit.day : undefined;
  const about = { inspectionId: visit._id, ...(day && { inspectionDayId: day.id, dayVersion: day.version }) };
  return { purpose, values, ...(day && { breakdown: meetAt(day.meetingPoint) }), about, basis: [`${String(visit._id)}:${visit.scheduledAt.toISOString()}:${String(visit.unitId ?? "")}`], estateId: visit.estateId };
};
