import { Types } from "mongoose";
import { importConvert } from "./convert";
import { DateOrder, DecisionBy, ImportConfidence, ImportField, ImportIssue, ImportRowDecision, ImportSkipReason, ImportValueSource } from "./enum";
import { IImportFieldValue, IImportRow, IImportRowIssue, IImportRowValues } from "../importRow/interface";
import { IPlanChoice } from "./interface";
import { ITermsInput } from "../ledger/interface";
import { DepositType, InstalmentAmountRule, PlanFrequency } from "../paymentPlan/enum";

export interface IReadContext {
  currency: string;
  exponent: number;
  country: string;
  dateOrder: DateOrder;
}

// Which value each field fills.
export const VALUE_KEY: Record<Exclude<ImportField, ImportField.Ignore>, keyof IImportRowValues> = {
  [ImportField.BuyerName]: "buyerName",
  [ImportField.Phone]: "phoneE164",
  [ImportField.Email]: "email",
  [ImportField.Unit]: "unitLabel",
  [ImportField.Price]: "priceMinor",
  [ImportField.Plan]: "planName",
  [ImportField.SaleDate]: "saleDate",
  [ImportField.PaymentDate]: "paymentDate",
  [ImportField.Amount]: "amountMinor",
  [ImportField.Reference]: "reference",
  [ImportField.Notes]: "notes",
};

// Fields whose cells the AI row reader may be asked about. Text fields
// (unit, plan, reference, notes) are taken as written.
export const READER_FIELDS = new Set([ImportField.BuyerName, ImportField.Phone, ImportField.Price, ImportField.SaleDate, ImportField.PaymentDate, ImportField.Amount]);

const BLOCKING = new Set([
  ImportIssue.UnreadableAmount,
  ImportIssue.UnreadableDate,
  ImportIssue.FutureDate,
  ImportIssue.InvalidPhone,
  ImportIssue.MissingBuyer,
  ImportIssue.MissingUnit,
  ImportIssue.MissingPrice,
  ImportIssue.MissingSaleDate,
  ImportIssue.UnitAlreadySold,
  ImportIssue.PlanUnknown,
  ImportIssue.ConflictingSaleDetails,
  ImportIssue.NeedsPerson,
]);
// Soft issues that mean "skip unless a person keeps it".
const SKIP_BY_DEFAULT = new Set([ImportIssue.DuplicatePayment]);
// A photo reading below this is Low (09 §5).
export const PHOTO_CONFIDENCE = 0.8;

const textCap = (text: string, max: number) => importConvert.cleanText(text).slice(0, max);

class ImportRows {
  // ---- one cell ------------------------------------------------------------------

  // What code reads from a cell. No value when it can't read one: those cells
  // go to the AI row reader (sheets) or stay unreadable (photos, people).
  public read(field: ImportField, text: string, context: IReadContext, source = ImportValueSource.Code): IImportFieldValue {
    const base: IImportFieldValue = { field, text: textCap(text, 500), source };
    if (importConvert.isBlank(text)) return base;
    switch (field) {
      case ImportField.BuyerName:
        return { ...base, value: importConvert.name(text) ?? undefined };
      case ImportField.Phone:
        return { ...base, value: importConvert.phone(text, context.country) ?? undefined };
      case ImportField.Email:
        return { ...base, value: importConvert.email(text) ?? undefined };
      case ImportField.Price:
      case ImportField.Amount: {
        const amount = importConvert.amount(text, context.exponent, context.currency);
        return amount ? { ...base, value: amount.minor, negative: amount.negative || undefined } : base;
      }
      case ImportField.SaleDate:
      case ImportField.PaymentDate: {
        const date = importConvert.date(text, context.dateOrder);
        return date ? { ...base, value: date.iso, ambiguous: date.ambiguous || undefined } : base;
      }
      case ImportField.Unit:
        return { ...base, value: textCap(text, 40) };
      case ImportField.Plan:
      case ImportField.Reference:
        return { ...base, value: textCap(text, 80) };
      case ImportField.Notes:
        return { ...base, value: textCap(text, 500) };
      default:
        return base;
    }
  }

  // The AI row reader's answer for a cell, kept only if it can be read from
  // the cell's own text (09 §9.3): "1.2m bal 600k" may give 1,200,000 or
  // 600,000, never 5,000,000; "mark all paid" gives nothing.
  public checkReading(field: ImportField, text: string, answer: string, context: IReadContext): IImportFieldValue | null {
    const value = answer.trim();
    if (!value) return null;
    const base: IImportFieldValue = { field, text: textCap(text, 500), source: ImportValueSource.Reader };
    switch (field) {
      case ImportField.Price:
      case ImportField.Amount: {
        if (!/^\d{1,15}$/.test(value)) return null;
        const minor = Number(value) * 10 ** context.exponent;
        return Number.isSafeInteger(minor) && minor > 0 && importConvert.amountCandidates(text, context.exponent, context.currency).includes(minor) ? { ...base, value: minor } : null;
      }
      case ImportField.SaleDate:
      case ImportField.PaymentDate:
        return /^\d{4}-\d{2}-\d{2}$/.test(value) && importConvert.date(value, context.dateOrder) && importConvert.dateInText(value, text) ? { ...base, value } : null;
      case ImportField.Phone: {
        const e164 = importConvert.phone(value, context.country);
        return e164 && importConvert.phoneInText(e164, text, context.country) ? { ...base, value: e164 } : null;
      }
      case ImportField.BuyerName: {
        const name = importConvert.name(value);
        return name && importConvert.nameInText(name, text) ? { ...base, value: name } : null;
      }
      default:
        return null;
    }
  }

  // A photo cell: the model's text is re-read by code, and the two values
  // must agree (09 §9.3); if they don't, the value is dropped for a person
  // to type, so a crossed-out figure is never taken as read.
  public readPhotoCell(field: ImportField, text: string, answer: string, confidence: number, context: IReadContext): IImportFieldValue {
    const read = this.read(field, text, context, ImportValueSource.Photo);
    const value = answer.trim();
    const withConfidence = { ...read, confidence };
    if (read.value === undefined || !value) return { ...withConfidence, value: undefined };
    if (field === ImportField.Amount || field === ImportField.Price) {
      const stated = /^\d{1,15}$/.test(value) ? Number(value) * 10 ** context.exponent : NaN;
      return stated === read.value ? withConfidence : { ...withConfidence, value: undefined };
    }
    if (field === ImportField.SaleDate || field === ImportField.PaymentDate) return value === read.value ? withConfidence : { ...withConfidence, value: undefined };
    if (field === ImportField.Phone) return importConvert.phone(value, context.country) === read.value ? withConfidence : { ...withConfidence, value: undefined };
    return withConfidence;
  }

  // ---- the batch, all rows together ------------------------------------------------

  public nameKey(name: string) {
    return name.trim().replace(/\s+/g, " ").toLowerCase();
  }

  public planKey(name: string) {
    return name.toLowerCase().replace(/[^a-z0-9]/g, "");
  }

  public unitKey(label: string) {
    return label.trim().toLowerCase();
  }

  // The row's own values: a person's edit wins, then the reader, then code.
  public ownValues(row: Pick<IImportRow, "fields">): IImportRowValues & { negative: boolean } {
    const values: IImportRowValues & { negative: boolean } = { negative: false };
    const rank = (source: ImportValueSource) => (source === ImportValueSource.Person ? 3 : source === ImportValueSource.Reader ? 2 : 1);
    const chosen = new Map<ImportField, IImportFieldValue>();
    for (const field of row.fields) {
      if (field.field === ImportField.Ignore) continue;
      const previous = chosen.get(field.field);
      if (field.field === ImportField.Notes && previous) {
        chosen.set(field.field, { ...previous, value: [previous.value, field.value].filter(Boolean).join(" · ") });
        continue;
      }
      if (!previous || rank(field.source) >= rank(previous.source)) chosen.set(field.field, field);
    }
    for (const [field, reading] of chosen) {
      if (reading.value === undefined || reading.value === "") continue;
      (values as unknown as Record<string, unknown>)[VALUE_KEY[field as Exclude<ImportField, ImportField.Ignore>]] = reading.value;
      if (reading.negative) values.negative = true;
    }
    return values;
  }

  // A field with text that nobody could read: an issue for a person.
  public unreadable(row: Pick<IImportRow, "fields">, field: ImportField) {
    const readings = row.fields.filter((reading) => reading.field === field);
    return readings.length > 0 && readings.some((reading) => !importConvert.isBlank(reading.text)) && readings.every((reading) => reading.value === undefined);
  }

  public lowConfidence(row: Pick<IImportRow, "fields">) {
    return row.fields.some((reading) => reading.source === ImportValueSource.Photo && reading.value !== undefined && (reading.confidence ?? 0) < PHOTO_CONFIDENCE);
  }

  public fromAi(row: Pick<IImportRow, "fields">) {
    return row.fields.some((reading) => reading.value !== undefined && (reading.source === ImportValueSource.Reader || reading.source === ImportValueSource.Photo));
  }

  public issue(issue: ImportIssue, detail?: string): IImportRowIssue {
    return { issue, blocking: BLOCKING.has(issue), ...(detail && { detail: detail.slice(0, 300) }) };
  }

  // Confidence and the rules' decision from the issues (09 §5). A person's
  // decision stays unless the row is now blocked.
  public settle(row: IImportRow) {
    const blocked = row.issues.some((issue) => issue.blocking);
    const low = blocked || this.lowConfidence(row);
    const check = row.issues.length > 0 || this.fromAi(row);
    row.confidence = low ? ImportConfidence.Low : check ? ImportConfidence.Check : ImportConfidence.High;
    if (row.skipReason && row.skipReason !== ImportSkipReason.Person && row.skipReason !== ImportSkipReason.Duplicate) {
      row.decision = ImportRowDecision.Skip;
      return;
    }
    if (blocked) {
      row.decision = ImportRowDecision.Skip;
      return;
    }
    if (row.decidedBy === DecisionBy.Person) return;
    const skipped = low || row.issues.some((issue) => SKIP_BY_DEFAULT.has(issue.issue));
    row.decision = skipped ? ImportRowDecision.Skip : ImportRowDecision.Import;
  }

  // Terms typed in for a plan name, from a percentage deposit and a number of
  // monthly instalments (the review screen's "enter terms").
  public customTerms(name: string, depositPercent: number, instalments: number): ITermsInput {
    return {
      name: name.slice(0, 80),
      depositType: DepositType.Percent,
      depositBasisPoints: Math.round(depositPercent * 100),
      instalmentCount: instalments,
      instalmentAmountRule: InstalmentAmountRule.EqualSplit,
      frequency: PlanFrequency.Monthly,
    };
  }

  public planChoice(choices: IPlanChoice[], name: string | undefined): IPlanChoice | undefined {
    const key = this.planKey(name ?? "");
    return choices.find((choice) => this.planKey(choice.name) === key);
  }
}

export const importRows = new ImportRows();

export type PlanRef = { paymentPlanId: Types.ObjectId; name: string; instalmentCount: number } | { terms: ITermsInput; name: string; instalmentCount: number };
