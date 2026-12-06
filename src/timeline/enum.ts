// The kinds stay separate (spec §8); later kinds arrive in later phases:
// conversation_message (6, 9), lead_submission (9), imported_message (5d).
export enum TimelineKind {
  SystemEvent = "system_event",
  InternalNote = "internal_note",
  Call = "call",
}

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
