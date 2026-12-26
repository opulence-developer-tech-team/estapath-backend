// Every job Estapath AI does. Each has its own model setting in config
// (spec §15 item 3), its own output schema and its own allowed effects.
export enum AiTask {
  // Phase 5a: suggest extra questions buyers ask about an estate, for the
  // developer to answer in the property information draft.
  SuggestBuyerQuestions = "suggest_buyer_questions",
  // Phase 5b: importing a developer's records (09 §9.2). Which column of a
  // sheet is which field; cells code couldn't read; a photographed ledger page.
  ImportMapColumns = "import_map_columns",
  ImportReadRows = "import_read_rows",
  ImportReadPhoto = "import_read_photo",
  // Phase 5c: a payment receipt (11 §5). Six fields only; code parses them,
  // matches buyers and records nothing until a person does.
  ReceiptReadImage = "receipt_read_image",
  ReceiptReadText = "receipt_read_text",
  // Phase 5d: an imported WhatsApp chat (13 §7). Proposes a summary, buyer
  // details, a stage from a fixed list, a next action and flags; a person
  // decides each, and nothing touches money.
  ChatRead = "chat_read",
  // 5d (13 §8): a rep's short note after an inspection, into the outcome
  // form. The rep checks it and saves it with the existing route.
  InspectionOutcome = "inspection_outcome",
  // Phase 6 (15 §6): the wording of one message to one buyer, with markers
  // where code puts every name, date and figure. A person reads and sends it.
  DraftMessage = "draft_message",
}

// The image types a model is sent (a ledger page, after our own re-encode).
export enum LlmImageType {
  Jpeg = "image/jpeg",
}

export enum LlmProviderName {
  Anthropic = "anthropic",
  // Scripted answers, no network, no cost: tests and local development.
  Fake = "fake",
}

// Model ids from the Anthropic models overview, checked 7 December 2026.
export enum AiModel {
  Haiku55 = "claude-haiku-5-5",
  Sonnet55 = "claude-sonnet-5-5",
  Opus55 = "claude-opus-5-5",
}

// How one AI run ended (07 §6 AiRun.outcome). Blocked runs never reached
// the provider: the estate's AI was off or its information incomplete, or
// a spending limit was reached.
export enum AiRunOutcome {
  Ok = "ok",
  ValidationFailed = "validation_failed",
  Refused = "refused",
  Error = "error",
  Blocked = "blocked",
}

// Why a run didn't give a usable answer. Stored on AiRun.errorCode.
export enum AiErrorCode {
  // Blocked before the call
  EstateAiOff = "estate_ai_off",
  EstateNotReady = "estate_not_ready",
  OrganizationLimit = "organization_limit",
  PlatformCap = "platform_cap",
  // The provider
  RateLimited = "rate_limited",
  Overloaded = "overloaded",
  Timeout = "timeout",
  Unavailable = "unavailable",
  ProviderRejected = "provider_rejected",
  // The answer
  ModelRefused = "model_refused",
  TooLong = "too_long",
  NotJson = "not_json",
  SchemaMismatch = "schema_mismatch",
  ForbiddenEffect = "forbidden_effect",
}

// Where each part of a prompt came from (07 §6 AiRun.untrustedSections).
export enum PromptSource {
  ApprovedPropertyInfo = "approved_property_info",
  // What a buyer said they want, as typed into their record.
  BuyerEnquiryNote = "buyer_enquiry_note",
  ImportedText = "imported_text",
  // A photographed ledger page, sent as an image with its own untrusted block.
  ImportedImage = "imported_image",
  // 5c: a receipt screenshot or photo, or a pasted bank alert (masked first).
  ReceiptImage = "receipt_image",
  ReceiptText = "receipt_text",
  // 5d: an imported WhatsApp chat's messages (masked, packed in blocks).
  ImportedChat = "imported_chat",
  // 5d: a rep's note after an inspection (masked first, correction 2.7).
  InspectionNote = "inspection_note",
  // Phase 6 (15 §6.7), each masked first: the buyer's next action as someone
  // typed it, and the chat summary a person kept.
  NextActionNote = "next_action_note",
  KeptSummary = "kept_summary",
  // Phase 6: what the message is, and how the company writes (our own files).
  MessageBrief = "message_brief",
  Playbook = "playbook",
}
