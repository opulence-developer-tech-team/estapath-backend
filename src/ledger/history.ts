import { Types } from "mongoose";
import { book } from "./book";
import { HistoryView } from "./enum";
import { CALENDAR_DATE } from "./constants";
import { IBuyerStatement, ILedgerRow, IPaymentPosition, ISalePosition, IScheduleRow, IStatementRecords } from "./interface";
import { Sale } from "../sale/entity";
import { Buyer } from "../buyer/entity";
import { ISale } from "../sale/interface";
import { ScheduleVersion } from "../scheduleVersion/entity";
import { IScheduleVersion } from "../scheduleVersion/interface";
import { Instalment } from "../instalment/entity";
import { Payment } from "../payment/entity";
import { PaymentEvent } from "../paymentEvent/entity";
import { PaymentEventType } from "../paymentEvent/enum";
import { IPayment } from "../payment/interface";
import { IPaymentEvent } from "../paymentEvent/interface";
import { LedgerEntry } from "../ledgerEntry/entity";
import { Organization } from "../organization/entity";
import { requestContext } from "../utils/requestContext";
import { zonedTime } from "../utils/zonedTime";
import { AppError } from "../utils/error";

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);

// The rows of each sale, or of each payment, in the order they were read.
const groupBy = <K extends string, T extends Partial<Record<K, Types.ObjectId>>>(rows: T[], key: K) => {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const id = String(row[key] ?? "");
    groups.set(id, [...(groups.get(id) ?? []), row]);
  }
  return groups;
};

/**
 * A sale's or a buyer's position on a past date (04 §2, example 8), from the
 * ledger alone. "As of D" covers the whole of day D in the organisation's
 * time zone.
 *   As recorded: entries recorded (createdAt) before the end of D, the
 *   schedule version created by then: what the books said on D.
 *   As corrected: entries whose business date (effectiveAt) is before the
 *   end of D, everything known today: the true position on D.
 * Overdue: owed on instalments due before D.
 */
class LedgerHistory {
  private field(view: HistoryView) {
    return view === HistoryView.AsRecorded ? "createdAt" : "effectiveAt";
  }

  private async endOf(asOf: string) {
    if (!CALENDAR_DATE.test(asOf)) throw new AppError(400, "The date must look like 2026-01-15.");
    const organization = await Organization.findById(requestContext.getOrganizationId()).lean();
    if (!organization) throw new AppError(404, "Organisation not found.");
    return zonedTime.addDays(zonedTime.startOfDate(asOf, organization.timezone), 1, organization.timezone);
  }

  public async salePosition(saleId: Types.ObjectId | string, asOf: string, view: HistoryView): Promise<ISalePosition> {
    const end = await this.endOf(asOf);
    const sale = await Sale.findById(saleId).setOptions({ withDeleted: true }).lean<ISale>();
    if (!sale) throw new AppError(404, "Sale not found.");
    return this.position(sale, asOf, end, view);
  }

  private async position(sale: ISale, asOf: string, end: Date, view: HistoryView): Promise<ISalePosition> {
    const versions = await ScheduleVersion.find({ saleId: sale._id }).sort({ version: 1 }).lean();
    const inForce = this.inForce(versions, end, view);
    const schedule = await Instalment.find({ _id: { $in: inForce.instalmentIds } }).lean();
    // One aggregation over the sale's entries, filtered by the view's date.
    const rows = await LedgerEntry.aggregate<ILedgerRow>([{ $match: { saleId: sale._id, [this.field(view)]: { $lt: end } } }]);
    return this.positionFrom(sale, inForce, schedule, rows, asOf, end, view);
  }

  // The schedule in force on D: the latest version by then (the first one
  // for a date before the sale).
  private inForce(versions: IScheduleVersion[], end: Date, view: HistoryView) {
    return [...versions].reverse().find((version) => version[this.field(view)].getTime() < end.getTime()) ?? versions[0];
  }

  // The arithmetic, on what was read.
  private positionFrom(sale: ISale, inForce: IScheduleVersion, schedule: IScheduleRow[], rows: ILedgerRow[], asOf: string, end: Date, view: HistoryView): ISalePosition {
    const isActive = !(sale.cancelledAt && sale.cancelledAt.getTime() < end.getTime());
    const figures = book.saleFigures(inForce._id, schedule, rows, isActive);

    const instalments = figures.instalments.map((row) => {
      const owedMinor = row.amountDueMinor - row.paidMinor;
      // Nothing is overdue on a sale cancelled by then.
      return { ...row, owedMinor, isOverdue: isActive && owedMinor > 0 && row.dueDate < asOf };
    });
    const overdue = instalments.filter((row) => row.isOverdue);
    return {
      saleId: String(sale._id),
      asOf,
      view,
      scheduleVersionId: String(inForce._id),
      instalments,
      dueMinor: sum(instalments.map((row) => row.amountDueMinor)),
      paidMinor: figures.paidMinor,
      balanceMinor: figures.balanceMinor,
      creditMinor: figures.creditMinor,
      overdueMinor: sum(overdue.map((row) => row.owedMinor)),
      overdueSince: overdue[0]?.dueDate,
      nextDueDate: isActive ? figures.nextDueDate : undefined,
      reversedMinor: figures.reversedMinor,
      refundedMinor: figures.refundedMinor,
      isFullyPaid: figures.isFullyPaid,
    };
  }

  // A buyer's statement on D: their sales' positions, the payments matched
  // to them (as recorded: by D; as corrected: today, if paid by D) with
  // each payment's figures, and every ledger line about them (example 9).
  public async buyerStatement(buyerId: Types.ObjectId | string, asOf: string, view: HistoryView): Promise<IBuyerStatement> {
    const end = await this.endOf(asOf);
    const buyer = new Types.ObjectId(String(buyerId));
    if (!(await Buyer.exists({ _id: buyer }).setOptions({ withDeleted: true }))) throw new AppError(404, "Buyer not found.");
    return (await this.work(buyer, asOf, end, view)).statement;
  }

  /**
   * The same statement, with the payments and events it was worked out from
   * (7b.5, 17 §A5), for a buyer the caller has already read.
   */
  public async statementWithRecords(buyerId: Types.ObjectId, asOf: string, view: HistoryView, timezone: string) {
    return this.work(buyerId, asOf, zonedTime.addDays(zonedTime.startOfDate(asOf, timezone), 1, timezone), view);
  }

  // Six reads, however many sales and payments there are (28 December 2026:
  // it was three for each sale and two for each payment). Only the reading
  // changed: the arithmetic is the same calls on the same rows.
  private async work(buyer: Types.ObjectId, asOf: string, end: Date, view: HistoryView): Promise<IStatementRecords> {
    const field = this.field(view);
    const [sales, paymentIds] = await Promise.all([
      Sale.find({ buyerId: buyer }).setOptions({ withDeleted: true }).sort({ createdAt: 1 }).lean<ISale[]>(),
      PaymentEvent.find({ buyerId: buyer, type: PaymentEventType.Matched }).distinct("paymentId"),
    ]);
    const known = sales.filter((sale) => (view === HistoryView.AsRecorded ? sale.createdAt.getTime() < end.getTime() : sale.saleDate <= asOf));
    const saleIds = known.map((sale) => sale._id);
    const organizationId = requestContext.getOrganizationId();
    const [versions, instalments, paid, entries] = await Promise.all([
      saleIds.length ? ScheduleVersion.find({ saleId: { $in: saleIds } }).sort({ version: 1 }).lean() : [],
      saleIds.length ? Instalment.find({ saleId: { $in: saleIds } }).lean() : [],
      // Each payment with its history.
      paymentIds.length
        ? Payment.aggregate<IPayment & { events: IPaymentEvent[] }>([
            { $match: { _id: { $in: paymentIds } } },
            { $sort: { paidAt: 1, _id: 1 } },
            { $lookup: { from: PaymentEvent.collection.name, localField: "_id", foreignField: "paymentId", pipeline: [{ $match: { organizationId } }, { $sort: { sequence: 1 } }], as: "events" } },
          ])
        : [],
      LedgerEntry.find({ $or: [{ buyerId: buyer }, { saleId: { $in: saleIds } }, { paymentId: { $in: paymentIds } }], [field]: { $lt: end } })
        .sort({ [field]: 1, _id: 1 })
        .lean<ILedgerRow[]>(),
    ]);

    const [rowsOf, entriesOf] = [groupBy(entries, "saleId"), groupBy(entries, "paymentId")];
    const positions = known.map((sale) => {
      const inForce = this.inForce(versions.filter((version) => String(version.saleId) === String(sale._id)), end, view);
      const ids = new Set(inForce.instalmentIds.map(String));
      return this.positionFrom(sale, inForce, instalments.filter((row) => ids.has(String(row._id))), rowsOf.get(String(sale._id)) ?? [], asOf, end, view);
    });

    const found: IPaymentPosition[] = [];
    for (const payment of paid) {
      const allEvents = payment.events;
      const seen = view === HistoryView.AsRecorded ? allEvents.filter((event) => event.createdAt.getTime() < end.getTime()) : allEvents;
      if (view === HistoryView.AsCorrected && payment.paidAt.getTime() >= end.getTime()) continue;
      if (String(book.matchTip(seen)?.buyerId ?? "") !== String(buyer)) continue;
      const figures = book.paymentFigures(payment.amountMinor, seen, entriesOf.get(String(payment._id)) ?? []);
      found.push({
        paymentId: String(payment._id),
        amountMinor: payment.amountMinor,
        paidAt: payment.paidAt,
        verificationStatus: figures.verificationStatus,
        confirmedMinor: figures.confirmedMinor,
        appliedMinor: figures.appliedMinor,
        creditMinor: figures.creditMinor,
        unappliedMinor: figures.unappliedMinor,
        reversedMinor: figures.reversedMinor,
        refundedMinor: figures.refundedMinor,
      });
    }

    const lines = entries.filter((row) => String(row.buyerId) === String(buyer));
    const total = (pick: (row: IPaymentPosition) => number) => sum(found.map(pick));
    const statement: IBuyerStatement = {
      buyerId: String(buyer),
      asOf,
      view,
      receivedMinor: total((row) => row.confirmedMinor),
      appliedMinor: total((row) => row.appliedMinor),
      creditMinor: total((row) => row.creditMinor),
      unappliedMinor: total((row) => row.unappliedMinor),
      reversedMinor: total((row) => row.reversedMinor),
      refundedMinor: total((row) => row.refundedMinor),
      sales: positions,
      payments: found,
      lines: lines.map((row) => ({
        entryId: String(row._id),
        paymentId: String(row.paymentId),
        saleId: row.saleId ? String(row.saleId) : undefined,
        entryType: row.entryType,
        amountMinor: row.amountMinor,
        effectiveAt: row.effectiveAt,
        createdAt: row.createdAt,
      })),
    };
    return { statement, payments: paid, events: paid.flatMap((payment) => payment.events) };
  }
}

export const ledgerHistory = new LedgerHistory();
