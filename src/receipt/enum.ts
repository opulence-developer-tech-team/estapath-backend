// Phase 5c (11-receipt-design.md).

// What the person gave us to read.
export enum ReceiptInputKind {
  Image = "image",
  Text = "text",
}

export enum MatchConfidence {
  High = "high",
  Medium = "medium",
  Low = "low",
}

// What a read says to check, in words on the screen (11 §4, §5).
export enum ReceiptWarning {
  NotAReceipt = "not_a_receipt",
  // The receipt is in another currency: never recorded as the organisation's.
  CurrencyMismatch = "currency_mismatch",
  // Pasted text: the amount read isn't written in it.
  AmountNotInText = "amount_not_in_text",
  AmountUnclear = "amount_unclear",
  DateInFuture = "date_in_future",
  DateOld = "date_old",
  DateUnclear = "date_unclear",
  // Numbers that looked like account, card or identity numbers were removed.
  DetailsRemoved = "details_removed",
}

export enum DuplicateReason {
  SameReceipt = "same_receipt",
  SameAmountDateReference = "same_amount_date_reference",
}

// The subject of a pasted-text read (an image's subject is its stored file).
export const RECEIPT_TEXT_SUBJECT = "receipt_text";

export const RECEIPT_LIMITS = {
  text: 4000,
  matches: 3,
  // Buyers whose name shares a word with the sender, besides those with an active sale.
  nameCandidates: 50,
  // An unrecorded read can be recorded from for this long.
  suggestionDays: 7,
  // The image sent to the model (not stored): long edge in pixels.
  imageLongEdge: 1568,
} as const;
