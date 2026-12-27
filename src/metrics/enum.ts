// Every figure of Performance (16 §2). The screen's words for each live in the
// frontend's src/resources/metrics.ts under the same key.
export enum MetricKey {
  Enquiries = "enquiries",
  Qualified = "qualified",
  InspectionsBooked = "inspections_booked",
  InspectionsCompleted = "inspections_completed",
  NoShows = "no_shows",
  Purchases = "purchases",
  SalesValue = "sales_value",
  SalesCancelled = "sales_cancelled",
  Per100 = "per_100",
  FirstContact = "first_contact",
  NotYetContacted = "not_yet_contacted",
  // Enquiries whose first contact can't be timed (16 §5).
  NotTimed = "not_timed",
  OverdueFollowUps = "overdue_follow_ups",
  Collected = "collected",
  Refunded = "refunded",
  KeptAfterRefunds = "kept_after_refunds",
  Outstanding = "outstanding",
  Overdue = "overdue",
  OverdueBuyers = "overdue_buyers",
  Reminded = "reminded",
  PaidAfterReminder = "paid_after_reminder",
  WaitingToBeVerified = "waiting_to_be_verified",
}

// How the earlier period was chosen (16 §3).
export enum ComparisonKind {
  MonthBefore = "month_before",
  SameDaysLastMonth = "same_days_last_month",
  SameDaysLastYear = "same_days_last_year",
  DaysBefore = "days_before",
}

// Where the earlier period's figures come from.
export enum ComparisonBasis {
  Measured = "measured",
  // Typed by the company for a month before Estapath (16 §9).
  Baseline = "baseline",
  None = "none",
}

// The rate's four steps (16 §4.6).
export enum RateStep {
  Qualified = "qualified",
  InspectionsBooked = "inspections_booked",
  InspectionsCompleted = "inspections_completed",
  Purchases = "purchases",
}
