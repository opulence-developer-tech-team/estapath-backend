import { Types } from "mongoose";
import { Buyer } from "../buyer/entity";
import { IBuyer } from "../buyer/interface";
import { Campaign } from "../campaign/entity";
import { moneyUtil } from "../utils/money";
import { zonedTime } from "../utils/zonedTime";
import { Payment } from "../payment/entity";
import { IPayment, IPublicPayment } from "../payment/interface";
import { paymentService } from "../payment/service";
import { PaymentState } from "../paymentState/entity";
import { Sale } from "../sale/entity";
import { ISale, IPublicSale } from "../sale/interface";
import { saleService } from "../sale/service";
import {
  ANONYMISED_EXPORT_LABEL,
  BUYER_EXPORT_COLUMNS,
  CSV_LINE_END,
  EXPORT_BATCH,
  FORMULA_START,
  LOST_REASON_EXPORT_LABELS,
  METHOD_EXPORT_LABELS,
  PAYMENT_EXPORT_COLUMNS,
  PAYMENT_STATUS_EXPORT_LABELS,
  SALE_EXPORT_COLUMNS,
  SALE_STATUS_EXPORT_LABELS,
  SOURCE_EXPORT_LABELS,
  STAGE_EXPORT_LABELS,
} from "./constants";
import { IExportPaymentsQuery } from "./interface";

type Cell = string | number | boolean | Date | null | undefined;
type BuyerRow = Omit<IBuyer, "softDelete">;

export interface IBuyerExportContext {
  timezone: string;
  team: Map<string, string>;
  campaigns: Map<string, string>;
}

// CSV as RFC 4180 reads it, safe to open in a spreadsheet: a cell a
// spreadsheet would run as a formula gets a leading apostrophe; a cell with
// a comma, quote or line break is quoted, its quotes doubled.
class ExportService {
  public cell(value: string) {
    const text = FORMULA_START.test(value) ? `'${value}` : value;
    return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  }

  public row(values: string[]) {
    return values.map((value) => this.cell(value)).join(",") + CSV_LINE_END;
  }

  public header(columns: readonly string[] = BUYER_EXPORT_COLUMNS) {
    return this.row([...columns]);
  }

  // "2026-12-05 14:30" in the organisation's time zone (sorts as text too).
  public dateTime(value: Date | undefined, timezone: string) {
    if (!value) return "";
    const parts = Object.fromEntries(
      new Intl.DateTimeFormat("en-CA", {
        timeZone: timezone,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
      })
        .formatToParts(value)
        .map((part) => [part.type, part.value])
    );
    return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}`;
  }

  // A plain decimal a spreadsheet reads as a number: 1500000.00.
  public amount(minor: number | undefined, currency: string | undefined) {
    if (minor === undefined || !currency) return "";
    const exponent = moneyUtil.exponent(currency);
    return (minor / 10 ** exponent).toFixed(exponent);
  }

  private text(value: Cell) {
    if (value === undefined || value === null) return "";
    if (typeof value === "boolean") return value ? "On" : "Off";
    return String(value);
  }

  public buyerRow(buyer: BuyerRow, context: IBuyerExportContext) {
    return this.row(
      [
        buyer.name,
        buyer.phoneE164,
        STAGE_EXPORT_LABELS[buyer.stage],
        SOURCE_EXPORT_LABELS[buyer.source],
        buyer.campaignId ? context.campaigns.get(String(buyer.campaignId)) : "",
        buyer.assignedUserId ? context.team.get(String(buyer.assignedUserId)) : "",
        buyer.nextAction,
        this.dateTime(buyer.nextActionAt, context.timezone),
        this.dateTime(buyer.lastContactAt, context.timezone),
        this.dateTime(buyer.enquiredAt, context.timezone),
        buyer.lostReason ? LOST_REASON_EXPORT_LABELS[buyer.lostReason] : "",
        buyer.city,
        buyer.countryCode,
        this.amount(buyer.budgetMinMinor, buyer.currency),
        this.amount(buyer.budgetMaxMinor, buyer.currency),
        buyer.budgetMinMinor !== undefined || buyer.budgetMaxMinor !== undefined ? buyer.currency : "",
        buyer.interests?.notes,
        buyer.salesAutomation,
        buyer.paymentReminders,
        this.dateTime(buyer.updatedAt, context.timezone),
      ].map((value) => this.text(value))
    );
  }

  public async countBuyers(filter: Record<string, unknown>) {
    return Buyer.countDocuments(filter);
  }

  // Read in batches from a cursor, so a large export never sits in memory.
  public buyerCursor(filter: Record<string, unknown>) {
    return Buyer.find(filter).sort({ updatedAt: -1, _id: -1 }).lean<BuyerRow[]>().cursor({ batchSize: 500 });
  }

  // "Name (REF)" for every campaign, removed ones included.
  public async campaignLabels() {
    const campaigns = await Campaign.find().setOptions({ withDeleted: true }).select("name refCode").lean();
    return new Map(campaigns.map((campaign) => [String(campaign._id), `${campaign.name} (${campaign.refCode})`]));
  }

  // ---- payments and sales (P4-S4) ----

  // A cursor's documents in groups, so each group's names are looked up once.
  private async *batches<T>(cursor: AsyncIterable<T>) {
    let batch: T[] = [];
    for await (const doc of cursor) {
      batch.push(doc);
      if (batch.length === EXPORT_BATCH) {
        yield batch;
        batch = [];
      }
    }
    if (batch.length) yield batch;
  }

  // The payments this person sees (a rep: their buyers'), by the date paid.
  public paymentFilter(repBuyers: Types.ObjectId[] | null, query: IExportPaymentsQuery, timezone: string) {
    const paidAt = {
      ...(query.from && { $gte: zonedTime.startOfDate(query.from, timezone) }),
      ...(query.to && { $lt: zonedTime.startOfDate(zonedTime.addCalendarDays(query.to, 1), timezone) }),
    };
    return { ...(repBuyers && { currentBuyerId: { $in: repBuyers } }), ...(Object.keys(paidAt).length && { paidAt }) };
  }

  public async countPayments(filter: Record<string, unknown>) {
    return PaymentState.countDocuments(filter);
  }

  // Newest payment first, each as the payment screens show it.
  public async *payments(filter: Record<string, unknown>): AsyncGenerator<IPublicPayment[]> {
    const cursor = PaymentState.find(filter).sort({ paidAt: -1, _id: -1 }).select("paymentId").lean().cursor({ batchSize: EXPORT_BATCH });
    for await (const states of this.batches(cursor)) {
      const payments = await Payment.find({ _id: { $in: states.map((state) => state.paymentId) } }).lean<IPayment[]>();
      const order = new Map(states.map((state, index) => [String(state.paymentId), index]));
      payments.sort((a, b) => order.get(String(a._id))! - order.get(String(b._id))!);
      yield paymentService.load(payments);
    }
  }

  public paymentRow(payment: IPublicPayment, timezone: string) {
    const sender = payment.sender.isAnonymised ? { name: ANONYMISED_EXPORT_LABEL, bank: ANONYMISED_EXPORT_LABEL } : payment.sender;
    return this.row(
      [
        this.dateTime(payment.paidAt, timezone).slice(0, 10),
        this.amount(payment.amountMinor, payment.currency),
        payment.currency,
        PAYMENT_STATUS_EXPORT_LABELS[payment.status],
        METHOD_EXPORT_LABELS[payment.method] ?? payment.method,
        payment.reference,
        payment.buyer?.name,
        payment.sale?.unitLabel,
        sender.name,
        sender.bank,
        this.amount(payment.appliedMinor, payment.currency),
        this.amount(payment.creditMinor, payment.currency),
        this.amount(payment.unappliedMinor, payment.currency),
        this.amount(payment.reversedMinor, payment.currency),
        this.amount(payment.refundedMinor, payment.currency),
        payment.possibleDuplicates.length > 0 ? "Yes" : "",
        payment.recordedBy.name,
        this.dateTime(payment.createdAt, timezone),
      ].map((value) => this.text(value))
    );
  }

  // The sales this person sees (a rep: their buyers'), active first.
  public saleFilter(repBuyers: Types.ObjectId[] | null) {
    return repBuyers ? { buyerId: { $in: repBuyers } } : {};
  }

  public async countSales(filter: Record<string, unknown>) {
    return Sale.countDocuments(filter);
  }

  // Each sale with its figures on today's date, and the buyer's phone and rep.
  public async *sales(filter: Record<string, unknown>, timezone: string) {
    const today = saleService.today(timezone);
    const cursor = Sale.find(filter).sort({ isActive: -1, saleDate: -1, _id: -1 }).lean<ISale[]>().cursor({ batchSize: EXPORT_BATCH });
    for await (const sales of this.batches<ISale>(cursor)) {
      const [rows, buyers] = await Promise.all([
        saleService.load(sales, today),
        Buyer.find({ _id: { $in: sales.map((sale) => sale.buyerId) } }).setOptions({ withDeleted: true }).select("phoneE164 assignedUserId").lean(),
      ]);
      yield { rows, today, buyers: new Map(buyers.map((buyer) => [String(buyer._id), buyer])) };
    }
  }

  public saleRow(sale: IPublicSale, today: string, buyer: { phoneE164?: string; assignedUserId?: Types.ObjectId } | undefined, team: Map<string, string>, timezone: string) {
    const { figures, currency } = sale;
    return this.row(
      [
        sale.buyer.name,
        buyer?.phoneE164,
        sale.unit.label,
        sale.unit.details,
        sale.estate.name,
        buyer?.assignedUserId ? team.get(String(buyer.assignedUserId)) : "",
        sale.saleDate,
        sale.plan.name,
        currency,
        this.amount(sale.priceMinor, currency),
        SALE_STATUS_EXPORT_LABELS[sale.status],
        this.amount(figures.paidMinor, currency),
        this.amount(figures.balanceMinor, currency),
        sale.isActive ? this.amount(figures.overdueMinor, currency) : "",
        sale.isActive ? figures.overdueSince : "",
        sale.isActive && figures.overdueSince ? zonedTime.daysBetween(figures.overdueSince, today) : "",
        sale.isActive ? figures.nextDueDate : "",
        sale.isActive ? this.amount(figures.nextDueMinor, currency) : "",
        this.amount(figures.creditMinor, currency),
        this.amount(figures.reversedMinor, currency),
        this.amount(figures.refundedMinor, currency),
        this.dateTime(sale.cancelledAt, timezone).slice(0, 10),
        sale.cancelReason,
      ].map((value) => this.text(value))
    );
  }

  public paymentHeader() {
    return this.header(PAYMENT_EXPORT_COLUMNS);
  }

  public saleHeader() {
    return this.header(SALE_EXPORT_COLUMNS);
  }

  public newExportId() {
    return new Types.ObjectId();
  }
}

export const exportService = new ExportService();
