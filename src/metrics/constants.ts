import { BuyerSource, BuyerStage } from "../buyer/enum";
import { BaselineField } from "../metricBaseline/enum";
import { MetricKey } from "./enum";

// Which typed figure stands beside which metric (16 §9.1). Overdue
// follow-ups are "now", so theirs is shown apart.
export const TYPED_AS: Partial<Record<MetricKey, BaselineField>> = {
  [MetricKey.Enquiries]: BaselineField.Enquiries,
  [MetricKey.Qualified]: BaselineField.Qualified,
  [MetricKey.InspectionsBooked]: BaselineField.InspectionsBooked,
  [MetricKey.InspectionsCompleted]: BaselineField.InspectionsCompleted,
  [MetricKey.Purchases]: BaselineField.Purchases,
  [MetricKey.FirstContact]: BaselineField.AvgFirstContactMinutes,
  [MetricKey.Collected]: BaselineField.Collections,
  [MetricKey.Outstanding]: BaselineField.Outstanding,
  [MetricKey.Overdue]: BaselineField.Overdue,
  [MetricKey.PaidAfterReminder]: BaselineField.PaidAfterReminder,
};

export const METRIC_LIMITS = {
  earliest: "2000-01-01",
  // Under this many enquiries one person moves a rate too far (16 §4.7).
  enquiriesForARate: 20,
  rowsPerPage: 25,
  // A figure's records come in one answer from the database. Left alone, it
  // sends 101 and waits to be asked for the rest: one more trip for each read.
  // (16 MB is still the most it sends at once.)
  readAtOnce: 100_000,
  // Paid this many days after a reminder, the day after it being the first
  // (16 §6.5, the owner's answer 3).
  paidAfterReminderDays: 14,
} as const;

// "Qualified", or any stage past it. Lost is not past it (16 §4.2).
export const QUALIFIED_ON: readonly BuyerStage[] = [
  BuyerStage.Qualified,
  BuyerStage.InspectionScheduled,
  BuyerStage.InspectionCompleted,
  BuyerStage.Negotiation,
  BuyerStage.Purchased,
  BuyerStage.PayingInstalments,
  BuyerStage.FullyPaid,
];

// Moved back here the same day: a correction, not a qualification (3.6).
export const BEFORE_QUALIFIED: readonly BuyerStage[] = [BuyerStage.Enquiry, BuyerStage.Contacted];

// The enquiry was itself the contact (16 §5).
export const MET_AT_ONCE: readonly BuyerSource[] = [BuyerSource.WalkIn, BuyerSource.PhoneCall];

// In the address: the buyers with no rep.
export const NO_REP = "none";
