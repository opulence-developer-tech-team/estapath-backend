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
}

// entity.verb, one value per action recorded (Phase 1; later phases add theirs).
export enum AuditAction {
  OrganizationCreated = "organization.created",
  OrganizationUpdated = "organization.updated",
  OrganizationSuspended = "organization.suspended",
  OrganizationReactivated = "organization.reactivated",
  UserSignedUp = "user.signed_up",
  UserEmailVerified = "user.email_verified",
  UserLoggedIn = "user.logged_in",
  UserLoggedOut = "user.logged_out",
  UserLoggedOutEverywhere = "user.logged_out_everywhere",
  UserPasswordReset = "user.password_reset",
  UserRoleChanged = "user.role_changed",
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
  BuyerNoteAdded = "buyer.note_added",
  BuyerNoteHidden = "buyer.note_hidden",
  BuyerCallLogged = "buyer.call_logged",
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
}
