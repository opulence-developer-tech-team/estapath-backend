// Every job Estapath AI does. Each has its own model setting in config
// (spec §15 item 3), its own output schema and its own allowed effects.
export enum AiTask {
  // Phase 5a: suggest extra questions buyers ask about an estate, for the
  // developer to answer in the property information draft.
  SuggestBuyerQuestions = "suggest_buyer_questions",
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
}
