import { Types } from "mongoose";
import { Buyer } from "../buyer/entity";
import { CONFIRMED, netOf, paidIn } from "../collections/collected";
import { IOverdueRow, overdueOf, splitCovered } from "../collections/overdue";
import { REFUNDED_TYPES } from "../ledger/constants";
import { readSaleBooks } from "../ledger/positions";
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
import { inRange } from "./period";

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
}

// A fact before anyone's name is on it: money belongs to the buyer's rep now.
type Money = Omit<IFact, "repId">;

const PAID_FIELDS = "paymentId currentBuyerId currentSaleId paidAt amountMinor reversedMinor";
const SALE_FIELDS = "buyerId saleDate cancelledAt currency";

// What several figures need, read once: the sales, their books, and the
// payments being checked.
const readOnce = (context: IContext) => {
  const once = <T>(read: () => Promise<T>) => {
    let kept: Promise<T> | undefined;
    // `.then`: a Mongoose query would run again at every await.
    return () => (kept ??= read().then((value) => value));
  };
  const sales = once(async () => {
    const rows = await Sale.find({ saleDate: { $lte: zonedTime.calendarDate(context.now, context.timeZone) } }).select(SALE_FIELDS).lean<ISaleRow[]>();
    checkCurrency(rows, context.currency);
    return rows;
  });
  return {
    sales,
    owedOn: once(async () => readSaleBooks(await sales(), context.now)),
    pending: once(() => PaymentState.find({ verificationStatus: VerificationStatus.PendingVerification }).select(PAID_FIELDS).lean<IPaid[]>()),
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
  const states = await PaymentState.find({ ...CONFIRMED, ...paidIn(ranges) }).select(PAID_FIELDS).lean<IPaid[]>();
  return states.map((state) => ({ metric: MetricKey.Collected, id: state.paymentId, paymentId: state.paymentId, buyerId: state.currentBuyerId, saleId: state.currentSaleId, at: state.paidAt, amountMinor: netOf(state) }));
};

// One fact per refund: it may take money from several places in the ledger.
const refunded = async (ranges: IRange[], currency: string): Promise<Money[]> => {
  const rows = await LedgerEntry.find({ $or: ranges.map((range) => ({ effectiveAt: { $gte: range.start, $lt: range.end } })), entryType: { $in: REFUNDED_TYPES } })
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
    past.length < ranges.length ? SaleAccount.find({ isActive: true, isFullyPaid: false }).select("saleId instalments balanceMinor").lean<ISaleAccount[]>() : [],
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
const reminders = async (ranges: IRange[], context: IContext, shared: Shared): Promise<IFact[]> => {
  const { timeZone } = context;
  const sent = await TimelineEvent.find({ kind: TimelineKind.ConversationMessage, direction: MessageDirection.Outbound, purpose: MessagePurpose.InstalmentOverdue, $or: ranges.map((range) => ({ occurredAt: { $gte: range.start, $lt: range.end } })) })
    .sort({ occurredAt: 1, _id: 1 })
    .select("buyerId occurredAt authorUserId")
    .lean<IReminder[]>();
  if (!sent.length) return [];
  const reminded = new Set(sent.map((message) => String(message.buyerId)));
  const [unsent, sales, owedOn] = await Promise.all([
    TimelineEvent.find({ eventType: SystemEventType.MessageMarkedNotSent, relatedEntityId: { $in: sent.map((message) => message._id) } }).select("relatedEntityId").lean<{ relatedEntityId: Types.ObjectId }[]>(),
    shared.sales().then((rows) => rows.filter((sale) => reminded.has(String(sale.buyerId)))),
    shared.owedOn(),
  ]);
  if (!sales.length) return [];
  const taken = new Set(unsent.map((event) => String(event.relatedEntityId)));
  const payments = await PaymentState.find({ ...CONFIRMED, currentSaleId: { $in: sales.map((sale) => sale._id) }, paidAt: { $gt: sent[0].occurredAt } }).select(PAID_FIELDS).lean<IPaid[]>();

  const [salesOf, paymentsOf] = [groupBy(sales, (sale) => String(sale.buyerId)), groupBy(payments, (payment) => String(payment.currentSaleId))];
  const today = zonedTime.calendarDate(context.now, timeZone);
  // Each day's own limits, worked out once however many were reminded on it.
  const days = new Map<string, { start: Date; last: string; from: Date; until: Date }>();
  const limitsOf = (day: string) => {
    const known = days.get(day);
    if (known) return known;
    const start = zonedTime.startOfDate(day, timeZone);
    const last = zonedTime.addCalendarDays(day, METRIC_LIMITS.paidAfterReminderDays);
    const limits = { start, last, from: zonedTime.addDays(start, 1, timeZone), until: zonedTime.startOfDate(zonedTime.addCalendarDays(last, 1), timeZone) };
    days.set(day, limits);
    return limits;
  };
  const facts: IFact[] = [];
  for (const range of ranges) {
    const buyers = new Map<string, { first: IReminder; paid: boolean; isOpen: boolean }>();
    for (const message of sent) {
      if (taken.has(String(message._id)) || !inRange({ at: message.occurredAt }, range)) continue;
      const day = zonedTime.calendarDate(message.occurredAt, timeZone);
      const { start, last, from, until } = limitsOf(day);
      const behind = (salesOf.get(String(message.buyerId)) ?? []).filter((sale) => owedOn(sale, day, start).overdueMinor > 0);
      if (!behind.length) continue;
      const paid = behind.flatMap((sale) => paymentsOf.get(String(sale._id)) ?? []).some((payment) => payment.paidAt >= from && payment.paidAt < until && netOf(payment) > 0);
      const isOpen = today <= last;
      const buyer = buyers.get(String(message.buyerId));
      if (!buyer) buyers.set(String(message.buyerId), { first: message, paid, isOpen });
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
export const readCollectionsFacts = async (ranges: IRange[], wanted: readonly MetricKey[], context: IContext): Promise<IFact[]> => {
  const shared = readOnce(context);
  const wants = (metrics: readonly MetricKey[]) => metrics.some((metric) => wanted.includes(metric));
  const [money, reminded] = await Promise.all([
    Promise.all([
      wants([MetricKey.Collected]) ? collected(ranges) : [],
      wants([MetricKey.Refunded]) ? refunded(ranges, context.currency) : [],
      wants(STANDING) ? standing(ranges, context, shared) : [],
      wants([MetricKey.WaitingToBeVerified]) ? waiting(shared) : [],
    ]).then((lists) => lists.flat().filter((fact) => wanted.includes(fact.metric))),
    wants(REMINDERS) ? reminders(ranges, context, shared) : [],
  ]);
  const kept = reminded.filter((fact) => wanted.includes(fact.metric));
  if (context.isCompany) return [...money, ...kept];
  const buyerIds = [...new Map(money.flatMap((fact) => (fact.buyerId ? [[String(fact.buyerId), fact.buyerId] as const] : []))).values()];
  const buyers = buyerIds.length ? await Buyer.find({ _id: { $in: buyerIds } }).setOptions({ withRemoved: true }).select("assignedUserId").lean() : [];
  const repOf = new Map(buyers.map((buyer) => [String(buyer._id), buyer.assignedUserId && String(buyer.assignedUserId)]));
  return [...money.map((fact) => ({ ...fact, repId: fact.buyerId && repOf.get(String(fact.buyerId)) })), ...kept];
};
