import { Types } from "mongoose";
import { book } from "./book";
import { ILedgerRow, IScheduleRow } from "./interface";
import { Instalment } from "../instalment/entity";
import { LedgerEntry } from "../ledgerEntry/entity";
import { ISale } from "../sale/interface";
import { ISaleFigures } from "../saleAccount/interface";
import { ScheduleVersion } from "../scheduleVersion/entity";
import { zonedTime } from "../utils/zonedTime";

type SaleDates = Pick<ISale, "_id" | "saleDate" | "cancelledAt">;

interface IVersion {
  _id: Types.ObjectId;
  effectiveAt: Date;
  // Missing when it is the sale's only version: then every instalment is on it.
  instalmentIds?: Types.ObjectId[];
}

interface IDated extends ILedgerRow {
  effectiveAt: Date;
}

export interface IOwed {
  balanceMinor: number;
  overdueMinor: number;
}

// In one answer, not 101 and then the rest: one trip fewer for each read.
const READ_AT_ONCE = 100_000;

const NOTHING: IOwed = { balanceMinor: 0, overdueMinor: 0 };

const groupBySale = <T extends { saleId?: Types.ObjectId }>(rows: T[]) => {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const key = String(row.saleId);
    const group = groups.get(key);
    if (group) group.push(row);
    else groups.set(key, [row]);
  }
  return groups;
};

// What a sale's schedules, instalments and entries say, in few queries however
// many sales. `dueBefore`: only instalments due before this day, and no balance
// can be worked out from them.
const readRecords = async (sales: SaleDates[], before: Date, dueBefore?: string) => {
  const saleIds = sales.map((sale) => sale._id);
  const [schedules, instalments, entries] = saleIds.length
    ? await Promise.all([
        // Every instalment is on the version that added it, so a sale with one
        // version has them all on it, and only the others' lists are needed.
        ScheduleVersion.aggregate<{ _id: Types.ObjectId; versions: IVersion[] }>([
          { $match: { saleId: { $in: saleIds } } },
          { $sort: { saleId: 1, version: 1 } },
          { $group: { _id: "$saleId", versions: { $push: { _id: "$_id", effectiveAt: "$effectiveAt", instalmentIds: "$instalmentIds" } } } },
          { $set: { versions: { $cond: [{ $eq: [{ $size: "$versions" }, 1] }, { $map: { input: "$versions", as: "only", in: { _id: "$$only._id", effectiveAt: "$$only.effectiveAt" } } }, "$versions"] } } },
        ]).option({ batchSize: READ_AT_ONCE }),
        Instalment.find({ saleId: { $in: saleIds }, ...(dueBefore && { dueDate: { $lt: dueBefore } }) }).select("saleId sequence dueDate amountDueMinor").batchSize(READ_AT_ONCE).lean<(IScheduleRow & { saleId: Types.ObjectId })[]>(),
        LedgerEntry.find({ saleId: { $in: saleIds }, effectiveAt: { $lt: before } }).select("saleId entryType instalmentId adjustsEntryId amountMinor effectiveAt").batchSize(READ_AT_ONCE).lean<IDated[]>(),
      ])
    : [[], [], []];
  const versionsOf = new Map(schedules.map((schedule) => [String(schedule._id), schedule.versions]));
  const [instalmentsOf, entriesOf] = [groupBySale(instalments), groupBySale(entries)];

  // The sale's figures on `asOf`, counting money whose own date is before
  // `end`; null before the sale, and once it is cancelled.
  return (sale: SaleDates, asOf: string, end: Date) => {
    const key = String(sale._id);
    if (sale.saleDate > asOf || (sale.cancelledAt && sale.cancelledAt < end)) return null;
    const all = versionsOf.get(key) ?? [];
    const inForce = all.filter((version) => version.effectiveAt < end).pop() ?? all[0];
    if (!inForce) return null;
    const rows = instalmentsOf.get(key) ?? [];
    const kept = inForce.instalmentIds && new Set(inForce.instalmentIds.map(String));
    const schedule = kept ? rows.filter((row) => kept.has(String(row._id))) : rows;
    return book.saleFigures(inForce._id, schedule, (entriesOf.get(key) ?? []).filter((row) => row.effectiveAt < end), true);
  };
};

// Owed on instalments due before `asOf`.
const overdueIn = (figures: ISaleFigures, asOf: string) => figures.instalments.reduce((sum, row) => sum + (row.dueDate < asOf ? Math.max(0, row.amountDueMinor - row.paidMinor) : 0), 0);

/**
 * What many sales owed on past days, as corrected: LedgerHistory.salePosition
 * for a list of sales in three queries, however many sales and days (16 §6.1).
 * The same arithmetic (book.saleFigures); a test compares the two sale by
 * sale. One difference, on purpose (correction 3.4): a sale counts only from
 * its sale date, where salePosition gives the first schedule.
 */
export const readSaleBooks = async (sales: SaleDates[], before: Date) => {
  const figuresOn = await readRecords(sales, before);
  return (sale: SaleDates, asOf: string, end: Date): IOwed => {
    const figures = figuresOn(sale, asOf, end);
    return figures ? { balanceMinor: figures.balanceMinor, overdueMinor: overdueIn(figures, asOf) } : NOTHING;
  };
};

/**
 * Only what was overdue, on any day up to the one `last` falls on: for
 * reminders, which ask nothing else. An instalment due later can't have been
 * overdue by then, so it isn't read.
 */
export const readOverdueBooks = async (sales: SaleDates[], last: Date, timeZone: string) => {
  const figuresOn = await readRecords(sales, last, zonedTime.calendarDate(last, timeZone));
  return (sale: SaleDates, asOf: string, end: Date) => {
    const figures = figuresOn(sale, asOf, end);
    return figures ? overdueIn(figures, asOf) : 0;
  };
};
