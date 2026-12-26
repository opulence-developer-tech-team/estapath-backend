// What a suggestion proposes (07 §6 AiSuggestion.kind). Later phases add
// import_row, chat_update, receipt_match, next_action, draft_message,
// inspection_outcome and buyer_field_update.
export enum AiSuggestionKind {
  // 5a: a question buyers ask, for the property information draft.
  BuyerQuestion = "buyer_question",
  // 5c: a receipt read, with the buyers it may belong to (11 §9).
  ReceiptMatch = "receipt_match",
  // 5d: from an imported WhatsApp chat (13 §6).
  ChatSummary = "chat_summary",
  StageChange = "stage_change",
  NextAction = "next_action",
  BuyerFieldUpdate = "buyer_field_update",
  // Something a person must handle; "Got it" changes nothing, except a
  // stop request, whose main action marks the buyer not to be contacted.
  ChatFlag = "chat_flag",
  // 5d (13 §8): an inspection's outcome filled in from the rep's note.
  InspectionOutcome = "inspection_outcome",
  // Phase 6 (15 §11): the wording of a message. A person sends it from their
  // own phone; accepting it changes nothing.
  DraftMessage = "draft_message",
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
// Nothing here touches money, prices, payments or balances. Stages only
// through the stage service, only to the stages in 13 §6.2 (never a sale
// stage, never Enquiry or the inspection stages).
export enum AiEffect {
  // Add the question (unanswered) to the estate's property information draft.
  AddDraftQuestion = "add_draft_question",
  // 5c: a payment recorded from the receipt, pending verification. Never
  // confirmed by a suggestion: only a person's verification does that.
  RecordPendingPayment = "record_pending_payment",
  // 5d (13 §6): keep the summary on the buyer; move the stage; set the next
  // action; set one buyer detail; mark the buyer not to be contacted.
  SetBuyerSummary = "set_buyer_summary",
  MoveBuyerStage = "move_buyer_stage",
  SetNextAction = "set_next_action",
  SetBuyerField = "set_buyer_field",
  MarkOptedOut = "mark_opted_out",
  // 5d (13 §8): the outcome the rep saved through the existing "Mark as
  // completed" route. The suggestion only filled the form.
  SaveInspectionOutcome = "save_inspection_outcome",
}

// Each kind's allowed effects: accepting can do these and nothing else.
export const ALLOWED_EFFECTS: Record<AiSuggestionKind, AiEffect[]> = {
  [AiSuggestionKind.BuyerQuestion]: [AiEffect.AddDraftQuestion],
  [AiSuggestionKind.ReceiptMatch]: [AiEffect.RecordPendingPayment],
  [AiSuggestionKind.ChatSummary]: [AiEffect.SetBuyerSummary],
  [AiSuggestionKind.StageChange]: [AiEffect.MoveBuyerStage],
  [AiSuggestionKind.NextAction]: [AiEffect.SetNextAction],
  [AiSuggestionKind.BuyerFieldUpdate]: [AiEffect.SetBuyerField],
  // Only a stop_contact flag; every other flag has no effect at all.
  [AiSuggestionKind.ChatFlag]: [AiEffect.MarkOptedOut],
  [AiSuggestionKind.InspectionOutcome]: [AiEffect.SaveInspectionOutcome],
  [AiSuggestionKind.DraftMessage]: [],
};

// 5d: the chat kinds, whose suggestion carries `chat`.
export const CHAT_SUGGESTION_KINDS: readonly AiSuggestionKind[] = [
  AiSuggestionKind.ChatSummary,
  AiSuggestionKind.StageChange,
  AiSuggestionKind.NextAction,
  AiSuggestionKind.BuyerFieldUpdate,
  AiSuggestionKind.ChatFlag,
];
