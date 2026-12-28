// The kinds stay separate (spec §8); lead_submission arrives in Phase 9.
export enum TimelineKind {
  SystemEvent = "system_event",
  InternalNote = "internal_note",
  Call = "call",
  // 5d: a message from an imported WhatsApp chat (13 §4.5). Never on the
  // main timeline (one chat_imported event stands for the import), never
  // counted as contact or in response times.
  ImportedMessage = "imported_message",
  // Phase 6 (15 §8.3): a message a person says they sent from their own
  // phone. Phase 9 adds inbound messages and real delivery to this kind.
  ConversationMessage = "conversation_message",
}

// The kinds the buyer's main timeline shows (13 §4.5): every kind but
// imported messages, which have their own view.
// Worked out, so a kind added later shows unless it is left out here too.
export const MAIN_TIMELINE_KINDS: readonly TimelineKind[] = Object.values(TimelineKind).filter((kind) => kind !== TimelineKind.ImportedMessage);

export enum TimelineActorType {
  Buyer = "buyer",
  User = "user",
  Ai = "ai",
  System = "system",
}

// What a system event records (07 §4). Later phases add
// suggestion_accepted, opted_out, handover.
export enum SystemEventType {
  BuyerCreated = "buyer_created",
  StageChanged = "stage_changed",
  Assigned = "assigned",
  SwitchChanged = "switch_changed",
  NoteHidden = "note_hidden",
  InspectionScheduled = "inspection_scheduled",
  InspectionStatusChanged = "inspection_status_changed",
  CampaignDetected = "campaign_detected",
  // Phase 4: the sale's milestones (amounts in minor units, no personal data).
  SaleCreated = "sale_created",
  SalePlanChanged = "sale_plan_changed",
  SaleCancelled = "sale_cancelled",
  UnappliedApplied = "unapplied_applied",
  SaleReallocated = "sale_reallocated",
  // Phase 5d (13 §4.5, §4.9, §6, §6.6).
  ChatImported = "chat_imported",
  ChatImportRemoved = "chat_import_removed",
  SuggestionAccepted = "suggestion_accepted",
  OptedOut = "opted_out",
  OptOutUndone = "opt_out_undone",
  // Phase 6 (15 §8.3): a logged message that wasn't sent after all.
  MessageMarkedNotSent = "message_marked_not_sent",
  // Phase 7b (17 §A2): a person told the buyer their receipt is no longer true.
  ToldReceiptInvalid = "told_receipt_invalid",
  // Phase 7b (17 §B5): a person told the buyer the group day changed, or is off.
  // Phase 7b (17 §B4): how a visit went, written after it was marked.
  InspectionOutcomeAdded = "inspection_outcome_added",
  ToldDayChanged = "told_day_changed",
}

export enum CallDirection {
  Inbound = "inbound",
  Outbound = "outbound",
}

export enum CallOutcome {
  Answered = "answered",
  NoAnswer = "no_answer",
  Busy = "busy",
  Voicemail = "voicemail",
  Failed = "failed",
}

export enum CallSource {
  ManualLog = "manual_log",
  Telephony = "telephony",
}

// What a message, or a call made from the daily list, was about (15 §6.1).
export enum MessagePurpose {
  FirstContact = "first_contact",
  FollowUp = "follow_up",
  InspectionConfirm = "inspection_confirm",
  InspectionReminder = "inspection_reminder",
  AfterInspection = "after_inspection",
  AfterNoShow = "after_no_show",
  InstalmentDueSoon = "instalment_due_soon",
  InstalmentDueToday = "instalment_due_today",
  InstalmentOverdue = "instalment_overdue",
}

// Phase 7b (17 §A6): messages that carry a paper of ours. Kept apart from
// the kinds above: no AI words them, they ask for nothing, they never rest a
// row or count as a reminder, and they leave the next follow-up alone.
export enum PaperPurpose {
  PaymentReceipt = "payment_receipt",
  ReceiptNotValid = "receipt_not_valid",
  BuyerStatement = "buyer_statement",
}

// Phase 7b (17 §B6): messages about a group day. Plain templates, never worded
// by the AI. Like a paper, they leave the next follow-up as it is: the day's
// own page keeps the list of who was asked and who must be told.
export enum DayPurpose {
  Invitation = "day_invitation",
  Changed = "day_changed",
  Cancelled = "day_cancelled",
}

export enum MessageDirection {
  Inbound = "inbound",
  Outbound = "outbound",
}

export enum MessageChannel {
  WhatsApp = "whatsapp",
  Sms = "sms",
  Messenger = "messenger",
  Instagram = "instagram",
  // The words were copied and sent some other way.
  Copied = "copied",
  // A file handed to the phone's share sheet, which doesn't say where it went.
  Shared = "shared",
}

// Phase 9 adds what WhatsApp and SMS report. A person's word is never shown
// as "delivered".
export enum DeliveryStatus {
  LoggedByRep = "logged_by_rep",
}

export enum DraftSource {
  Template = "template",
  Ai = "ai",
}
