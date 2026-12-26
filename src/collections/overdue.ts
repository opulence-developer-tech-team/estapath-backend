import { Types } from "mongoose";
import { ISaleAccount } from "../saleAccount/interface";

// What is overdue on a sale, and whether money waiting to be checked covers
// it (Q39). One rule for Collections, the dashboard and the daily list
// (15 §2.1), so they can't disagree.
export interface IOverdueRow {
  saleId: Types.ObjectId;
  overdueMinor: number;
  overdueCount: number;
  overdueSince: string;
  pendingMinor: number;
}

// Owed on instalments due before today, or null when nothing is.
export const overdueOf = (account: Pick<ISaleAccount, "saleId" | "instalments">, today: string): IOverdueRow | null => {
  let overdueMinor = 0;
  let overdueCount = 0;
  let overdueSince: string | undefined;
  for (const row of account.instalments) {
    const owed = row.amountDueMinor - row.paidMinor;
    if (owed <= 0 || row.dueDate >= today) continue;
    overdueMinor += owed;
    overdueCount += 1;
    if (!overdueSince || row.dueDate < overdueSince) overdueSince = row.dueDate;
  }
  return overdueSince ? { saleId: account.saleId, overdueMinor, overdueCount, overdueSince, pendingMinor: 0 } : null;
};

// Covered: the payments matched to the sale and still waiting to be
// verified add up to at least what is overdue on it.
export const splitCovered = (rows: IOverdueRow[], pendingBySale: Map<string, number>) => {
  const covered: IOverdueRow[] = [];
  const uncovered: IOverdueRow[] = [];
  for (const row of rows) {
    row.pendingMinor = pendingBySale.get(String(row.saleId)) ?? 0;
    (row.pendingMinor >= row.overdueMinor ? covered : uncovered).push(row);
  }
  return { covered, uncovered };
};

// Most overdue first: the oldest unpaid due date, then the larger amount.
export const byMostOverdue = (a: IOverdueRow, b: IOverdueRow) =>
  a.overdueSince.localeCompare(b.overdueSince) || b.overdueMinor - a.overdueMinor || String(a.saleId).localeCompare(String(b.saleId));
