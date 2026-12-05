// The market file may hide some of these (config/markets).
export enum PaymentMethod {
  BankTransfer = "bank_transfer",
  Cash = "cash",
  Pos = "pos",
  Cheque = "cheque",
  Other = "other",
}

export enum PaymentSource {
  Manual = "manual",
  AiReceipt = "ai_receipt",
  Import = "import",
  WhatsApp = "whatsapp",
}

// What a payment's badge says (P4-S3): its verification outcome, then
// whether money has gone back out of it.
export enum PaymentStatus {
  PendingVerification = "pending_verification",
  Confirmed = "confirmed",
  Rejected = "rejected",
  PartReversed = "part_reversed",
  Reversed = "reversed",
  PartRefunded = "part_refunded",
  Refunded = "refunded",
}

// The payment lists (P4-S3).
export enum PaymentList {
  // Pending verification, matched to a buyer: Owner/Admin (and reps who may
  // verify, for their buyers).
  Verification = "verification",
  // No buyer yet.
  Unmatched = "unmatched",
}
