import { IPublicBuyerSummary, IStageCounts } from "../buyer/interface";
import { IPublicInspection } from "../inspection/interface";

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
  // Buyers whose first enquiry falls in this month.
  enquiredThisMonth: number;
  // Inspections this week that aren't cancelled.
  inspectionsThisWeek: number;
  stageCounts: IStageCounts;
  attention: {
    overdueNextActions: IDashboardList<IPublicBuyerSummary>;
    inspectionsToday: IDashboardList<IPublicInspection>;
    // Owner/Admin only.
    unassigned?: IDashboardList<IPublicBuyerSummary>;
  };
  recentBuyers: IPublicBuyerSummary[];
}
