import { Types } from "mongoose";
import { Buyer } from "../buyer/entity";
import { IBuyer } from "../buyer/interface";
import { Campaign } from "../campaign/entity";
import { moneyUtil } from "../utils/money";
import {
  BUYER_EXPORT_COLUMNS,
  CSV_LINE_END,
  FORMULA_START,
  LOST_REASON_EXPORT_LABELS,
  SOURCE_EXPORT_LABELS,
  STAGE_EXPORT_LABELS,
} from "./constants";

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

  public header() {
    return this.row([...BUYER_EXPORT_COLUMNS]);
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

  public newExportId() {
    return new Types.ObjectId();
  }
}

export const exportService = new ExportService();
