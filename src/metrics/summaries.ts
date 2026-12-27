import { MetricKey, RateStep } from "./enum";
import { average, belongsTo, EVERYONE, factsIn, figure, median, rate, total, Whose } from "./figures";
import { ICollectionsMetrics, IFact, IRange, IRepFigures, ISalesMetrics } from "./interface";

// The figures of one person, or of everyone, from facts already read. The
// sections and the Reps table use these same functions, so a rep's row is
// always the rep's own page (16 §7.3).

interface IPeriods {
  range: IRange;
  earlier?: IRange;
}

const size = (facts: IFact[]) => facts.length;

const reader = (everybodys: IFact[], whose: Whose, { range, earlier }: IPeriods) => {
  const facts = everybodys.filter(belongsTo(whose));
  const here = (key: MetricKey) => factsIn(facts, key, range);
  const before = (key: MetricKey) => (earlier ? factsIn(facts, key, earlier) : undefined);
  const compare = (key: MetricKey, measure: (facts: IFact[]) => number | null) => {
    const then = before(key);
    return figure(measure(here(key)), then && measure(then));
  };
  return { facts, here, before, compare };
};

// The company waits from the enquiry; a rep's time starts when they were
// given the buyer (16 §5).
const minutesOf = (whose: Whose, summarise: (values: number[]) => number | null) => (facts: IFact[]) => summarise(facts.map((fact) => (whose === EVERYONE ? fact.minutes! : fact.repMinutes!)));

export const salesSummary = (everybodys: IFact[], whose: Whose, periods: IPeriods, now: Date): Omit<ISalesMetrics, "period" | "currency"> => {
  const { facts, here, compare } = reader(everybodys, whose, periods);
  const enquiries = here(MetricKey.Enquiries).length;
  // An imported buyer's enquiry is never counted, so what they did since
  // isn't set against the enquiries either (16 §4.6).
  const ofEnquirers = (key: MetricKey) => here(key).filter((fact) => !fact.isImported).length;
  return {
    figures: {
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
      average: compare(MetricKey.FirstContact, minutesOf(whose, average)),
      median: compare(MetricKey.FirstContact, minutesOf(whose, median)),
      timed: here(MetricKey.FirstContact).length,
    },
    now: { at: now, overdueFollowUps: facts.filter((fact) => fact.metric === MetricKey.OverdueFollowUps).length },
  };
};

export const collectionsSummary = (everybodys: IFact[], whose: Whose, periods: IPeriods, now: Date): Omit<ICollectionsMetrics, "period" | "currency" | "asOf"> => {
  const { facts, here, before, compare } = reader(everybodys, whose, periods);
  // Shown without what payments being checked cover; compared with it.
  const uncovered = (key: MetricKey, measure: (facts: IFact[]) => number) => ({ ...compare(key, measure), value: measure(here(key).filter((fact) => !fact.isCovered)) });
  const [collected, refunded] = [compare(MetricKey.Collected, total), compare(MetricKey.Refunded, total)];
  const covered = here(MetricKey.Overdue).filter((fact) => fact.isCovered);
  const isCompared = Boolean(periods.earlier) && ![...here(MetricKey.Reminded), ...(before(MetricKey.Reminded) ?? [])].some((fact) => fact.isOpen);
  const paid = new Set(here(MetricKey.PaidAfterReminder).map((fact) => String(fact.buyerId)));
  const waiting = facts.filter((fact) => fact.metric === MetricKey.WaitingToBeVerified);
  return {
    figures: {
      [MetricKey.Collected]: collected,
      [MetricKey.Refunded]: refunded,
      [MetricKey.KeptAfterRefunds]: { value: collected.value! - refunded.value! },
      [MetricKey.Outstanding]: compare(MetricKey.Outstanding, total),
      [MetricKey.Overdue]: uncovered(MetricKey.Overdue, total),
      [MetricKey.OverdueBuyers]: uncovered(MetricKey.OverdueBuyers, size),
      [MetricKey.Reminded]: { value: here(MetricKey.Reminded).length },
      [MetricKey.PaidAfterReminder]: isCompared ? compare(MetricKey.PaidAfterReminder, size) : { value: here(MetricKey.PaidAfterReminder).length },
    },
    collectedCount: here(MetricKey.Collected).length,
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
