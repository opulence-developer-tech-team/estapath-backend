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
  AlreadyVerified = "already_verified",
}

// The User fields that hold emailed codes (select: false on the schema).
export enum UserOtpField {
  EmailVerificationHash = "emailVerificationOtpHash",
  EmailVerificationExpiration = "emailVerificationOtpExpiration",
  EmailVerificationAttempts = "emailVerificationAttempts",
  PasswordResetHash = "passwordResetOtpHash",
  PasswordResetExpiration = "passwordResetOtpExpiration",
  PasswordResetAttempts = "passwordResetAttempts",
}
