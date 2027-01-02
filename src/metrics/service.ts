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
import { metricBaselineService } from "../metricBaseline/service";
import { aiSummary, readAiGroups } from "./ai";
import { ComparisonBasis, ComparisonKind, MetricKey } from "./enum";
import { belongsTo, EVERYONE, size, total, Whose } from "./figures";
import { IAiMetrics, ICollectionsMetrics, IFact, IMetricBuyer, IMetricRow, IMetricRows, IPeriodHeader, IPeriodQuery, IRange, IRepsMetrics, IRowsQuery, ISalesMetrics, ISourcesMetrics } from "./interface";
import { byMonth, chartMonths } from "./months";
import { chosenDates, comparisonFor, rangeOf } from "./period";
import { COLLECTIONS_FACTS, readCollectedByBuyer, readCollectionsFacts } from "./collectionsFacts";
import { countCompanyEnquiries, enquiredIn, readSalesFacts, SALES_FACTS } from "./salesFacts";
import { readRoles } from "./roles";
import { SOURCE_SALES_FACTS, sourcesSummary } from "./sources";
import { collectionsSummary, REP_COLLECTIONS_FACTS, REP_SALES_FACTS, repSummary, salesSummary } from "./summaries";

type Reader = Pick<IUser, "_id" | "role">;
type Company = Pick<IOrganization, "timezone" | "currency" | "createdAt">;

const NOT_FOUND = "Not found.";
// Compared with the month before, or with part of it.
const MONTHLY: readonly ComparisonKind[] = [ComparisonKind.MonthBefore, ComparisonKind.SameDaysLastMonth];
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
    // A month before Estapath: the company may have typed its figures.
    const baselineMonth = basis === ComparisonBasis.None && MONTHLY.includes(comparison.kind) ? comparison.from.slice(0, 7) : undefined;
    return { range, earlier, header: { from, to, today, comparison: { ...comparison, basis, ...(baselineMonth && { baselineMonth }) } } };
  }

  // The same, with what was typed for the month before: for everyone, or for
  // the one person asked about. Nobody types figures for "no rep".
  private async typed(company: Company, whose: Whose, header: IPeriodHeader) {
    const { baselineMonth, kind } = header.comparison;
    if (!baselineMonth || whose === undefined) return undefined;
    const metrics = await metricBaselineService.forMonth(company, whose === EVERYONE ? null : whose, baselineMonth);
    if (!metrics) return undefined;
    header.comparison.basis = ComparisonBasis.Baseline;
    return { metrics, isPart: kind !== ComparisonKind.MonthBefore };
  }

  private months(company: Company, now: Date) {
    return chartMonths(zonedTime.calendarDate(now, company.timezone), zonedTime.calendarDate(company.createdAt, company.timezone), company.timezone);
  }

  public async sales(user: Reader, company: Company, query: IPeriodQuery, now = new Date()): Promise<ISalesMetrics> {
    const { whose, person } = await this.whose(user, query.userId);
    const { range, earlier, header } = this.period(company, query, now);
    const isCompany = whose === EVERYONE;
    const months = this.months(company, now);
    // One person's page reads their own; the chart's enquiries come with the
    // rest, or are counted when they are everyone's.
    const context = { timeZone: company.timezone, now, currency: company.currency, isCompany, userId: isCompany ? undefined : whose, charted: isCompany ? undefined : months };
    const [all, typed, charted] = await Promise.all([
      readSalesFacts(earlier ? [range, earlier] : [range], SALES_FACTS, context),
      this.typed(company, whose, header),
      isCompany ? countCompanyEnquiries(months) : undefined,
    ]);
    return { period: { ...header, person }, currency: company.currency, ...salesSummary(all, whose, { range, earlier, typed }, now), months: byMonth(charted ?? all, MetricKey.Enquiries, whose, months, size) };
  }

  // The money: collected and refunded in the period, owed on its last day
  // (16 §2.3, §6).
  public async collections(user: Reader, company: Company, query: IPeriodQuery, now = new Date()): Promise<ICollectionsMetrics> {
    const { whose, person } = await this.whose(user, query.userId);
    const { range, earlier, header } = this.period(company, query, now);
    const isCompany = whose === EVERYONE;
    const months = this.months(company, now);
    const context = { timeZone: company.timezone, now, currency: company.currency, isCompany, userId: isCompany ? undefined : whose, isAddedUp: true };
    const [{ facts: all, charted }, typed] = await Promise.all([
      readCollectionsFacts(earlier ? [range, earlier] : [range], COLLECTIONS_FACTS, context, months),
      this.typed(company, whose, header),
    ]);
    return { period: { ...header, person }, currency: company.currency, asOf: header.to, ...collectionsSummary(all, whose, { range, earlier, typed }, now), months: byMonth(charted, MetricKey.Collected, whose, months, total) };
  }

  // One row per person with anything in it, by name, and everyone's first
  // (16 §8). No comparison and no order by result: a rep's row opens their own
  // page, where they are compared with themselves.
  public async reps(company: Company, query: IPeriodQuery, now = new Date()): Promise<IRepsMetrics> {
    const { range, header } = this.period(company, query, now);
    // A lean query runs again each time it is awaited: read once, as a promise.
    const members = User.find().select("firstName lastName status role").lean().exec();
    const context = { timeZone: company.timezone, now, currency: company.currency, roles: readRoles(members), isAddedUp: true };
    const [sales, { facts: money }, team] = await Promise.all([
      readSalesFacts([range], REP_SALES_FACTS, context),
      readCollectionsFacts([range], REP_COLLECTIONS_FACTS, context),
      members,
    ]);
    const facts = [...sales, ...money];
    // Shared out once, not searched again for every person.
    const factsOf = new Map<string | undefined, IFact[]>();
    for (const fact of facts) {
      const theirs = factsOf.get(fact.repId);
      if (theirs) theirs.push(fact);
      else factsOf.set(fact.repId, [fact]);
    }
    const row = (whose: Whose) => repSummary(whose === EVERYONE ? facts : (factsOf.get(whose) ?? []), whose, range, now);
    const isAnyones = (whose: string | undefined) => factsOf.has(whose);
    const people = team
      .filter((member) => isAnyones(String(member._id)))
      .map((member) => ({ id: String(member._id), name: `${member.firstName} ${member.lastName}`.trim(), hasAccess: member.status === UserStatus.Active, ...row(String(member._id)) }))
      .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
    return { period: header, currency: company.currency, everyone: row(EVERYONE), people, ...(isAnyones(undefined) && { noRep: row(undefined) }) };
  }

  // By where buyers came from, by campaign, and the campaigns' costs (16 §7).
  public async sources(company: Company, query: IPeriodQuery, now = new Date()): Promise<ISourcesMetrics> {
    const { range, header } = this.period(company, query, now);
    // The buyers the facts are about come with them: read once.
    const buyers = new Map<string, IMetricBuyer>();
    const context = { timeZone: company.timezone, now, currency: company.currency, isCompany: true, buyers };
    const [sales, money] = await Promise.all([readSalesFacts([range], SOURCE_SALES_FACTS, context), readCollectedByBuyer(range)]);
    return { period: header, currency: company.currency, ...(await sourcesSummary([...sales, ...money], buyers, range, company.currency)) };
  }

  // What people did with the AI's suggestions (16 §10). No single score.
  public async ai(company: Company, query: IPeriodQuery, now = new Date()): Promise<IAiMetrics> {
    const { range, header } = this.period(company, query, now);
    const [groups, team] = await Promise.all([readAiGroups(range, now), User.find().select("firstName lastName status").lean()]);
    const { deciders, ...rest } = aiSummary(groups);
    const members = byId(team);
    const people = deciders
      .map((decider) => {
        const member = members.get(decider.id);
        return { ...decider, name: member ? `${member.firstName} ${member.lastName}`.trim() : "Not known", hasAccess: member?.status === UserStatus.Active };
      })
      .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
    return { period: header, ...rest, people };
  }

  // The dashboard's card: this month's enquiries, by the same rule (2.4).
  public async enquiredThisMonth(user: Reader, company: Pick<Company, "timezone" | "currency">, now = new Date()) {
    const { whose } = await this.whose(user);
    const today = zonedTime.calendarDate(now, company.timezone);
    const { from, to } = chosenDates({}, today);
    const month = rangeOf(from, to, company.timezone);
    // The whole company's needs no rep, so it is one count.
    if (whose === EVERYONE) return Buyer.countDocuments(enquiredIn([month])).setOptions({ withRemoved: true });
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
    const context = { timeZone: company.timezone, now, currency: company.currency, isCompany: whose === EVERYONE };
    if (!SALES_FACTS.includes(key) && !COLLECTIONS_FACTS.includes(key)) throw new AppError(400, "This figure has no list.");
    const all = SALES_FACTS.includes(key) ? await readSalesFacts([range], [key], context) : (await readCollectionsFacts([range], [key], context)).facts;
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
        .select("name phoneE164 stage assignedUserId isDeleted removedAt")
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
        ...(buyer && { buyer: { id: String(buyer._id), name: buyer.name, phoneE164: buyer.phoneE164, stage: buyer.stage, ...((buyer.isDeleted || buyer.removedAt) && { isRemoved: true as const }) } }),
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
