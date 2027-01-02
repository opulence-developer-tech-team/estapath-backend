import { METRIC_LIMITS } from "./constants";
import { MetricKey, RateStep } from "./enum";
import { IFact, IFigure, IRange, IRate } from "./interface";
import { inRange } from "./period";

// Whose facts: everyone's, one person's, or those with no rep.
export const EVERYONE = Symbol("everyone");
export type Whose = typeof EVERYONE | string | undefined;

export const belongsTo = (whose: Whose) => (fact: IFact) => whose === EVERYONE || fact.repId === whose;

export const factsIn = (facts: IFact[], metric: MetricKey, range: IRange) => facts.filter((fact) => fact.metric === metric && inRange(fact, range));

// How many: a fact may stand for several.
export const size = (facts: IFact[]) => facts.reduce((sum, fact) => sum + (fact.count ?? 1), 0);

export const total = (facts: IFact[]) => facts.reduce((sum, fact) => sum + (fact.amountMinor ?? 0), 0);

export const figure = (value: number | null, earlier?: number | null): IFigure =>
  earlier === undefined || earlier === null ? { value } : { value, earlier, ...(value !== null && { difference: value - earlier }) };

export const average = (values: number[]) => (values.length ? Math.round(values.reduce((sum, value) => sum + value, 0) / values.length) : null);

export const median = (values: number[]) => {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : Math.round((sorted[middle - 1] + sorted[middle]) / 2);
};

// Halves round up; no rate under 20 enquiries (16 §4.7).
export const rate = (step: RateStep, count: number, of: number): IRate => ({
  step,
  count,
  of,
  ...(of >= METRIC_LIMITS.enquiriesForARate && { per100: Math.floor((count * 200 + of) / (of * 2)) }),
});
