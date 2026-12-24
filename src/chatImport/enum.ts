// Phase 5d: a WhatsApp chat put on a buyer (doc 13).

// How the chat arrived.
export enum ChatImportSource {
  File = "file",
  Zip = "zip",
  Paste = "paste",
}

// The import's life (13 §4.5). `removed` comes after any saved status
// (13 §4.9); `discarded` and `abandoned` before anything was saved, or with
// nobody reviewing it.
export enum ChatImportStatus {
  Parsed = "parsed",
  Saving = "saving",
  Reading = "reading",
  ReadyForReview = "ready_for_review",
  Reviewed = "reviewed",
  Failed = "failed",
  Abandoned = "abandoned",
  Discarded = "discarded",
  Removed = "removed",
}

// Who a sender is, as the person chose (13 §4.3).
export enum ChatSenderRole {
  Buyer = "buyer",
  Staff = "staff",
  Other = "other",
}

// The export's line format (13 §4.1).
export enum ChatFormat {
  Iphone = "iphone",
  Android = "android",
}

// A marker on a message instead of (or beside) its text.
export enum ChatMarker {
  Media = "media",
  Deleted = "deleted",
  MissedCall = "missed_call",
  // The rest of a message longer than 4,096 characters (13 §3.4).
  Continued = "continued",
}

// Where the date order came from (13 §4.1).
export enum DateOrderFrom {
  File = "file",
  Market = "market",
  Person = "person",
}

// The background work on an import (13 §7), one at a time.
export enum ChatJobKind {
  SaveMessages = "save_messages",
  Read = "read",
}

export enum ChatJobState {
  Queued = "queued",
  Running = "running",
}

// Things a person must handle (13 §6.5). Values, never keys: no answer can
// carry a key that reads like an effect.
export enum ChatFlagType {
  StopContact = "stop_contact",
  PaymentClaim = "payment_claim",
  DiscountRequest = "discount_request",
  PriceTalk = "price_talk",
  TeamPromise = "team_promise",
  FraudWorry = "fraud_worry",
  WantsPerson = "wants_person",
}

// Where a flag's quote came from: the AI's reading, or the code's word
// check over every saved message (13 §6.6).
export enum ChatFlagSource {
  Ai = "ai",
  WordCheck = "word_check",
}

// Why the AI read didn't give suggestions (13 §7).
export enum ChatReadProblem {
  OverLimit = "over_limit",
  Unavailable = "unavailable",
  Unusable = "unusable",
}

// The buyer details chat_read may propose (13 §6.4), as values, never keys.
// Name and phone are never among them.
export enum ChatDetailField {
  Country = "country",
  City = "city",
  Language = "language",
  UnitType = "unit_type",
  Estate = "estate",
  InterestNotes = "interest_notes",
  Channel = "channel",
  Budget = "budget",
}

// The languages a buyer's own messages can show (13 §6.4).
export enum ChatLanguage {
  English = "en",
  Pidgin = "pcm",
  Yoruba = "yo",
  Hausa = "ha",
  Igbo = "ig",
}
