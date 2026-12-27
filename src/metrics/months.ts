import { MetricKey } from "./enum";
import { belongsTo, factsIn, Whose } from "./figures";
import { IFact, IMonthFigure, IRange } from "./interface";
import { monthOf, rangeOf } from "./period";

// The two charts (16 §11.2): one figure, month by month, up to today.
export const CHART_MONTHS = 6;

/**
 * The last six months, oldest first; the one that isn't over stops today. A
 * month the company wasn't here for from its first day is left out: a low bar
 * would read as a bad month (16 §9.1, the rule for a typed month). `since`:
 * the day the company started.
 */
export const chartMonths = (today: string, since: string, timeZone: string): IRange[] =>
  Array.from({ length: CHART_MONTHS }, (_, index) => monthOf(today, index + 1 - CHART_MONTHS))
    .filter((month) => month.to >= today || month.from >= since)
    .map((month) => rangeOf(month.from, month.to < today ? month.to : today, timeZone));

export const byMonth = (facts: IFact[], metric: MetricKey, whose: Whose, months: IRange[], measure: (facts: IFact[]) => number): IMonthFigure[] => {
  const theirs = facts.filter(belongsTo(whose));
  return months.map(({ from, to }, index) => ({ from, to, value: measure(factsIn(theirs, metric, months[index])), ...(to < monthOf(from).to && { isSoFar: true as const }) }));
};
