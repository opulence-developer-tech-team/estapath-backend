import { BaselineField } from "../metricBaseline/enum";
import { BaselineMetrics } from "../metricBaseline/interface";
import { TYPED_AS } from "./constants";
import { MetricKey, RateStep } from "./enum";
import { average, belongsTo, EVERYONE, factsIn, figure, median, rate, size, total, Whose } from "./figures";
import { ICollectionsMetrics, IFact, IFigure, IRange, IRepFigures, ISalesMetrics } from "./interface";

// The figures of one person, or of everyone, from facts already read. The
// sections and the Reps table use these same functions, so a rep's row is
// always the rep's own page (16 §7.3).

interface IPeriods {
  range: IRange;
  earlier?: IRange;
  // What the company typed for the month before; isPart: only part of a month
  // is chosen.
  typed?: { metrics: BaselineMetrics; isPart: boolean };
}

// A typed figure beside one of ours. A whole month against part of one is
// shown, not compared: dividing it into days would invent figures. An average
// can be compared either way (16 §9.4). `compared`: the value to compare, when
// it isn't the one shown.
const beside = (key: MetricKey, shown: IFigure, typed: IPeriods["typed"], compared = shown.value): IFigure => {
  const field = TYPED_AS[key];
  const before = field && typed?.metrics[field];
  if (before === undefined) return shown;
  if (typed!.isPart && key !== MetricKey.FirstContact) return { value: shown.value, wholeMonth: before };
  return { ...figure(compared, before), value: shown.value };
};
const allBeside = (figures: Partial<Record<MetricKey, IFigure>>, typed: IPeriods["typed"]) =>
  Object.fromEntries(Object.entries(figures).map(([key, shown]) => [key, beside(key as MetricKey, shown, typed)])) as Partial<Record<MetricKey, IFigure>>;

const reader = (everybodys: IFact[], whose: Whose, { range, earlier }: IPeriods) => {
  // Sorted by figure once: every figure below asks for its own.
  const isTheirs = belongsTo(whose);
  const byMetric = new Map<MetricKey, IFact[]>();
  for (const fact of everybodys) {
    if (!isTheirs(fact)) continue;
    const alike = byMetric.get(fact.metric);
    if (alike) alike.push(fact);
    else byMetric.set(fact.metric, [fact]);
  }
  const all = (key: MetricKey) => byMetric.get(key) ?? [];
  // Several figures ask for the same facts: each period's are picked out once.
  const inPeriod = (period: IRange) => {
    const picked = new Map<MetricKey, IFact[]>();
    return (key: MetricKey) => {
      const known = picked.get(key) ?? factsIn(all(key), key, period);
      picked.set(key, known);
      return known;
    };
  };
  const here = inPeriod(range);
  const then = earlier && inPeriod(earlier);
  const before = (key: MetricKey) => then?.(key);
  const compare = (key: MetricKey, measure: (facts: IFact[]) => number | null) => {
    const earlierFacts = before(key);
    return figure(measure(here(key)), earlierFacts && measure(earlierFacts));
  };
  return { all, here, before, compare };
};

// The company waits from the enquiry; a rep's time starts when they were
// given the buyer (16 §5).
const minutesOf = (whose: Whose, summarise: (values: number[]) => number | null) => (facts: IFact[]) => summarise(facts.map((fact) => (whose === EVERYONE ? fact.minutes! : fact.repMinutes!)));

export const salesSummary = (everybodys: IFact[], whose: Whose, periods: IPeriods, now: Date): Omit<ISalesMetrics, "period" | "currency" | "months"> => {
  const { all, here, compare } = reader(everybodys, whose, periods);
  const enquiries = here(MetricKey.Enquiries).length;
  // An imported buyer's enquiry is never counted, so what they did since
  // isn't set against the enquiries either (16 §4.6).
  const ofEnquirers = (key: MetricKey) => here(key).filter((fact) => !fact.isImported).length;
  const typedFollowUps = periods.typed?.metrics[BaselineField.OverdueFollowUps];
  return {
    figures: allBeside(
      {
        [MetricKey.Enquiries]: compare(MetricKey.Enquiries, size),
        [MetricKey.Qualified]: compare(MetricKey.Qualified, size),
        [MetricKey.InspectionsBooked]: compare(MetricKey.InspectionsBooked, size),
        [MetricKey.InspectionsCompleted]: compare(MetricKey.InspectionsCompleted, size),
        [MetricKey.NoShows]: compare(MetricKey.NoShows, size),
        [MetricKey.Purchases]: compare(MetricKey.Purchases, size),
        [MetricKey.SalesValue]: compare(MetricKey.Purchases, total),
        [MetricKey.SalesCancelled]: compare(MetricKey.SalesCancelled, size),
        [MetricKey.NotYetContacted]: { value: here(MetricKey.NotYetContacted).length },
        [MetricKey.NotTimed]: { value: here(MetricKey.NotTimed).length },
      },
      periods.typed
    ),
    bookedThenCancelled: here(MetricKey.InspectionsBooked).filter((fact) => fact.isCancelled).length,
    cancelledValueMinor: total(here(MetricKey.SalesCancelled)),
    rates: [
      rate(RateStep.Qualified, ofEnquirers(MetricKey.Qualified), enquiries),
      rate(RateStep.InspectionsBooked, ofEnquirers(MetricKey.InspectionsBooked), enquiries),
      rate(RateStep.InspectionsCompleted, ofEnquirers(MetricKey.InspectionsCompleted), enquiries),
      rate(RateStep.Purchases, ofEnquirers(MetricKey.Purchases), enquiries),
    ],
    importedPurchases: here(MetricKey.Purchases).filter((fact) => fact.isImported).length,
    firstContact: {
      average: beside(MetricKey.FirstContact, compare(MetricKey.FirstContact, minutesOf(whose, average)), periods.typed),
      median: compare(MetricKey.FirstContact, minutesOf(whose, median)),
      timed: here(MetricKey.FirstContact).length,
    },
    now: { at: now, overdueFollowUps: all(MetricKey.OverdueFollowUps).length, ...(typedFollowUps !== undefined && { typedFollowUps }) },
  };
};

export const collectionsSummary = (everybodys: IFact[], whose: Whose, periods: IPeriods, now: Date): Omit<ICollectionsMetrics, "period" | "currency" | "asOf" | "months"> => {
  const { all, here, before, compare } = reader(everybodys, whose, periods);
  // Shown without what payments being checked cover; compared with it.
  const uncovered = (key: MetricKey, measure: (facts: IFact[]) => number) => ({ ...compare(key, measure), value: measure(here(key).filter((fact) => !fact.isCovered)) });
  const [collected, refunded] = [compare(MetricKey.Collected, total), compare(MetricKey.Refunded, total)];
  const covered = here(MetricKey.Overdue).filter((fact) => fact.isCovered);
  const answered = { value: here(MetricKey.PaidAfterReminder).length };
  const isCompared = Boolean(periods.earlier || periods.typed) && ![...here(MetricKey.Reminded), ...(before(MetricKey.Reminded) ?? [])].some((fact) => fact.isOpen);
  const paid = new Set(here(MetricKey.PaidAfterReminder).map((fact) => String(fact.buyerId)));
  const waiting = all(MetricKey.WaitingToBeVerified);
  return {
    figures: {
      ...allBeside(
        {
          [MetricKey.Collected]: collected,
          [MetricKey.Refunded]: refunded,
          [MetricKey.KeptAfterRefunds]: { value: collected.value! - refunded.value! },
          [MetricKey.Outstanding]: compare(MetricKey.Outstanding, total),
          [MetricKey.OverdueBuyers]: uncovered(MetricKey.OverdueBuyers, size),
          [MetricKey.Reminded]: { value: here(MetricKey.Reminded).length },
        },
        periods.typed
      ),
      // Compared with everything overdue, covered or not, as its earlier
      // figure is.
      [MetricKey.Overdue]: beside(MetricKey.Overdue, uncovered(MetricKey.Overdue, total), periods.typed, total(here(MetricKey.Overdue))),
      [MetricKey.PaidAfterReminder]: isCompared ? beside(MetricKey.PaidAfterReminder, compare(MetricKey.PaidAfterReminder, size), periods.typed) : answered,
    },
    collectedCount: size(here(MetricKey.Collected)),
    coveredMinor: total(covered),
    coveredSales: covered.length,
    reminders: { stillOpen: here(MetricKey.Reminded).filter((fact) => fact.isOpen && !paid.has(String(fact.buyerId))).length, isCompared },
    now: { at: now, waitingMinor: total(waiting), waitingCount: waiting.length },
  };
};

// What the Reps table shows of each person, and the facts it needs.
export const REP_SALES_FACTS: readonly MetricKey[] = [MetricKey.Enquiries, MetricKey.Qualified, MetricKey.InspectionsBooked, MetricKey.InspectionsCompleted, MetricKey.Purchases, MetricKey.FirstContact];
export const REP_COLLECTIONS_FACTS: readonly MetricKey[] = [MetricKey.Collected, MetricKey.Outstanding, MetricKey.Overdue];

export const repSummary = (facts: IFact[], whose: Whose, range: IRange, now: Date): IRepFigures => {
  const sales = salesSummary(facts, whose, { range }, now);
  const money = collectionsSummary(facts, whose, { range }, now);
  const value = (key: MetricKey) => (sales.figures[key] ?? money.figures[key])!.value!;
  return {
    enquiries: value(MetricKey.Enquiries),
    qualified: value(MetricKey.Qualified),
    booked: value(MetricKey.InspectionsBooked),
    completed: value(MetricKey.InspectionsCompleted),
    purchases: value(MetricKey.Purchases),
    valueMinor: value(MetricKey.SalesValue),
    firstContactMinutes: sales.firstContact.average.value,
    timed: sales.firstContact.timed,
    collectedMinor: value(MetricKey.Collected),
    outstandingMinor: value(MetricKey.Outstanding),
    overdueMinor: value(MetricKey.Overdue),
  };
};
