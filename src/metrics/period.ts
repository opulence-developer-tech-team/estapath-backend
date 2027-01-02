import { AppError } from "../utils/error";
import { zonedTime } from "../utils/zonedTime";
import { METRIC_LIMITS } from "./constants";
import { ComparisonKind } from "./enum";
import { IComparisonDates, IRange } from "./interface";

const pad = (value: number) => String(value).padStart(2, "0");
const lastDay = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate();
const split = (date: string) => date.split("-").map(Number) as [number, number, number];

export const isRealDate = (date: string) => {
  const [year, month, day] = split(date);
  return month >= 1 && month <= 12 && day >= 1 && day <= lastDay(year, month);
};

// The first and last day of the month a number of months away.
export const monthOf = (date: string, add = 0) => {
  const [year, month] = split(date);
  const at = new Date(Date.UTC(year, month - 1 + add, 1));
  const [y, m] = [at.getUTCFullYear(), at.getUTCMonth() + 1];
  return { from: `${y}-${pad(m)}-01`, to: `${y}-${pad(m)}-${pad(lastDay(y, m))}` };
};

export const isWholeMonth = (from: string, to: string) => {
  const month = monthOf(from);
  return month.from === from && month.to === to;
};

export const rangeOf = (from: string, to: string, timeZone: string): IRange => ({
  from,
  to,
  start: zonedTime.startOfDate(from, timeZone),
  end: zonedTime.startOfDate(zonedTime.addCalendarDays(to, 1), timeZone),
});

export const inRange = (fact: { at?: Date; date?: string }, range: IRange) =>
  fact.date !== undefined ? fact.date >= range.from && fact.date <= range.to : Boolean(fact.at && fact.at.getTime() >= range.start.getTime() && fact.at.getTime() < range.end.getTime());

// Which of these periods a record's moment falls in, for the database to
// group by: the same first and last instants as inRange.
export const rangeIndex = (field: string, ranges: IRange[]) =>
  ranges.length === 1 ? { $literal: 0 } : { $switch: { branches: ranges.map((range, index) => ({ case: { $and: [{ $gte: [field, range.start] }, { $lt: [field, range.end] }] }, then: { $literal: index } })) } };

// This month so far, when no dates are chosen. A future date is refused.
export const chosenDates = (query: { from?: string; to?: string }, today: string) => {
  const from = query.from ?? monthOf(query.to ?? today).from;
  const to = query.to ?? today;
  if (from < METRIC_LIMITS.earliest) throw new AppError(400, "The first day can't be before 1 January 2000.");
  if (to > today || from > today) throw new AppError(400, "Choose dates up to today.");
  if (from > to) throw new AppError(400, "The first day can't be after the last.");
  return { from, to };
};

/**
 * The earlier period a chosen one is read against (16 §3):
 *   a whole month: the month before;
 *   this month so far: the same days of last month (its last day if shorter);
 *   this year so far: the same days of last year;
 *   anything else: the same number of days just before.
 */
export const comparisonFor = (from: string, to: string, today: string): IComparisonDates => {
  if (isWholeMonth(from, to)) return { kind: ComparisonKind.MonthBefore, ...monthOf(from, -1) };

  const [year, month, day] = split(to);
  if (to === today && from === monthOf(to).from) {
    const before = monthOf(from, -1);
    const sameDay = `${before.to.slice(0, 8)}${pad(day)}`;
    return { kind: ComparisonKind.SameDaysLastMonth, from: before.from, to: sameDay < before.to ? sameDay : before.to };
  }
  if (to === today && from === `${year}-01-01`) {
    return { kind: ComparisonKind.SameDaysLastYear, from: `${year - 1}-01-01`, to: `${year - 1}-${pad(month)}-${pad(Math.min(day, lastDay(year - 1, month)))}` };
  }
  const days = zonedTime.daysBetween(from, to) + 1;
  return { kind: ComparisonKind.DaysBefore, from: zonedTime.addCalendarDays(from, -days), to: zonedTime.addCalendarDays(from, -1) };
};
