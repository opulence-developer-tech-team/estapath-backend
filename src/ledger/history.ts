import { Types } from "mongoose";
import { book } from "./book";
import { HistoryView } from "./enum";
import { CALENDAR_DATE } from "./constants";
import { IBuyerStatement, IEventRow, ILedgerRow, IPaymentPosition, ISalePosition } from "./interface";
import { Sale } from "../sale/entity";
import { Buyer } from "../buyer/entity";
import { ISale } from "../sale/interface";
import { ScheduleVersion } from "../scheduleVersion/entity";
import { Instalment } from "../instalment/entity";
import { Payment } from "../payment/entity";
import { PaymentEvent } from "../paymentEvent/entity";
import { PaymentEventType } from "../paymentEvent/enum";
import { LedgerEntry } from "../ledgerEntry/entity";
import { Organization } from "../organization/entity";
import { requestContext } from "../utils/requestContext";
import { zonedTime } from "../utils/zonedTime";
import { AppError } from "../utils/error";

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);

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
    const field = this.field(view);
    // The schedule in force on D: the latest version by then (the first one
    // for a date before the sale).
    const versions = await ScheduleVersion.find({ saleId: sale._id }).sort({ version: 1 }).lean();
    const inForce = [...versions].reverse().find((version) => version[field].getTime() < end.getTime()) ?? versions[0];
    const schedule = await Instalment.find({ _id: { $in: inForce.instalmentIds } }).lean();
    // One aggregation over the sale's entries, filtered by the view's date.
    const rows = await LedgerEntry.aggregate<ILedgerRow>([{ $match: { saleId: sale._id, [field]: { $lt: end } } }]);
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
    const field = this.field(view);
    const buyer = new Types.ObjectId(String(buyerId));
    if (!(await Buyer.exists({ _id: buyer }).setOptions({ withDeleted: true }))) throw new AppError(404, "Buyer not found.");

    const sales = await Sale.find({ buyerId: buyer }).setOptions({ withDeleted: true }).sort({ createdAt: 1 }).lean<ISale[]>();
    const known = sales.filter((sale) => (view === HistoryView.AsRecorded ? sale.createdAt.getTime() < end.getTime() : sale.saleDate <= asOf));
    const positions: ISalePosition[] = [];
    for (const sale of known) positions.push(await this.position(sale, asOf, end, view));

    const paymentIds = await PaymentEvent.find({ buyerId: buyer, type: PaymentEventType.Matched }).distinct("paymentId");
    const payments: IPaymentPosition[] = [];
    for (const payment of await Payment.find({ _id: { $in: paymentIds } }).sort({ paidAt: 1, _id: 1 }).lean()) {
      const allEvents = await PaymentEvent.find({ paymentId: payment._id }).sort({ sequence: 1 }).lean<IEventRow[]>();
      const events = view === HistoryView.AsRecorded ? allEvents.filter((event) => event.createdAt.getTime() < end.getTime()) : allEvents;
      if (view === HistoryView.AsCorrected && payment.paidAt.getTime() >= end.getTime()) continue;
      if (String(book.matchTip(events)?.buyerId ?? "") !== String(buyer)) continue;
      const rows = await LedgerEntry.find({ paymentId: payment._id, [field]: { $lt: end } }).lean<ILedgerRow[]>();
      const figures = book.paymentFigures(payment.amountMinor, events, rows);
      payments.push({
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

    const lines = await LedgerEntry.find({ buyerId: buyer, [field]: { $lt: end } })
      .sort({ [field]: 1, _id: 1 })
      .lean<ILedgerRow[]>();
    const total = (pick: (row: IPaymentPosition) => number) => sum(payments.map(pick));
    return {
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
      payments,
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
  }
}

export const ledgerHistory = new LedgerHistory();
