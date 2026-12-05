// The seeded team members a demo buyer can be assigned to, by email.
export enum SeedAssignee {
  Rep1 = "rep1@example.com",
  Rep2 = "rep2@example.com",
}

// Phase 4 seed: what happens to a seeded payment or sale, in order.
export enum SeedMoneyStep {
  Record = "record",
  Confirm = "confirm",
  Reject = "reject",
  CorrectToConfirmed = "correct_to_confirmed",
  Reverse = "reverse",
  Refund = "refund",
  CancelSale = "cancel_sale",
}

// Where a seeded payment is recorded.
export enum SeedMatch {
  Sale = "sale",
  Buyer = "buyer",
  None = "none",
}
