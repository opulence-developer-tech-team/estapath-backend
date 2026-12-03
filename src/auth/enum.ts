// Which emailed code is being checked.
export enum OtpPurpose {
  EmailVerification = "email_verification",
  PasswordReset = "password_reset",
}

export enum OtpCheckResult {
  Valid = "valid",
  Invalid = "invalid",
  Expired = "expired",
  TooManyAttempts = "too_many_attempts",
  NoneActive = "none_active",
}
