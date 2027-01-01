// Who a session belongs to: an organisation user or platform staff.
export enum SessionPrincipalType {
  User = "user",
  PlatformAdmin = "platform_admin",
}

export enum SessionRevokedReason {
  Logout = "logout",
  LogoutAll = "logout_all",
  ReuseDetected = "reuse_detected",
  UserDeactivated = "user_deactivated",
  PasswordReset = "password_reset",
  GoogleTakenOff = "google_taken_off",
}

export enum RefreshOutcome {
  Rotated = "rotated",
  // Unknown, expired or revoked token.
  Invalid = "invalid",
  // The previous token, presented again within the grace window: another tab
  // refreshed at the same moment. Not treated as theft.
  Concurrent = "concurrent",
  // The previous token, presented again after the grace window: someone kept
  // an old token. The session is revoked.
  ReuseDetected = "reuse_detected",
}
