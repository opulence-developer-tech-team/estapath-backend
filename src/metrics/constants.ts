import { BuyerSource, BuyerStage } from "../buyer/enum";

export const METRIC_LIMITS = {
  earliest: "2000-01-01",
  // Under this many enquiries one person moves a rate too far (16 §4.7).
  enquiriesForARate: 20,
  rowsPerPage: 25,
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
