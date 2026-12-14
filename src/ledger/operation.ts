import crypto from "crypto";
import { ClientSession, Types } from "mongoose";
import { book, byDueDate } from "./book";
import { IEventRow, ILedgerRow, IScheduleRow } from "./interface";
import { INSTALMENT_LOTS } from "./constants";
import { Sale } from "../sale/entity";
import { ISale } from "../sale/interface";
import { ScheduleVersion } from "../scheduleVersion/entity";
import { Instalment } from "../instalment/entity";
import { SaleAccount } from "../saleAccount/entity";
import { ISaleFigures } from "../saleAccount/interface";
import { Payment } from "../payment/entity";
import { IPayment } from "../payment/interface";
import { PaymentEvent } from "../paymentEvent/entity";
import { IPaymentEvent } from "../paymentEvent/interface";
import { PaymentActorType } from "../paymentEvent/enum";
import { PaymentState } from "../paymentState/entity";
import { IPaymentState } from "../paymentState/interface";
import { LedgerEntry } from "../ledgerEntry/entity";
import { ILedgerEntry } from "../ledgerEntry/interface";
import { LedgerEntryType } from "../ledgerEntry/enum";
import { AppError, LockConflictError } from "../utils/error";
import { requestContext } from "../utils/requestContext";
import { IBuyer } from "../buyer/interface";

// What caused an entry: a payment event, a plan change, or an admin
// re-allocation (07 §5).
export interface IEntryCause {
  paymentEventId?: Types.ObjectId;
  scheduleVersionId?: Types.ObjectId;
  adminReallocationId?: Types.ObjectId;
  reason?: string;
}

export interface ISaleBook {
  sale: ISale;
  schedule: IScheduleRow[];
  scheduleVersionId: Types.ObjectId;
  accountVersion?: number;
  rows: ILedgerRow[];
  isNew: boolean;
}

export interface IPaymentBook {
  payment: IPayment;
  lastSequence: number;
  isDuplicateFlagged: boolean;
  events: IEventRow[];
  rows: ILedgerRow[];
  newEvents: number;
}

type EntryDraft = ILedgerRow & IEntryCause & { operationId: string; currency: string; createdBy: Types.ObjectId };
type EventDraft = Partial<IPaymentEvent> & IEventRow;

const key = (value: Types.ObjectId | string | undefined) => String(value ?? "");
// An adjustment never takes effect before the lot it adjusts (a reversal of
// money that was applied from credit dates from when the credit was applied).
const notBefore = (date: Date, lot: ILedgerRow) => (date.getTime() < lot.effectiveAt.getTime() ? lot.effectiveAt : date);
const BUG = "Ledger invariant broken";

// Splits an object into $set and $unset, so a field that is now empty is
// removed (Mongoose drops undefined values from $set).
const setOrUnset = (fields: Record<string, unknown>) => {
  const $set: Record<string, unknown> = {};
  const $unset: Record<string, 1> = {};
  for (const [name, value] of Object.entries(fields)) {
    if (value === undefined) $unset[name] = 1;
    else $set[name] = value;
  }
  return Object.keys($unset).length ? { $set, $unset } : { $set };
};

/**
 * One money operation (04 §3, 07 §10), inside the caller's transaction. It
 * reads every sale and payment it needs, appends events and entries in
 * memory, then finish() checks the invariants and writes everything: events,
 * entries, and each cache with its version in the filter (rule 7: every
 * sale and payment read is bumped, so two operations on the same figures
 * conflict and one re-runs with fresh reads).
 */
export class LedgerOperation {
  public readonly operationId = crypto.randomUUID();
  public readonly now = new Date();
  private readonly sales = new Map<string, ISaleBook>();
  private readonly payments = new Map<string, IPaymentBook>();
  private readonly entries: EntryDraft[] = [];
  private readonly events: EventDraft[] = [];
  // Buyers this operation has already read (Part B: the stage sync at the
  // end uses them instead of reading them again in the same transaction).
  private readonly buyers = new Map<string, IBuyer>();

  constructor(
    public readonly session: ClientSession,
    public readonly actorId: Types.ObjectId,
    public readonly currency: string
  ) {}

  // ---- reading -----------------------------------------------------------

  public rememberBuyer(buyer: IBuyer) {
    this.buyers.set(key(buyer._id), buyer);
  }

  public knownBuyer(buyerId: Types.ObjectId | string) {
    return this.buyers.get(key(buyerId));
  }

  public async sale(saleId: Types.ObjectId | string): Promise<ISaleBook> {
    const cached = this.sales.get(key(saleId));
    if (cached) return cached;
    // The sale, its current schedule, its account and its ledger rows in one
    // round trip (A3): a transaction's reads can't run side by side.
    if (!Types.ObjectId.isValid(saleId)) throw new AppError(404, "Sale not found.");
    const id = new Types.ObjectId(String(saleId));
    const organizationId = requestContext.getOrganizationId();
    const [found] = await Sale.aggregate<ISale & { version?: { _id: Types.ObjectId }; schedule: IScheduleRow[]; account: { version: number }[]; rows: ILedgerRow[] }>([
      { $match: { _id: id } },
      { $lookup: { from: ScheduleVersion.collection.name, localField: "currentScheduleVersionId", foreignField: "_id", pipeline: [{ $match: { organizationId } }], as: "version" } },
      { $set: { version: { $first: "$version" } } },
      { $lookup: { from: Instalment.collection.name, localField: "version.instalmentIds", foreignField: "_id", pipeline: [{ $match: { organizationId } }], as: "schedule" } },
      { $lookup: { from: SaleAccount.collection.name, pipeline: [{ $match: { organizationId, saleId: id } }, { $limit: 1 }], as: "account" } },
      { $lookup: { from: LedgerEntry.collection.name, pipeline: [{ $match: { organizationId, saleId: id } }], as: "rows" } },
    ]).session(this.session);
    if (!found) throw new AppError(404, "Sale not found.");
    const { version, schedule, account: [account], rows, ...saleFields } = found;
    const sale = Sale.hydrate(saleFields);
    if (!version || !account) throw new Error(`${BUG}: sale ${sale._id} has no schedule or account.`);
    const entry: ISaleBook = { sale, schedule, scheduleVersionId: version._id, accountVersion: account.version, rows, isNew: false };
    this.sales.set(key(saleId), entry);
    return entry;
  }

  // A sale created in this operation: its account is inserted by finish().
  public addNewSale(sale: ISale, scheduleVersionId: Types.ObjectId, schedule: IScheduleRow[]) {
    const entry: ISaleBook = { sale, schedule, scheduleVersionId, rows: [], isNew: true };
    this.sales.set(key(sale._id), entry);
    return entry;
  }

  public async payment(paymentId: Types.ObjectId | string): Promise<IPaymentBook> {
    const cached = this.payments.get(key(paymentId));
    if (cached) return cached;
    // The payment, its state, its history and its ledger rows in one round
    // trip (A3).
    if (!Types.ObjectId.isValid(paymentId)) throw new AppError(404, "Payment not found.");
    const id = new Types.ObjectId(String(paymentId));
    const organizationId = requestContext.getOrganizationId();
    const [found] = await Payment.aggregate<IPayment & { states: IPaymentState[]; events: IEventRow[]; rows: ILedgerRow[] }>([
      { $match: { _id: id } },
      { $lookup: { from: PaymentState.collection.name, pipeline: [{ $match: { organizationId, paymentId: id } }, { $limit: 1 }], as: "states" } },
      { $lookup: { from: PaymentEvent.collection.name, pipeline: [{ $match: { organizationId, paymentId: id } }, { $sort: { sequence: 1 } }], as: "events" } },
      { $lookup: { from: LedgerEntry.collection.name, pipeline: [{ $match: { organizationId, paymentId: id } }], as: "rows" } },
    ]).session(this.session);
    if (!found) throw new AppError(404, "Payment not found.");
    const { states: [state], events, rows, ...paymentFields } = found;
    const payment = Payment.hydrate(paymentFields);
    if (!state) throw new Error(`${BUG}: payment ${payment._id} has no state.`);
    const entry: IPaymentBook = { payment, lastSequence: state.lastSequence, isDuplicateFlagged: state.isDuplicateFlagged, events, rows, newEvents: 0 };
    this.payments.set(key(paymentId), entry);
    return entry;
  }

  public saleFigures(entry: ISaleBook): ISaleFigures {
    return book.saleFigures(entry.scheduleVersionId, entry.schedule, entry.rows, entry.sale.isActive);
  }

  public paymentFigures(entry: IPaymentBook) {
    return book.paymentFigures(entry.payment.amountMinor, entry.events, entry.rows);
  }

  public loadedSales() {
    return [...this.sales.values()];
  }

  // A payment's open lots, with their amounts still open.
  public openLots(entry: IPaymentBook) {
    const open = book.openAmounts(entry.rows);
    return entry.rows.filter((row) => book.isLot(row) && (open.get(key(row._id)) ?? 0) > 0).map((row) => ({ row, open: open.get(key(row._id)) as number }));
  }

  // ---- writing (in memory until finish) ------------------------------------

  public addEvent(entry: IPaymentBook, fields: Partial<IPaymentEvent>): IEventRow {
    entry.newEvents += 1;
    const event = {
      _id: new Types.ObjectId(),
      paymentId: entry.payment._id,
      sequence: entry.lastSequence + entry.newEvents,
      expectedInstalmentIds: [],
      actorType: PaymentActorType.User,
      actorUserId: this.actorId,
      effectiveAt: this.now,
      createdAt: this.now,
      ...fields,
    } as EventDraft;
    entry.events.push(event);
    this.events.push(event);
    return event;
  }

  public addEntry(fields: Omit<ILedgerRow, "_id" | "createdAt">, cause: IEntryCause) {
    const payment = this.payments.get(key(fields.paymentId));
    const sale = fields.saleId ? this.sales.get(key(fields.saleId)) : undefined;
    if (!payment || (fields.saleId && !sale)) throw new Error(`${BUG}: an entry for a payment or sale that was not read.`);
    if (fields.amountMinor <= 0) throw new Error(`${BUG}: an entry of ${fields.amountMinor}.`);
    const row: EntryDraft = {
      _id: new Types.ObjectId(),
      createdAt: this.now,
      operationId: this.operationId,
      currency: this.currency,
      createdBy: this.actorId,
      ...fields,
      ...cause,
    };
    this.entries.push(row);
    payment.rows.push(row);
    sale?.rows.push(row);
    return row;
  }

  // Rule 1: oldest owed instalment first; anything beyond the whole balance
  // becomes sale credit. Returns nothing; the entries are in memory.
  public allocate(paymentEntry: IPaymentBook, saleEntry: ISaleBook, amountMinor: number, cause: IEntryCause) {
    let left = amountMinor;
    const base = { buyerId: saleEntry.sale.buyerId, paymentId: paymentEntry.payment._id, saleId: saleEntry.sale._id, effectiveAt: paymentEntry.payment.paidAt };
    for (const instalment of this.saleFigures(saleEntry).instalments) {
      const take = Math.min(left, instalment.amountDueMinor - instalment.paidMinor);
      if (take <= 0) continue;
      this.addEntry({ ...base, entryType: LedgerEntryType.Allocation, instalmentId: instalment.instalmentId, amountMinor: take }, cause);
      left -= take;
      if (left === 0) return;
    }
    if (left > 0) this.addEntry({ ...base, entryType: LedgerEntryType.CreditCreated, amountMinor: left }, cause);
  }

  // Rule 2 (Q20): open sale credit goes to the oldest owed instalment, oldest
  // credit first. Only on an active sale.
  public async applyCredit(saleEntry: ISaleBook, cause: IEntryCause) {
    if (!saleEntry.sale.isActive) return;
    for (;;) {
      const owed = this.saleFigures(saleEntry).instalments.find((row) => row.paidMinor < row.amountDueMinor);
      if (!owed) return;
      const open = book.openAmounts(saleEntry.rows);
      const lot = saleEntry.rows
        .filter((row) => row.entryType === LedgerEntryType.CreditCreated && (open.get(key(row._id)) ?? 0) > 0)
        .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || key(a._id).localeCompare(key(b._id)))[0];
      if (!lot) return;
      await this.payment(lot.paymentId);
      const amountMinor = Math.min(open.get(key(lot._id)) as number, owed.amountDueMinor - owed.paidMinor);
      // credit_applied keeps the credit lot's payment (correction 7).
      this.addEntry(
        {
          buyerId: lot.buyerId,
          paymentId: lot.paymentId,
          saleId: saleEntry.sale._id,
          entryType: LedgerEntryType.CreditApplied,
          instalmentId: owed.instalmentId,
          adjustsEntryId: lot._id,
          amountMinor,
          effectiveAt: this.now,
        },
        cause
      );
    }
  }

  // Takes money out of a payment in the order of rules 3 and 4: unapplied
  // money, then credit lots (newest first), then instalment lots (latest
  // instalment first). Returns what is still left to take.
  public async takeFromPayment(
    entry: IPaymentBook,
    amountMinor: number,
    types: { unapplied: LedgerEntryType; credit: LedgerEntryType; instalment?: LedgerEntryType },
    effectiveAt: Date,
    cause: IEntryCause
  ) {
    let left = amountMinor;
    const figures = this.paymentFigures(entry);
    const fromUnapplied = Math.min(left, figures.unappliedMinor);
    if (fromUnapplied > 0) {
      if (!figures.currentBuyerId) throw new Error(`${BUG}: unapplied money with no buyer.`);
      this.addEntry({ buyerId: figures.currentBuyerId, paymentId: entry.payment._id, entryType: types.unapplied, amountMinor: fromUnapplied, effectiveAt }, cause);
      left -= fromUnapplied;
    }

    const newestFirst = (a: ILedgerRow, b: ILedgerRow) => b.createdAt.getTime() - a.createdAt.getTime() || key(b._id).localeCompare(key(a._id));
    const credit = this.openLots(entry).filter(({ row }) => row.entryType === LedgerEntryType.CreditCreated).sort((a, b) => newestFirst(a.row, b.row));
    for (const { row, open } of credit) {
      if (left === 0) break;
      const take = Math.min(left, open);
      await this.sale(row.saleId as Types.ObjectId);
      this.addEntry(
        { buyerId: row.buyerId, paymentId: row.paymentId, saleId: row.saleId, entryType: types.credit, adjustsEntryId: row._id, amountMinor: take, effectiveAt: notBefore(effectiveAt, row) },
        cause
      );
      left -= take;
    }

    if (types.instalment && left > 0) {
      const lots = this.openLots(entry).filter(({ row }) => INSTALMENT_LOTS.includes(row.entryType));
      const placed = [];
      for (const lot of lots) {
        const saleEntry = await this.sale(lot.row.saleId as Types.ObjectId);
        const instalment = saleEntry.schedule.find((row) => key(row._id) === key(lot.row.instalmentId));
        placed.push({ ...lot, dueDate: instalment?.dueDate ?? "", sequence: instalment?.sequence ?? -1 });
      }
      placed.sort((a, b) => b.dueDate.localeCompare(a.dueDate) || b.sequence - a.sequence || newestFirst(a.row, b.row));
      for (const { row, open } of placed) {
        if (left === 0) break;
        const take = Math.min(left, open);
        this.addEntry(
          {
            buyerId: row.buyerId,
            paymentId: row.paymentId,
            saleId: row.saleId,
            entryType: types.instalment,
            instalmentId: row.instalmentId,
            adjustsEntryId: row._id,
            amountMinor: take,
            effectiveAt: notBefore(effectiveAt, row),
          },
          cause
        );
        left -= take;
      }
    }
    return left;
  }

  // Releases every open lot of a payment to its unapplied money (a wrong
  // match corrected, or a confirmation corrected to a rejection), dated the
  // payment's paidAt (or the lot's date, if later). Returns the sales it
  // touched.
  public async releaseAll(entry: IPaymentBook, cause: IEntryCause) {
    const touched: ISaleBook[] = [];
    for (const { row, open } of this.openLots(entry)) {
      const saleEntry = await this.sale(row.saleId as Types.ObjectId);
      if (!touched.includes(saleEntry)) touched.push(saleEntry);
      const credit = row.entryType === LedgerEntryType.CreditCreated;
      this.addEntry(
        {
          buyerId: row.buyerId,
          paymentId: row.paymentId,
          saleId: row.saleId,
          entryType: credit ? LedgerEntryType.CreditReleased : LedgerEntryType.AllocationReleased,
          instalmentId: credit ? undefined : row.instalmentId,
          adjustsEntryId: row._id,
          amountMinor: open,
          effectiveAt: notBefore(entry.payment.paidAt, row),
        },
        cause
      );
    }
    return touched;
  }

  // ---- finishing -----------------------------------------------------------

  // The service checks of 07 §5, before anything is written: no lot below
  // zero, no instalment paid above its amount, every payment's unapplied
  // money zero or more.
  private check() {
    for (const entry of this.sales.values()) {
      for (const [lotId, open] of book.openAmounts(entry.rows)) if (open < 0) throw new Error(`${BUG}: lot ${lotId} below zero.`);
      for (const row of this.saleFigures(entry).instalments) {
        if (row.paidMinor > row.amountDueMinor) throw new Error(`${BUG}: instalment ${row.instalmentId} paid above its amount.`);
      }
    }
    for (const entry of this.payments.values()) {
      if (this.paymentFigures(entry).unappliedMinor < 0) throw new Error(`${BUG}: payment ${entry.payment._id} unapplied below zero.`);
    }
  }

  public async finish() {
    this.check();
    if (this.events.length) {
      await PaymentEvent.insertMany(this.events, { session: this.session, ordered: true }).catch((error) => {
        // Two operations computed the same sequence or chain key: re-run.
        if ((error as { code?: number })?.code === 11000) throw new LockConflictError("Payment event sequence taken.");
        throw error;
      });
    }
    if (this.entries.length) await LedgerEntry.insertMany(this.entries as Partial<ILedgerEntry>[], { session: this.session, ordered: true });

    for (const entry of this.payments.values()) {
      const { confirmedMinor: _confirmed, ...figures } = this.paymentFigures(entry);
      const result = await PaymentState.updateOne(
        { paymentId: entry.payment._id, lastSequence: entry.lastSequence },
        setOrUnset({ ...figures, lastSequence: entry.lastSequence + entry.newEvents, lastOperationId: this.operationId }),
        { session: this.session }
      );
      if (result.matchedCount !== 1) throw new LockConflictError(`Payment ${entry.payment._id} changed at the same moment.`);
    }

    for (const entry of this.sales.values()) {
      const figures = this.saleFigures(entry);
      if (entry.isNew) {
        // Inserted at version 1 when this operation also wrote entries for
        // it (example 9), otherwise at 0 (example 1).
        const version = entry.rows.length ? 1 : 0;
        await SaleAccount.create([{ saleId: entry.sale._id, version, currency: this.currency, ...figures, lastOperationId: this.operationId }], { session: this.session });
        continue;
      }
      const version = entry.accountVersion as number;
      const result = await SaleAccount.updateOne(
        { saleId: entry.sale._id, version },
        setOrUnset({ ...figures, version: version + 1, lastOperationId: this.operationId }),
        { session: this.session }
      );
      if (result.matchedCount !== 1) throw new LockConflictError(`Sale ${entry.sale._id} changed at the same moment.`);
    }
  }

  public writtenEntries() {
    return this.entries;
  }

  public writtenEvents() {
    return this.events;
  }
}

export { byDueDate };
