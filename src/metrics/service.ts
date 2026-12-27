import { Types } from "mongoose";
import { Buyer } from "../buyer/entity";
import { Estate } from "../estate/entity";
import { IOrganization } from "../organization/interface";
import { Sale } from "../sale/entity";
import { Unit } from "../unit/entity";
import { User } from "../user/entity";
import { Role, UserStatus } from "../user/enum";
import { IUser } from "../user/interface";
import { AppError } from "../utils/error";
import { zonedTime } from "../utils/zonedTime";
import { METRIC_LIMITS, NO_REP } from "./constants";
import { ComparisonBasis, MetricKey, RateStep } from "./enum";
import { average, belongsTo, EVERYONE, factsIn, figure, median, rate, total, Whose } from "./figures";
import { ICollectionsMetrics, IFact, IMetricRow, IMetricRows, IPeriodHeader, IPeriodQuery, IRange, IRowsQuery, ISalesMetrics } from "./interface";
import { chosenDates, comparisonFor, rangeOf } from "./period";
import { COLLECTIONS_FACTS, readCollectionsFacts } from "./collectionsFacts";
import { enquiredIn, readSalesFacts, SALES_FACTS } from "./salesFacts";

type Reader = Pick<IUser, "_id" | "role">;
type Company = Pick<IOrganization, "timezone" | "currency" | "createdAt">;

const NOT_FOUND = "Not found.";
const byId = <T extends { _id: Types.ObjectId }>(rows: T[]) => new Map(rows.map((row) => [String(row._id), row]));

// These lists show people or records, not money, so their total says nothing.
const HAS_TOTAL: readonly MetricKey[] = [
  MetricKey.Purchases, MetricKey.SalesValue, MetricKey.SalesCancelled, MetricKey.Collected, MetricKey.Refunded, MetricKey.Outstanding, MetricKey.Overdue, MetricKey.OverdueBuyers, MetricKey.WaitingToBeVerified,
];
const ABOUT_A_SALE: readonly MetricKey[] = [MetricKey.Purchases, MetricKey.SalesCancelled, MetricKey.Outstanding, MetricKey.Overdue];
const ABOUT_A_VISIT: readonly MetricKey[] = [MetricKey.InspectionsBooked, MetricKey.InspectionsCompleted, MetricKey.NoShows];

/**
 * Every figure of Performance (16). Read only: nothing here writes. The facts
 * are the whole organisation's; a sales rep is given only their own, and
 * learns neither a company total nor another person's name.
 */
class MetricsService {
  // Whose figures this person may have. Anybody else's is "not found".
  private async whose(user: Reader, userId?: string): Promise<{ whose: Whose; person?: IPeriodHeader["person"] }> {
    if (user.role !== Role.OwnerAdmin) {
      if (userId && userId !== String(user._id)) throw new AppError(404, NOT_FOUND);
      return { whose: String(user._id) };
    }
    if (!userId) return { whose: EVERYONE };
    if (userId === NO_REP) return { whose: undefined };
    const member = await User.findById(userId).select("firstName lastName status").lean();
    if (!member) throw new AppError(404, NOT_FOUND);
    return { whose: userId, person: { id: userId, name: `${member.firstName} ${member.lastName}`.trim(), hasAccess: member.status === UserStatus.Active } };
  }

  private period(company: Company, query: IPeriodQuery, now: Date) {
    const today = zonedTime.calendarDate(now, company.timezone);
    const { from, to } = chosenDates(query, today);
    const range = rangeOf(from, to, company.timezone);
    const comparison = comparisonFor(from, to, today);
    // Estapath measured it if the organisation was here on its first day.
    const basis = zonedTime.calendarDate(company.createdAt, company.timezone) <= comparison.from ? ComparisonBasis.Measured : ComparisonBasis.None;
    const earlier = basis === ComparisonBasis.Measured ? rangeOf(comparison.from, comparison.to, company.timezone) : undefined;
    return { range, earlier, header: { from, to, today, comparison: { ...comparison, basis } } };
  }

  public async sales(user: Reader, company: Company, query: IPeriodQuery, now = new Date()): Promise<ISalesMetrics> {
    const { whose, person } = await this.whose(user, query.userId);
    const { range, earlier, header } = this.period(company, query, now);
    const all = await readSalesFacts(earlier ? [range, earlier] : [range], SALES_FACTS, { timeZone: company.timezone, now, currency: company.currency });
    const facts = all.filter(belongsTo(whose));

    const read = <T>(pick: (metric: (key: MetricKey) => IFact[]) => T) => ({ now: pick((key) => factsIn(facts, key, range)), before: earlier ? pick((key) => factsIn(facts, key, earlier)) : undefined });
    const count = (key: MetricKey) => {
      const both = read((metric) => metric(key).length);
      return figure(both.now, both.before);
    };
    const minutes = (summarise: (values: number[]) => number | null) => {
      const both = read((metric) => summarise(metric(MetricKey.FirstContact).map((fact) => (whose === EVERYONE ? fact.minutes! : fact.repMinutes!))));
      return figure(both.now, both.before);
    };
    const value = read((metric) => total(metric(MetricKey.Purchases)));
    const purchases = factsIn(facts, MetricKey.Purchases, range);
    const cancelled = factsIn(facts, MetricKey.SalesCancelled, range);
    const booked = factsIn(facts, MetricKey.InspectionsBooked, range);
    const enquiries = factsIn(facts, MetricKey.Enquiries, range).length;
    // An imported buyer's enquiry is never counted, so what they did since
    // isn't set against the enquiries either (16 §4.6).
    const ofEnquirers = (key: MetricKey) => factsIn(facts, key, range).filter((fact) => !fact.isImported).length;

    return {
      period: { ...header, person },
      currency: company.currency,
      figures: {
        [MetricKey.Enquiries]: count(MetricKey.Enquiries),
        [MetricKey.Qualified]: count(MetricKey.Qualified),
        [MetricKey.InspectionsBooked]: count(MetricKey.InspectionsBooked),
        [MetricKey.InspectionsCompleted]: count(MetricKey.InspectionsCompleted),
        [MetricKey.NoShows]: count(MetricKey.NoShows),
        [MetricKey.Purchases]: count(MetricKey.Purchases),
        [MetricKey.SalesValue]: figure(value.now, value.before),
        [MetricKey.SalesCancelled]: count(MetricKey.SalesCancelled),
        [MetricKey.NotYetContacted]: { value: factsIn(facts, MetricKey.NotYetContacted, range).length },
        [MetricKey.NotTimed]: { value: factsIn(facts, MetricKey.NotTimed, range).length },
      },
      bookedThenCancelled: booked.filter((fact) => fact.isCancelled).length,
      cancelledValueMinor: total(cancelled),
      rates: [
        rate(RateStep.Qualified, ofEnquirers(MetricKey.Qualified), enquiries),
        rate(RateStep.InspectionsBooked, ofEnquirers(MetricKey.InspectionsBooked), enquiries),
        rate(RateStep.InspectionsCompleted, ofEnquirers(MetricKey.InspectionsCompleted), enquiries),
        rate(RateStep.Purchases, ofEnquirers(MetricKey.Purchases), enquiries),
      ],
      importedPurchases: purchases.filter((fact) => fact.isImported).length,
      firstContact: { average: minutes(average), median: minutes(median), timed: factsIn(facts, MetricKey.FirstContact, range).length },
      now: { at: now, overdueFollowUps: facts.filter((fact) => fact.metric === MetricKey.OverdueFollowUps).length },
    };
  }

  // The money: collected and refunded in the period, owed on its last day
  // (16 §2.3, §6).
  public async collections(user: Reader, company: Company, query: IPeriodQuery, now = new Date()): Promise<ICollectionsMetrics> {
    const { whose, person } = await this.whose(user, query.userId);
    const { range, earlier, header } = this.period(company, query, now);
    const all = await readCollectionsFacts(earlier ? [range, earlier] : [range], COLLECTIONS_FACTS, { timeZone: company.timezone, now, currency: company.currency });
    const facts = all.filter(belongsTo(whose));
    const here = (key: MetricKey) => factsIn(facts, key, range);
    const before = (key: MetricKey) => (earlier ? factsIn(facts, key, earlier) : undefined);
    const compare = (key: MetricKey, measure: (facts: IFact[]) => number) => {
      const then = before(key);
      return figure(measure(here(key)), then && measure(then));
    };
    const size = (list: IFact[]) => list.length;
    // Shown without what payments being checked cover; compared with it.
    const uncovered = (key: MetricKey, measure: (facts: IFact[]) => number) => ({ ...compare(key, measure), value: measure(here(key).filter((fact) => !fact.isCovered)) });
    const collected = compare(MetricKey.Collected, total);
    const refunded = compare(MetricKey.Refunded, total);
    const covered = here(MetricKey.Overdue).filter((fact) => fact.isCovered);
    const isCompared = Boolean(earlier) && ![...here(MetricKey.Reminded), ...(before(MetricKey.Reminded) ?? [])].some((fact) => fact.isOpen);
    const paid = new Set(here(MetricKey.PaidAfterReminder).map((fact) => String(fact.buyerId)));
    const waitingNow = facts.filter((fact) => fact.metric === MetricKey.WaitingToBeVerified);

    return {
      period: { ...header, person },
      currency: company.currency,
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
      asOf: header.to,
      coveredMinor: total(covered),
      coveredSales: covered.length,
      reminders: { stillOpen: here(MetricKey.Reminded).filter((fact) => fact.isOpen && !paid.has(String(fact.buyerId))).length, isCompared },
      now: { at: now, waitingMinor: total(waitingNow), waitingCount: waitingNow.length },
    };
  }

  // The dashboard's card: this month's enquiries, by the same rule (2.4).
  public async enquiredThisMonth(user: Reader, company: Pick<Company, "timezone" | "currency">, now = new Date()) {
    const { whose } = await this.whose(user);
    const today = zonedTime.calendarDate(now, company.timezone);
    const { from, to } = chosenDates({}, today);
    const month = rangeOf(from, to, company.timezone);
    // The whole company's needs no rep, so it is one count.
    if (whose === EVERYONE) return Buyer.countDocuments(enquiredIn([month]));
    const facts = await readSalesFacts([month], [MetricKey.Enquiries], { timeZone: company.timezone, now, currency: company.currency });
    return facts.filter(belongsTo(whose)).length;
  }

  // The records behind one figure: as many as the figure says (16 §11.3).
  public async rows(user: Reader, company: Company, query: IRowsQuery, now = new Date()): Promise<IMetricRows> {
    const { whose } = await this.whose(user, query.userId);
    const { range, header } = this.period(company, query, now);
    const { facts, total: totalMinor } = await this.factsBehind(query.metric, range, whose, company, now);
    const from = (query.page - 1) * METRIC_LIMITS.rowsPerPage;
    const page = facts.slice(from, from + METRIC_LIMITS.rowsPerPage);
    return {
      metric: query.metric,
      period: { from: header.from, to: header.to },
      currency: company.currency,
      count: facts.length,
      ...(HAS_TOTAL.includes(query.metric) && { totalMinor }),
      rows: await this.describe(page, user),
      nextPage: from + page.length < facts.length ? query.page + 1 : null,
    };
  }

  private async factsBehind(metric: MetricKey, range: IRange, whose: Whose, company: Company, now: Date) {
    const key = metric === MetricKey.SalesValue ? MetricKey.Purchases : metric;
    const read = SALES_FACTS.includes(key) ? readSalesFacts : COLLECTIONS_FACTS.includes(key) ? readCollectionsFacts : null;
    if (!read) throw new AppError(400, "This figure has no list.");
    const all = await read([range], [key], { timeZone: company.timezone, now, currency: company.currency });
    // Newest first; the record's id settles a tie, so pages never overlap.
    const when = (fact: IFact) => fact.at?.toISOString() ?? fact.date ?? "";
    const facts = all.filter((fact) => fact.metric === key && !fact.isCovered && belongsTo(whose)(fact)).sort((a, b) => when(b).localeCompare(when(a)) || String(b.id).localeCompare(String(a.id)));
    return { facts, total: total(facts) };
  }

  /**
   * What each row says. A rep's figure can hold a buyer who has since moved to
   * somebody else (16 §8, correction 3.1): that row is counted, and says
   * nothing: no name, phone, plot, amount, date or id.
   */
  private async describe(facts: IFact[], user: Reader): Promise<IMetricRow[]> {
    if (!facts.length) return [];
    const isOwner = user.role === Role.OwnerAdmin;
    const buyers = byId(
      await Buyer.find({ _id: { $in: facts.flatMap((fact) => fact.buyerId ?? []) } })
        .setOptions({ withDeleted: true })
        .select("name phoneE164 stage assignedUserId isDeleted")
        .lean()
    );
    const mine = (fact: IFact) => {
      if (isOwner) return true;
      const buyer = fact.buyerId && buyers.get(String(fact.buyerId));
      return Boolean(buyer && !buyer.isDeleted && String(buyer.assignedUserId ?? "") === String(user._id));
    };
    const open = facts.filter(mine);
    const saleOf = (fact: IFact) => fact.saleId ?? (ABOUT_A_SALE.includes(fact.metric) ? fact.id : undefined);
    const sales = await this.salesOf(open.flatMap((fact) => saleOf(fact) ?? []));
    return facts.map((fact): IMetricRow => {
      if (!mine(fact)) return { isAnotherRep: true };
      const buyer = fact.buyerId && buyers.get(String(fact.buyerId));
      return {
        ...(buyer && { buyer: { id: String(buyer._id), name: buyer.name, phoneE164: buyer.phoneE164, stage: buyer.stage, ...(buyer.isDeleted && { isRemoved: true as const }) } }),
        ...(sales.has(String(saleOf(fact))) && { sale: sales.get(String(saleOf(fact))) }),
        ...(fact.paymentId && { paymentId: String(fact.paymentId) }),
        ...(ABOUT_A_VISIT.includes(fact.metric) && { inspectionId: String(fact.id) }),
        ...(fact.amountMinor !== undefined && { amountMinor: fact.amountMinor }),
        ...(fact.at && { at: fact.at }),
        ...(fact.date && { date: fact.date }),
        ...(fact.isCancelled && { isCancelled: true }),
      };
    });
  }

  private async salesOf(ids: Types.ObjectId[]) {
    if (!ids.length) return new Map<string, NonNullable<IMetricRow["sale"]>>();
    const sales = await Sale.find({ _id: { $in: ids } }).select("unitId estateId").lean();
    const [units, estates] = await Promise.all([
      Unit.find({ _id: { $in: sales.map((sale) => sale.unitId) } }).setOptions({ withDeleted: true }).select("label").lean(),
      Estate.find({ _id: { $in: sales.map((sale) => sale.estateId) } }).setOptions({ withDeleted: true }).select("name").lean(),
    ]);
    const [unitById, estateById] = [byId(units), byId(estates)];
    return new Map(sales.map((sale) => [String(sale._id), { id: String(sale._id), unitLabel: unitById.get(String(sale.unitId))?.label ?? "", estateName: estateById.get(String(sale.estateId))?.name ?? "" }]));
  }
}

export const metricsService = new MetricsService();
