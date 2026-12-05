// What the UI shows for a sale; derived from isActive and the ledger, never stored.
export enum SaleStatus {
  Active = "active",
  FullyPaid = "fully_paid",
  Cancelled = "cancelled",
}

// Where a buyer goes when their only active sale is cancelled (the person
// cancelling chooses).
export enum CancelBuyerStage {
  Negotiation = "negotiation",
  Lost = "lost",
}
