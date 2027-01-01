export enum AuditScope {
  Organization = "organization",
  Platform = "platform",
}

export enum AuditEntity {
  Organization = "organization",
  User = "user",
  Invitation = "invitation",
  Session = "session",
  PlatformAdmin = "platform_admin",
  SupportAccess = "support_access",
  // Phase 2
  Estate = "estate",
  Unit = "unit",
  PaymentPlan = "payment_plan",
  PropertyInfo = "property_info",
  // Phase 3
  Buyer = "buyer",
  Campaign = "campaign",
  TrackedLink = "tracked_link",
  Inspection = "inspection",
  Export = "export",
  // Phase 4
  Sale = "sale",
  Payment = "payment",
  // Phase 5a: Estapath AI
  AiSuggestion = "ai_suggestion",
  AiUsage = "ai_usage",
  // Phase 5b: imports
  ImportBatch = "import_batch",
  // Phase 5d: chat imports
  ChatImport = "chat_import",
  // Phase 7: figures typed for the months before Estapath
  MetricBaseline = "metric_baseline",
  // Phase 7b: a receipt made for a buyer
  IssuedReceipt = "issued_receipt",
  // Phase 7b: a group inspection day
  InspectionDay = "inspection_day",
}

// entity.verb, one value per action recorded (Phase 1; later phases add theirs).
export enum AuditAction {
  OrganizationCreated = "organization.created",
  OrganizationUpdated = "organization.updated",
  OrganizationSettingsUpdated = "organization.settings_updated",
  OrganizationSuspended = "organization.suspended",
  OrganizationReactivated = "organization.reactivated",
  UserSignedUp = "user.signed_up",
  UserEmailVerified = "user.email_verified",
  UserLoggedIn = "user.logged_in",
  UserLoggedOut = "user.logged_out",
  UserLoggedOutEverywhere = "user.logged_out_everywhere",
  UserPasswordReset = "user.password_reset",
  UserRoleChanged = "user.role_changed",
  // The first one, by somebody who came by Google.
  UserPasswordSet = "user.password_set",
  UserGoogleJoined = "user.google_joined",
  UserGoogleTakenOff = "user.google_taken_off",
  UserPermissionsChanged = "user.permissions_changed",
  UserDeactivated = "user.deactivated",
  UserReactivated = "user.reactivated",
  // An unverified sign-up removed: taken over by a new sign-up after 24
  // hours, or by the daily clean-up after 7 days (platform log).
  UnverifiedAccountRemoved = "user.unverified_removed",
  SessionReuseDetected = "session.reuse_detected",
  InvitationCreated = "invitation.created",
  InvitationResent = "invitation.resent",
  InvitationRevoked = "invitation.revoked",
  InvitationAccepted = "invitation.accepted",
  PlatformAdminLoggedIn = "platform_admin.logged_in",
  SupportAccessGranted = "support_access.granted",
  SupportAccessRevoked = "support_access.revoked",
  SupportAccessRequest = "support_access.request",
  // Phase 2: estates and property information. Details carry the names
  // (estate, unit label, plan name, version) so the log reads on its own.
  EstateCreated = "estate.created",
  EstateUpdated = "estate.updated",
  EstateArchived = "estate.archived",
  EstateRestored = "estate.restored",
  UnitCreated = "unit.created",
  UnitUpdated = "unit.updated",
  UnitStatusChanged = "unit.status_changed",
  UnitDeleted = "unit.deleted",
  PaymentPlanCreated = "payment_plan.created",
  PaymentPlanUpdated = "payment_plan.updated",
  PaymentPlanActivated = "payment_plan.activated",
  PaymentPlanDeactivated = "payment_plan.deactivated",
  PaymentPlanDeleted = "payment_plan.deleted",
  PropertyInfoDraftCreated = "property_info.draft_created",
  PropertyInfoDraftUpdated = "property_info.draft_updated",
  PropertyInfoApproved = "property_info.approved",
  PropertyInfoDiscarded = "property_info.discarded",
  // Phase 3: buyers and pipeline. Details never hold a buyer's name or phone
  // (audit records can't be changed, so a deletion request couldn't reach
  // them); the activity log looks the current name up by id.
  BuyerCreated = "buyer.created",
  BuyerUpdated = "buyer.updated",
  BuyerStageChanged = "buyer.stage_changed",
  BuyerAssigned = "buyer.assigned",
  BuyerNextActionSet = "buyer.next_action_set",
  BuyerSwitchChanged = "buyer.switch_changed",
  BuyerDeleted = "buyer.deleted",
  // Phase 8.1 (18 §E): never with the name.
  BuyerDetailsRemoved = "buyer.details_removed",
  BuyerRecordOpened = "buyer.record_opened",
  BuyerRecordErased = "buyer.record_erased",
  BuyerNoteAdded = "buyer.note_added",
  BuyerNoteHidden = "buyer.note_hidden",
  BuyerCallLogged = "buyer.call_logged",
  // Phase 6: a message a person says they sent, and one corrected.
  BuyerMessageLogged = "buyer.message_logged",
  BuyerMessageCorrected = "buyer.message_corrected",
  BuyerRemindersPaused = "buyer.reminders_paused",
  BuyerCampaignDetected = "buyer.campaign_detected",
  CampaignCreated = "campaign.created",
  CampaignUpdated = "campaign.updated",
  CampaignStatusChanged = "campaign.status_changed",
  CampaignDeleted = "campaign.deleted",
  TrackedLinkCreated = "tracked_link.created",
  TrackedLinkStatusChanged = "tracked_link.status_changed",
  InspectionScheduled = "inspection.scheduled",
  InspectionRescheduled = "inspection.rescheduled",
  InspectionStatusChanged = "inspection.status_changed",
  // A CSV export: what was exported and how many rows, never the rows.
  ExportBuyers = "export.buyers",
  ExportPayments = "export.payments",
  ExportSales = "export.sales",
  // Phase 4: sales and payments. Details hold amounts in minor units and
  // ids, never a sender's name (PaymentParty can be anonymised; this can't).
  SaleCreated = "sale.created",
  SalePlanChanged = "sale.plan_changed",
  SaleCancelled = "sale.cancelled",
  SaleReallocated = "sale.reallocated",
  SaleUnappliedApplied = "sale.unapplied_applied",
  PaymentRecorded = "payment.recorded",
  PaymentMatched = "payment.matched",
  PaymentRematched = "payment.rematched",
  PaymentConfirmed = "payment.confirmed",
  PaymentRejected = "payment.rejected",
  PaymentVerificationCorrected = "payment.verification_corrected",
  PaymentReversed = "payment.reversed",
  PaymentRefunded = "payment.refunded",
  // Phase 5a: Estapath AI. Every run is on AiRun (append-only); every
  // decision about a suggestion is here, with the run and model it came from.
  EstateAiEnabled = "estate.ai_enabled",
  EstateAiDisabled = "estate.ai_disabled",
  // An AI action refused because the estate's information is incomplete:
  // its buyers stay with a person (spec §15 item 13).
  EstateAiHandedOver = "estate.ai_handed_over",
  AiSuggestionAccepted = "ai_suggestion.accepted",
  AiSuggestionEdited = "ai_suggestion.edited",
  AiSuggestionRejected = "ai_suggestion.rejected",
  OrganizationAiAllowanceChanged = "organization.ai_allowance_changed",
  AiUsageWarning = "ai_usage.warning",
  AiUsageLimitReached = "ai_usage.limit_reached",
  // Estate photos and the public estate page (10 December).
  EstatePhotoUploaded = "estate.photo_uploaded",
  EstatePagePublished = "estate.page_published",
  EstatePageUnpublished = "estate.page_unpublished",
  EstatePageSearchEnginesChanged = "estate.page_search_engines_changed",
  // Phase 5b: imports. Each buyer, sale and payment an import makes is
  // audited by its own operation; these record the batch's steps.
  ImportUploaded = "import.uploaded",
  ImportMappingSaved = "import.mapping_saved",
  ImportConfirmed = "import.confirmed",
  ImportCompleted = "import.completed",
  ImportFailed = "import.failed",
  ImportUndone = "import.undone",
  ImportAbandoned = "import.abandoned",
  // Phase 5d: a WhatsApp chat put on a buyer (13 §4, §4.9), its AI
  // suggestions decided (13 §6), and a buyer's request not to be contacted
  // (13 §6.6, correction 2.3).
  ChatImportUploaded = "chat_import.uploaded",
  ChatImportConfirmed = "chat_import.confirmed",
  ChatImportSaved = "chat_import.saved",
  ChatImportDiscarded = "chat_import.discarded",
  ChatImportAbandoned = "chat_import.abandoned",
  ChatImportRemoved = "chat_import.removed",
  ChatImportReviewed = "chat_import.reviewed",
  ChatSuggestionAccepted = "chat_import.suggestion_accepted",
  ChatSuggestionRejected = "chat_import.suggestion_rejected",
  BuyerOptedOut = "buyer.opted_out",
  BuyerOptOutUndone = "buyer.opt_out_undone",
  BuyerSummaryKept = "buyer.summary_kept",
  // Phase 7b (17 §B4): how it went, written after a mark at a group day.
  InspectionOutcomeAdded = "inspection.outcome_added",
  InspectionOutcomeDrafted = "inspection.outcome_drafted",
  // Phase 7: with the old and the new values (16 §9.1).
  MetricBaselineSaved = "metric_baseline.saved",
  // Phase 7b: ids, the number and the amount; never the buyer's name.
  IssuedReceiptMade = "issued_receipt.made",
  StatementMade = "statement.made",
  StatementShared = "statement.shared",
  IssuedReceiptShared = "issued_receipt.shared",
  // The buyer was told theirs is no longer true.
  IssuedReceiptTold = "issued_receipt.told",
  InspectionDayMade = "inspection_day.made",
  InspectionDayChanged = "inspection_day.changed",
  InspectionDayCancelled = "inspection_day.cancelled",
  // The buyer was told it changed, or is off, some other way than a message.
  InspectionDayTold = "inspection_day.told",
  InspectionDayClosed = "inspection_day.closed",
  InspectionDayReopened = "inspection_day.reopened",
  // "Can mark everyone", for one person on one day.
  InspectionDayGateOn = "inspection_day.gate_on",
  InspectionDayGateOff = "inspection_day.gate_off",
}
