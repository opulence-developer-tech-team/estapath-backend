import { IPublicBuyerSummary, IStageCounts } from "../buyer/interface";
import { IPublicInspection } from "../inspection/interface";
import { IOverdueSale } from "../collections/interface";

// A count with the first few items behind it.
export interface IDashboardList<T> {
  count: number;
  items: T[];
}

// The home page's figures, for the people this user works with (P3-UI B5).
export interface IDashboard {
  // Calendar boundaries in the organisation's time zone.
  monthStart: Date;
  weekStart: Date;
  weekEnd: Date;
  todayStart: Date;
  // Who enquired this month, by the metrics' rule (16 §2.4): no imported
  // buyers, and a rep's are those they were the first sales rep to have.
  enquiredThisMonth: number;
  // Inspections this week that aren't cancelled.
  inspectionsThisWeek: number;
  stageCounts: IStageCounts;
  // Collected this month: confirmed, and still waiting to be verified (P4-S4).
  collections: { currency: string; collectedMinor: number; pendingMinor: number };
  attention: {
    overdueNextActions: IDashboardList<IPublicBuyerSummary>;
    inspectionsToday: IDashboardList<IPublicInspection>;
    // Overdue sales not covered by a pending payment (Q39), most overdue first.
    overdueInstalments: IDashboardList<IOverdueSale>;
    // Owner/Admin only.
    unassigned?: IDashboardList<IPublicBuyerSummary>;
  };
  recentBuyers: IPublicBuyerSummary[];
}
