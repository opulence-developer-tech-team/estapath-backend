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
  SessionReuseDetected = "session.reuse_detected",
  InvitationCreated = "invitation.created",
  InvitationResent = "invitation.resent",
  InvitationRevoked = "invitation.revoked",
  InvitationAccepted = "invitation.accepted",
  PlatformAdminLoggedIn = "platform_admin.logged_in",
  SupportAccessGranted = "support_access.granted",
  SupportAccessRevoked = "support_access.revoked",
  SupportAccessRequest = "support_access.request",
}
