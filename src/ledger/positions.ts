import { Types } from "mongoose";
import { book } from "./book";
import { ILedgerRow, IScheduleRow } from "./interface";
import { Instalment } from "../instalment/entity";
import { LedgerEntry } from "../ledgerEntry/entity";
import { ISale } from "../sale/interface";
import { ScheduleVersion } from "../scheduleVersion/entity";

type SaleDates = Pick<ISale, "_id" | "saleDate" | "cancelledAt">;

interface IVersion {
  _id: Types.ObjectId;
  saleId: Types.ObjectId;
  effectiveAt: Date;
  instalmentIds: Types.ObjectId[];
}

interface IDated extends ILedgerRow {
  effectiveAt: Date;
}

export interface IOwed {
  balanceMinor: number;
  overdueMinor: number;
}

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

/**
 * What many sales owed on past days, as corrected: LedgerHistory.salePosition
 * for a list of sales in three queries, however many sales and days (16 §6.1).
 * The same arithmetic (book.saleFigures); a test compares the two sale by
 * sale. One difference, on purpose (correction 3.4): a sale counts only from
 * its sale date, where salePosition gives the first schedule.
 */
export const readSaleBooks = async (sales: SaleDates[], before: Date) => {
  const saleIds = sales.map((sale) => sale._id);
  const [versions, instalments, entries] = saleIds.length
    ? await Promise.all([
        ScheduleVersion.find({ saleId: { $in: saleIds } }).sort({ version: 1 }).select("saleId effectiveAt instalmentIds").lean<IVersion[]>(),
        Instalment.find({ saleId: { $in: saleIds } }).select("saleId sequence dueDate amountDueMinor").lean<(IScheduleRow & { saleId: Types.ObjectId })[]>(),
        LedgerEntry.find({ saleId: { $in: saleIds }, effectiveAt: { $lt: before } }).select("saleId entryType instalmentId adjustsEntryId amountMinor effectiveAt").lean<IDated[]>(),
      ])
    : [[], [], []];
  const [versionsOf, instalmentsOf, entriesOf] = [groupBySale(versions), groupBySale(instalments), groupBySale(entries)];

  // Owed on `asOf` (due before that day: overdue), counting money whose own
  // date is before `end`.
  return (sale: SaleDates, asOf: string, end: Date): IOwed => {
    const key = String(sale._id);
    if (sale.saleDate > asOf || (sale.cancelledAt && sale.cancelledAt < end)) return NOTHING;
    const all = versionsOf.get(key) ?? [];
    const inForce = all.filter((version) => version.effectiveAt < end).pop() ?? all[0];
    if (!inForce) return NOTHING;
    const kept = new Set(inForce.instalmentIds.map(String));
    const schedule = (instalmentsOf.get(key) ?? []).filter((row) => kept.has(String(row._id)));
    const figures = book.saleFigures(inForce._id, schedule, (entriesOf.get(key) ?? []).filter((row) => row.effectiveAt < end), true);
    const overdueMinor = figures.instalments.reduce((sum, row) => sum + (row.dueDate < asOf ? Math.max(0, row.amountDueMinor - row.paidMinor) : 0), 0);
    return { balanceMinor: figures.balanceMinor, overdueMinor };
  };
};
