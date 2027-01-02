import { Types } from "mongoose";
import { Buyer } from "../buyer/entity";
import { CONFIRMED, NET_EXPRESSION, netOf, paidIn } from "../collections/collected";
import { IOverdueRow, overdueOf, splitCovered } from "../collections/overdue";
import { REFUNDED_TYPES } from "../ledger/constants";
import { readOverdueBooks, readSaleBooks } from "../ledger/positions";
import { LedgerEntry } from "../ledgerEntry/entity";
import { PaymentState } from "../paymentState/entity";
import { VerificationStatus } from "../paymentState/enum";
import { Sale } from "../sale/entity";
import { SaleAccount } from "../saleAccount/entity";
import { ISaleAccount } from "../saleAccount/interface";
import { TimelineEvent } from "../timeline/entity";
import { MessageDirection, MessagePurpose, SystemEventType, TimelineKind } from "../timeline/enum";
import { zonedTime } from "../utils/zonedTime";
import { METRIC_LIMITS } from "./constants";
import { MetricKey } from "./enum";
import { IFact, IRange } from "./interface";
import { inRange, rangeIndex } from "./period";

const STANDING = [MetricKey.Outstanding, MetricKey.Overdue, MetricKey.OverdueBuyers];
const REMINDERS = [MetricKey.Reminded, MetricKey.PaidAfterReminder];

export const COLLECTIONS_FACTS: readonly MetricKey[] = [MetricKey.Collected, MetricKey.Refunded, ...STANDING, ...REMINDERS, MetricKey.WaitingToBeVerified];

interface ISaleRow {
  _id: Types.ObjectId;
  buyerId: Types.ObjectId;
  saleDate: string;
  cancelledAt?: Date;
  currency: string;
}

interface IPaid {
  _id: Types.ObjectId;
  paymentId: Types.ObjectId;
  currentBuyerId?: Types.ObjectId;
  currentSaleId?: Types.ObjectId;
  paidAt: Date;
  amountMinor: number;
  reversedMinor: number;
}

interface IReminder {
  _id: Types.ObjectId;
  buyerId: Types.ObjectId;
  occurredAt: Date;
  authorUserId: Types.ObjectId;
}

interface IContext {
  // The whole company is asked about, so nobody needs to know whose each is.
  isCompany?: boolean;
  timeZone: string;
  now: Date;
  currency: string;
  // Only this person's facts are wanted: other people's may be left out.
  userId?: string;
  // Only figures are wanted, not the list behind them: the database adds the
  // payments up, one fact for each period, or for each buyer in it.
  isAddedUp?: boolean;
}

// A fact before anyone's name is on it: money belongs to the buyer's rep now.
type Money = Omit<IFact, "repId">;

const PAID_FIELDS = "paymentId currentBuyerId currentSaleId paidAt amountMinor reversedMinor";
const SALE_FIELDS = "buyerId saleDate cancelledAt currency";

// What several figures need, read once: the sales, their books, and the
// payments being checked. `buyerIds`: only these buyers' sales.
const readOnce = (context: IContext, buyerIds?: Types.ObjectId[]) => {
  const once = <T>(read: () => Promise<T>) => {
    let kept: Promise<T> | undefined;
    // `.then`: a Mongoose query would run again at every await.
    return () => (kept ??= read().then((value) => value));
  };
  const sales = once(async () => {
    const rows = await Sale.find({ saleDate: { $lte: zonedTime.calendarDate(context.now, context.timeZone) }, ...(buyerIds && { buyerId: { $in: buyerIds } }) }).select(SALE_FIELDS).batchSize(METRIC_LIMITS.readAtOnce).lean<ISaleRow[]>();
    checkCurrency(rows, context.currency);
    return rows;
  });
  return {
    sales,
    owedOn: once(async () => readSaleBooks(await sales(), context.now)),
    pending: once(() => PaymentState.find({ verificationStatus: VerificationStatus.PendingVerification }).select(PAID_FIELDS).batchSize(METRIC_LIMITS.readAtOnce).lean<IPaid[]>()),
  };
};
type Shared = ReturnType<typeof readOnce>;

// Looked up, never searched: a year of a large company is thousands of
// reminders against thousands of payments.
const groupBy = <T>(rows: T[], keyOf: (row: T) => string) => {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const group = groups.get(keyOf(row));
    if (group) group.push(row);
    else groups.set(keyOf(row), [row]);
  }
  return groups;
};

// One currency (16 §6.6): an error, never a wrong total.
const checkCurrency = (rows: { currency: string }[], currency: string) => {
  if (rows.some((row) => row.currency !== currency)) throw new Error("A record is in another currency than the organisation's.");
};

const collected = async (ranges: IRange[]): Promise<Money[]> => {
  const states = await PaymentState.find({ ...CONFIRMED, ...paidIn(ranges) }).select(PAID_FIELDS).batchSize(METRIC_LIMITS.readAtOnce).lean<IPaid[]>();
  return states.map((state) => ({ metric: MetricKey.Collected, id: state.paymentId, paymentId: state.paymentId, buyerId: state.currentBuyerId, saleId: state.currentSaleId, at: state.paidAt, amountMinor: netOf(state) }));
};

// The same payments by the same rule, added up by the database: whole kobo,
// so the total is exact. `at` is one of their own times, so each fact falls
// in the period its payments do.
const collectedAddedUp = async (ranges: IRange[], by: { buyer: boolean; buyerIds?: Types.ObjectId[] }): Promise<Money[]> => {
  const groups = await PaymentState.aggregate<{ _id: { buyerId?: Types.ObjectId }; id: Types.ObjectId; at: Date; count: number; amountMinor: number }>([
    { $match: { ...CONFIRMED, ...paidIn(ranges), ...(by.buyerIds && { currentBuyerId: { $in: by.buyerIds } }) } },
    { $group: { _id: { period: rangeIndex("$paidAt", ranges), ...(by.buyer && { buyerId: "$currentBuyerId" }) }, id: { $min: "$paymentId" }, at: { $min: "$paidAt" }, count: { $sum: 1 }, amountMinor: { $sum: NET_EXPRESSION } } },
  ]).option({ batchSize: METRIC_LIMITS.readAtOnce });
  return groups.map(({ _id, id, at, count, amountMinor }) => ({ metric: MetricKey.Collected, id, buyerId: _id.buyerId, at, count, amountMinor }));
};

// What each buyer paid in a period, for the sources (16 §7.1).
export const readCollectedByBuyer = (range: IRange): Promise<IFact[]> => collectedAddedUp([range], { buyer: true });

// One fact per refund: it may take money from several places in the ledger.
const refunded = async (ranges: IRange[], currency: string, buyerIds?: Types.ObjectId[]): Promise<Money[]> => {
  const rows = await LedgerEntry.find({ $or: ranges.map((range) => ({ effectiveAt: { $gte: range.start, $lt: range.end } })), entryType: { $in: REFUNDED_TYPES }, ...(buyerIds && { buyerId: { $in: buyerIds } }) })
    .select("operationId buyerId paymentId saleId amountMinor currency effectiveAt")
    .lean<{ _id: Types.ObjectId; operationId: string; buyerId: Types.ObjectId; paymentId: Types.ObjectId; saleId?: Types.ObjectId; amountMinor: number; currency: string; effectiveAt: Date }[]>();
  checkCurrency(rows, currency);
  const refunds = new Map<string, Money>();
  for (const row of rows) {
    const fact = refunds.get(row.operationId);
    if (fact) fact.amountMinor! += row.amountMinor;
    else refunds.set(row.operationId, { metric: MetricKey.Refunded, id: row._id, paymentId: row.paymentId, buyerId: row.buyerId, saleId: row.saleId, at: row.effectiveAt, amountMinor: row.amountMinor });
  }
  return [...refunds.values()];
};

const waiting = async (shared: Shared): Promise<Money[]> =>
  (await shared.pending()).map((state) => ({ metric: MetricKey.WaitingToBeVerified, id: state.paymentId, paymentId: state.paymentId, buyerId: state.currentBuyerId, saleId: state.currentSaleId, at: state.paidAt, amountMinor: state.amountMinor }));

type Account = Pick<ISaleAccount, "saleId" | "instalments" | "balanceMinor">;

// The open accounts, without the instalments that can't be overdue: what is
// left is worked out by the rule in collections/overdue, as everywhere.
const readAccounts = (today: string, saleIds?: Types.ObjectId[]) =>
  SaleAccount.aggregate<Account>([
    { $match: { isActive: true, isFullyPaid: false, ...(saleIds && { saleId: { $in: saleIds } }) } },
    {
      $project: {
        _id: 0,
        saleId: 1,
        balanceMinor: 1,
        instalments: {
          $map: {
            input: { $filter: { input: "$instalments", as: "row", cond: { $and: [{ $lt: ["$$row.dueDate", today] }, { $lt: ["$$row.paidMinor", "$$row.amountDueMinor"] }] } } },
            as: "row",
            in: { dueDate: "$$row.dueDate", amountDueMinor: "$$row.amountDueMinor", paidMinor: "$$row.paidMinor" },
          },
        },
      },
    },
  ]).option({ batchSize: METRIC_LIMITS.readAtOnce });

// What each sale owed on the last day of each period. Today comes from the
// same accounts and the same overdue rule as Collections; a past day from
// the ledger, as corrected.
const standing = async (ranges: IRange[], context: IContext, shared: Shared): Promise<Money[]> => {
  const today = zonedTime.calendarDate(context.now, context.timeZone);
  const past = ranges.filter((range) => range.to < today);
  const facts: Money[] = [];
  const add = (date: string, sale: ISaleRow, balanceMinor: number, overdueMinor: number, isCovered = false) => {
    const fact = { id: sale._id, saleId: sale._id, buyerId: sale.buyerId, date };
    if (balanceMinor > 0) facts.push({ ...fact, metric: MetricKey.Outstanding, amountMinor: balanceMinor });
    if (overdueMinor > 0) facts.push({ ...fact, metric: MetricKey.Overdue, amountMinor: overdueMinor, isCovered });
  };

  const [sales, accounts, owedOn, pending] = await Promise.all([
    shared.sales(),
    past.length < ranges.length ? readAccounts(today, context.userId ? (await shared.sales()).map((sale) => sale._id) : undefined) : [],
    past.length ? shared.owedOn() : null,
    past.length < ranges.length ? shared.pending() : [],
  ]);
  for (const range of past) for (const sale of sales) {
    const { balanceMinor, overdueMinor } = owedOn!(sale, range.to, range.end);
    add(range.to, sale, balanceMinor, overdueMinor);
  }
  if (accounts.length) {
    const saleById = new Map(sales.map((sale) => [String(sale._id), sale]));
    const overdue = new Map<string, IOverdueRow>();
    for (const account of accounts) {
      const row = overdueOf(account, today);
      if (row) overdue.set(String(account.saleId), row);
    }
    const pendingBySale = new Map<string, number>();
    for (const { currentSaleId, amountMinor } of pending) if (currentSaleId) pendingBySale.set(String(currentSaleId), (pendingBySale.get(String(currentSaleId)) ?? 0) + amountMinor);
    const { covered } = splitCovered([...overdue.values()], pendingBySale);
    const isCovered = new Set(covered.map((row) => String(row.saleId)));
    for (const account of accounts) {
      const id = String(account.saleId);
      const sale = saleById.get(id);
      if (sale) add(today, sale, account.balanceMinor, overdue.get(id)?.overdueMinor ?? 0, isCovered.has(id));
    }
  }

  // One fact per buyer behind. Covered only when all of what they owe is.
  const buyers = new Map<string, Money>();
  for (const fact of facts.filter((row) => row.metric === MetricKey.Overdue)) {
    const key = `${fact.date}|${fact.buyerId}`;
    const buyer = buyers.get(key);
    if (!buyer) buyers.set(key, { ...fact, metric: MetricKey.OverdueBuyers, id: fact.buyerId!, saleId: undefined });
    else {
      buyer.amountMinor = (buyer.isCovered && !fact.isCovered ? 0 : buyer.amountMinor!) + (fact.isCovered && !buyer.isCovered ? 0 : fact.amountMinor!);
      buyer.isCovered = buyer.isCovered && fact.isCovered;
    }
  }
  return [...facts, ...buyers.values()];
};

/**
 * Overdue buyers who were reminded, and those who then paid (16 §6.5): a
 * reminder really sent, to a buyer behind when that day began; a confirmed
 * payment for a sale that was behind, dated from the day after to 14 days
 * after. A buyer counts once a period, for whoever sent the first reminder
 * that counted.
 */
const readSent = async (ranges: IRange[], userId?: string) => {
  const sent = await TimelineEvent.find({ kind: TimelineKind.ConversationMessage, direction: MessageDirection.Outbound, purpose: MessagePurpose.InstalmentOverdue, $or: ranges.map((range) => ({ occurredAt: { $gte: range.start, $lt: range.end } })) })
    .sort({ occurredAt: 1, _id: 1 })
    .select("buyerId occurredAt authorUserId")
    .batchSize(METRIC_LIMITS.readAtOnce)
    .lean<IReminder[]>();
  if (!userId) return sent;
  // One person's: everybody's reminders to the buyers that person reminded,
  // because a buyer counts for whoever was first.
  const theirs = new Set(sent.filter((message) => String(message.authorUserId) === userId).map((message) => String(message.buyerId)));
  return sent.filter((message) => theirs.has(String(message.buyerId)));
};

const DAY_MS = 86_400_000;

// A reminder's day: when it starts and ends (`from`: the next day's start),
// and the last day a payment counts for it (`until`: when that day ends).
interface IDayLimits {
  day: string;
  start: Date;
  from: Date;
  last: string;
  until: Date;
}

const reminders = async (ranges: IRange[], sent: IReminder[], context: IContext, shared: Shared, hasPast: boolean): Promise<IFact[]> => {
  const { timeZone } = context;
  if (!sent.length) return [];
  const reminded = new Set(sent.map((message) => String(message.buyerId)));
  const lastSent = sent[sent.length - 1].occurredAt;
  const sales = (await shared.sales()).filter((sale) => reminded.has(String(sale.buyerId)));
  if (!sales.length) return [];
  const [unsent, overdueOn, payments] = await Promise.all([
    TimelineEvent.find({ eventType: SystemEventType.MessageMarkedNotSent, relatedEntityId: { $in: sent.map((message) => message._id) } }).select("relatedEntityId").lean<{ relatedEntityId: Types.ObjectId }[]>(),
    // The whole books when a past day's balances need them anyway.
    hasPast ? shared.owedOn().then((owedOn) => (sale: ISaleRow, asOf: string, end: Date) => owedOn(sale, asOf, end).overdueMinor) : readOverdueBooks(sales, lastSent, timeZone),
    // The days each sale was paid on: nothing else about a payment is asked.
    // None after the last reminder's 14 days can count; two days over, so
    // that no time zone matters here.
    PaymentState.aggregate<{ _id: Types.ObjectId; paidAt: Date[] }>([
      { $match: { ...CONFIRMED, currentSaleId: { $in: sales.map((sale) => sale._id) }, paidAt: { $gt: sent[0].occurredAt, $lt: new Date(lastSent.getTime() + (METRIC_LIMITS.paidAfterReminderDays + 3) * DAY_MS) }, $expr: { $gt: [NET_EXPRESSION, 0] } } },
      { $group: { _id: "$currentSaleId", paidAt: { $push: "$paidAt" } } },
    ]).option({ batchSize: METRIC_LIMITS.readAtOnce }),
  ]);
  const taken = new Set(unsent.map((event) => String(event.relatedEntityId)));

  const [salesOf, paidOn] = [groupBy(sales, (sale) => String(sale.buyerId)), new Map(payments.map((sale) => [String(sale._id), sale.paidAt]))];
  const today = zonedTime.calendarDate(context.now, timeZone);
  // Each day's own limits, worked out once however many were reminded on it.
  const days = new Map<string, IDayLimits>();
  const limitsOf = (day: string) => {
    const known = days.get(day);
    if (known) return known;
    const start = zonedTime.startOfDate(day, timeZone);
    const last = zonedTime.addCalendarDays(day, METRIC_LIMITS.paidAfterReminderDays);
    const limits = { day, start, last, from: zonedTime.addDays(start, 1, timeZone), until: zonedTime.startOfDate(zonedTime.addCalendarDays(last, 1), timeZone) };
    days.set(day, limits);
    return limits;
  };
  const facts: IFact[] = [];
  for (const range of ranges) {
    const buyers = new Map<string, { first: IReminder; paid: boolean; isOpen: boolean }>();
    let current: IDayLimits | undefined;
    for (const message of sent) {
      if (taken.has(String(message._id)) || !inRange({ at: message.occurredAt }, range)) continue;
      const buyerId = String(message.buyerId);
      // In order of time, so most are on the same day as the one before.
      if (!current || message.occurredAt < current.start || message.occurredAt >= current.from) current = limitsOf(zonedTime.calendarDate(message.occurredAt, timeZone));
      const { day, start, last, from, until } = current;
      const behind = (salesOf.get(buyerId) ?? []).filter((sale) => overdueOn(sale, day, start) > 0);
      if (!behind.length) continue;
      const paid = behind.some((sale) => paidOn.get(String(sale._id))?.some((paidAt) => paidAt >= from && paidAt < until));
      const isOpen = today <= last;
      const buyer = buyers.get(buyerId);
      if (!buyer) buyers.set(buyerId, { first: message, paid, isOpen });
      else Object.assign(buyer, { paid: buyer.paid || paid, isOpen: buyer.isOpen || isOpen });
    }
    for (const { first, paid, isOpen } of buyers.values()) {
      const fact = { id: first.buyerId, buyerId: first.buyerId, at: first.occurredAt, repId: String(first.authorUserId), isOpen };
      facts.push({ ...fact, metric: MetricKey.Reminded });
      if (paid) facts.push({ ...fact, metric: MetricKey.PaidAfterReminder });
    }
  }
  return facts;
};

// The facts behind the Collections section (16 §6), for one or more periods.
// `charted`: collected in these periods too, as their own facts.
export const readCollectionsFacts = async (ranges: IRange[], wanted: readonly MetricKey[], context: IContext, charted: IRange[] = []): Promise<{ facts: IFact[]; charted: IFact[] }> => {
  const { isCompany, isAddedUp, userId } = context;
  const wants = (metrics: readonly MetricKey[]) => metrics.some((metric) => wanted.includes(metric));
  // Money belongs to the buyer's rep now, so one person's is that of the
  // buyers they have now; the reminders are the ones they sent.
  const [theirs, sent] = await Promise.all([
    userId ? Buyer.find({ assignedUserId: userId }).setOptions({ withRemoved: true }).select("_id").batchSize(METRIC_LIMITS.readAtOnce).lean<{ _id: Types.ObjectId }[]>() : undefined,
    userId && wants(REMINDERS) ? readSent(ranges, userId) : undefined,
  ]);
  const buyerIds = theirs?.map((buyer) => buyer._id);
  const isTheirs = new Set(buyerIds?.map(String));
  const shared = readOnce(context, buyerIds && [...buyerIds, ...(sent ?? []).map((message) => message.buyerId)]);
  // A past day's balances are worked out from the books of every sale.
  const today = zonedTime.calendarDate(context.now, context.timeZone);
  const hasPast = wants(STANDING) && ranges.some((range) => range.to < today);
  const addUp = (periods: IRange[]) => collectedAddedUp(periods, { buyer: !isCompany && !userId, buyerIds });
  const [money, chart, reminded] = await Promise.all([
    Promise.all([
      wants([MetricKey.Collected]) ? (isAddedUp ? addUp(ranges) : collected(ranges)) : [],
      wants([MetricKey.Refunded]) ? refunded(ranges, context.currency, buyerIds) : [],
      wants(STANDING) ? standing(ranges, context, shared) : [],
      wants([MetricKey.WaitingToBeVerified]) ? waiting(shared) : [],
    ]).then((lists) => lists.flat().filter((fact) => wanted.includes(fact.metric))),
    charted.length ? addUp(charted) : [],
    wants(REMINDERS) ? (sent ? Promise.resolve(sent) : readSent(ranges)).then((messages) => reminders(ranges, messages, context, shared, hasPast)) : [],
  ]);
  const kept = reminded.filter((fact) => wanted.includes(fact.metric));
  if (isCompany) return { facts: [...money, ...kept], charted: chart };
  if (userId) {
    // Added up, they are only this person's already.
    const named = (fact: Money): IFact[] => (fact.count !== undefined || (fact.buyerId && isTheirs.has(String(fact.buyerId))) ? [{ ...fact, repId: userId }] : []);
    return { facts: [...money.flatMap(named), ...kept], charted: chart.flatMap(named) };
  }
  const ids = [...new Map([...money, ...chart].flatMap((fact) => (fact.buyerId ? [[String(fact.buyerId), fact.buyerId] as const] : []))).values()];
  const buyers = ids.length ? await Buyer.find({ _id: { $in: ids } }).setOptions({ withRemoved: true }).select("assignedUserId").batchSize(METRIC_LIMITS.readAtOnce).lean() : [];
  const repOf = new Map(buyers.map((buyer) => [String(buyer._id), buyer.assignedUserId && String(buyer.assignedUserId)]));
  const named = (fact: Money): IFact => ({ ...fact, repId: fact.buyerId && repOf.get(String(fact.buyerId)) });
  return { facts: [...money.map(named), ...kept], charted: chart.map(named) };
};
