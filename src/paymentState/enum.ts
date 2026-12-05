// Derived from the payment's events (no verification event = pending).
export enum VerificationStatus {
  PendingVerification = "pending_verification",
  Confirmed = "confirmed",
  Rejected = "rejected",
}
