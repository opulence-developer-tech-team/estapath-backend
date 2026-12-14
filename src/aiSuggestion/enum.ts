// What a suggestion proposes (07 §6 AiSuggestion.kind). Later phases add
// import_row, chat_update, receipt_match, next_action, draft_message,
// inspection_outcome and buyer_field_update.
export enum AiSuggestionKind {
  // 5a: a question buyers ask, for the property information draft.
  BuyerQuestion = "buyer_question",
  // 5c: a receipt read, with the buyers it may belong to (11 §9).
  ReceiptMatch = "receipt_match",
}

export enum AiSuggestionStatus {
  Pending = "pending",
  Accepted = "accepted",
  // Accepted after a person changed it.
  Edited = "edited",
  Rejected = "rejected",
  Expired = "expired",
}

// The only changes a suggestion can make, and only when a person accepts it.
// Nothing here touches money, prices, payments, balances or stages.
export enum AiEffect {
  // Add the question (unanswered) to the estate's property information draft.
  AddDraftQuestion = "add_draft_question",
  // 5c: a payment recorded from the receipt, pending verification. Never
  // confirmed by a suggestion: only a person's verification does that.
  RecordPendingPayment = "record_pending_payment",
}

// Each kind's allowed effects: accepting can do these and nothing else.
export const ALLOWED_EFFECTS: Record<AiSuggestionKind, AiEffect[]> = {
  [AiSuggestionKind.BuyerQuestion]: [AiEffect.AddDraftQuestion],
  [AiSuggestionKind.ReceiptMatch]: [AiEffect.RecordPendingPayment],
};
