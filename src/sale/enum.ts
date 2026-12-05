// What the UI shows for a sale; derived from isActive and the ledger (and
// today's date), never stored.
export enum SaleStatus {
  OnTrack = "on_track",
  Overdue = "overdue",
  FullyPaid = "fully_paid",
  Cancelled = "cancelled",
}

// One instalment's state on a date (derived, never stored).
export enum InstalmentState {
  Paid = "paid",
  PartPaid = "part_paid",
  Overdue = "overdue",
  Upcoming = "upcoming",
}

// Where a buyer goes when their only active sale is cancelled (the person
// cancelling chooses).
export enum CancelBuyerStage {
  Negotiation = "negotiation",
  Lost = "lost",
}
