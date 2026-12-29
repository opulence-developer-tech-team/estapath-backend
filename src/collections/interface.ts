import { IBuyerRef } from "../buyer/interface";
// The collections figures (P4-S4), for the sales and payments this user
// sees: all of them for an Owner/Admin, their assigned buyers' for a rep.
export interface ICollectionsTotals {
  currency: string;
  // Calendar boundaries in the organisation's time zone.
  today: string;
  monthStart: Date;
  // Paid this month (by the date the buyer paid) and confirmed, less any
  // amount reversed (money that never came). Refunds are paid out later and
  // don't change what was collected.
  collectedMinor: number;
  collectedCount: number;
  // Paid this month and still waiting to be verified.
  pendingMinor: number;
  pendingCount: number;
  // Owed on instalments due before today, on active sales, leaving out the
  // sales whose pending payments cover what is overdue (Q39).
  overdueMinor: number;
  overdueBuyers: number;
  overdueSales: number;
  // What was left out: overdue, but a pending payment covers it.
  coveredMinor: number;
  coveredSales: number;
  // Still owed on instalments due today or later, in the next 7 and 30 days.
  dueNext7Minor: number;
  dueNext7Count: number;
  dueNext30Minor: number;
  dueNext30Count: number;
}

// One overdue sale, as the list shows it.
export interface IOverdueSale {
  saleId: string;
  buyer: IBuyerRef;
  unit: { id: string; label: string };
  estate: { id: string; name: string };
  rep?: { id: string; name: string };
  overdueMinor: number;
  overdueCount: number;
  overdueSince: string;
  daysOverdue: number;
  // Waiting to be verified on this sale (less than what is overdue).
  pendingMinor: number;
}

export interface ICollections {
  totals: ICollectionsTotals;
  // Most overdue first; the count is every overdue sale.
  overdue: { count: number; items: IOverdueSale[] };
}
