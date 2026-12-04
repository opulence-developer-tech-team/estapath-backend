// What is being counted per email address. Each has its own limit window.
export enum AuthThrottleAction {
  // Failed sign-ins (a successful one clears the count).
  SignIn = "sign_in",
  PlatformSignIn = "platform_sign_in",
  // Every request that emails a verification code: sign-up and resend.
  CodeRequest = "code_request",
  // Every password reset request.
  PasswordReset = "password_reset",
}
