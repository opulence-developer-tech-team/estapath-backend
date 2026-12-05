export enum PaymentEventType {
  Matched = "matched",
  VerificationConfirmed = "verification_confirmed",
  VerificationRejected = "verification_rejected",
  Reversed = "reversed",
  Refunded = "refunded",
}

// The two supersession chains (04 §6): `match:root` / `match:<eventId>` and
// `verify:root` / `verify:<eventId>`.
export enum ChainPrefix {
  Match = "match",
  Verify = "verify",
}

export enum PaymentActorType {
  User = "user",
  System = "system",
}
