// Lots put money into a bucket; adjustments take it out of a lot (04 §2).
export enum LedgerEntryType {
  Allocation = "allocation",
  CreditCreated = "credit_created",
  CreditApplied = "credit_applied",
  AllocationReversed = "allocation_reversed",
  CreditReversed = "credit_reversed",
  AllocationRefunded = "allocation_refunded",
  CreditRefunded = "credit_refunded",
  AllocationReleased = "allocation_released",
  CreditReleased = "credit_released",
  UnappliedRefunded = "unapplied_refunded",
  UnappliedReversed = "unapplied_reversed",
}
