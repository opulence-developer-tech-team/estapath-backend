export enum MessageResponse {
  Error = "error",
  Success = "success",
  VerifyEmail = "verify_email",
  // The emailed code is right, but this isn't the browser that signed up:
  // the password chosen then, or a new one (19 §D9). data.companyName.
  PasswordNeeded = "password_needed",
  Suspended = "suspended",
  Deactivated = "deactivated",
  MethodNotAllowed = "method_not_allowed",
  Conflict = "conflict",
  // Too many attempts for one email: locked for a while (P1-SEC).
  Locked = "locked",
  // The database (or another required service) can't be reached right now.
  Unavailable = "unavailable",
  // A buyer with this phone number already exists (Q34): data.existingBuyer.
  DuplicatePhone = "duplicate_phone",
  // Buyers with the same name exist: data.similarBuyers; send again with
  // confirmSimilar to add anyway (Q34: a warning, never a merge).
  SimilarNames = "similar_names",
  // A payment like this one (same buyer, amount, day and reference) was
  // recorded a short while ago: data.existingPayment; send again with
  // confirmDuplicate to record it anyway (A1, 14 December 2026).
  PossibleDuplicate = "possible_duplicate",
  // The buyer's next follow-up isn't the one the person saw (15 §4.5):
  // data has it as it is now.
  FollowUpChanged = "follow_up_changed",
  // The group day is full (17 §B2).
  NoSeat = "no_seat",
  // This visit is on a group day: moving it takes the buyer off the day.
  // data.day has when; send again with leaveDay to go on (17 §B5).
  OnGroupDay = "on_group_day",
  // Somebody else marked this buyer first: data has how; send again with what
  // the person has now seen to change it (17 §B4).
  MarkedAlready = "marked_already",
  // A mark that can't be saved at all: said on the phone until it is read.
  MarkNotSaved = "mark_not_saved",
  // The person at the gate is on the list already.
  OnTheList = "on_the_list",
}

export enum ErrorName {
  ValidationError = "ValidationError",
  CastError = "CastError",
  JsonWebTokenError = "JsonWebTokenError",
  TokenExpiredError = "TokenExpiredError",
  MongoServerError = "MongoServerError",
  // The database can't be reached (P2-FIX: answered 503).
  MongoServerSelectionError = "MongoServerSelectionError",
  MongooseServerSelectionError = "MongooseServerSelectionError",
  MongoNetworkError = "MongoNetworkError",
  MongoNetworkTimeoutError = "MongoNetworkTimeoutError",
  MongoNotConnectedError = "MongoNotConnectedError",
  MongoTopologyClosedError = "MongoTopologyClosedError",
  // Passing trouble with a slow database (A2): tried again by import jobs.
  MongoPoolClearedError = "MongoPoolClearedError",
  MongoWaitQueueTimeoutError = "MongoWaitQueueTimeoutError",
}

// Who performed an action (request context, audit events).
export enum ActorType {
  User = "user",
  Ai = "ai",
  System = "system",
  PlatformAdmin = "platform_admin",
}

// Whose data a request works on: one organisation, or the platform itself
// (platform admin routes).
export enum ContextScope {
  Organization = "organization",
  Platform = "platform",
}

// The only allowed bypasses of the tenant plugin (07 §1a). A query passes
// { unscoped: UnscopedReason.X }; any other value throws.
export enum UnscopedReason {
  LoginByEmail = "login_by_email",
  // Somebody Google proved: by their Google account, or by their email (19 §D4).
  GoogleSignIn = "google_sign_in",
  EmailUniquenessCheck = "email_uniqueness_check",
  EmailVerificationLookup = "email_verification_lookup",
  PasswordResetLookup = "password_reset_lookup",
  InvitationAcceptance = "invitation_acceptance",
  SessionPrincipalLoad = "session_principal_load",
  PlatformAdminListing = "platform_admin_listing",
  JobTargetCheck = "job_target_check",
  TrackedLinkRedirect = "tracked_link_redirect",
  WebhookRouting = "webhook_routing",
  SchedulerSweep = "scheduler_sweep",
  // Every organisation's AI spend this month, for the platform cap (5a).
  PlatformAiSpend = "platform_ai_spend",
  // The public estate page: found by its address before any organisation is known.
  EstatePage = "estate_page",
  // Copying every company's files to another store (npm run storage:copy).
  FileCopy = "file_copy",
}

export enum CookieName {
  AccessToken = "estapath_at",
  RefreshToken = "estapath_rt",
  // Not a credential: tells the web app's proxy that a session probably
  // exists, so signed-out visitors are sent to sign in before a page loads.
  SessionHint = "estapath_session",
  PlatformAccessToken = "estapath_pat",
  PlatformRefreshToken = "estapath_prt",
  PlatformSessionHint = "estapath_platform_session",
  // One trip to Google (19 §D2): while away, then while finishing.
  GoogleStart = "estapath_google",
  GoogleFinish = "estapath_google_finish",
  // The browser that signed up (19 §D9).
  SignUp = "estapath_sign_up",
}

// Where a validator reads its input from.
export enum RequestSource {
  Body = "body",
  Query = "query",
  Params = "params",
}

export enum LogLevel {
  Debug = "debug",
  Info = "info",
  Warn = "warn",
  Error = "error",
}

export enum LogFormat {
  Json = "json",
  Pretty = "pretty",
}

// The short emails about somebody's own account (19 §D6, correction 5).
export enum AccountNotice {
  GoogleJoined = "google_joined",
  GoogleTakenOff = "google_taken_off",
  FirstPassword = "first_password",
}

// Somebody signed up with an email that has an account (19 §D9).
export enum SignUpNotice {
  HasAccount = "has_account",
  Deactivated = "deactivated",
}

export enum MailTransport {
  // Printed to the console (development without SMTP).
  Log = "log",
  // Kept in an in-process outbox (tests, end-to-end runs).
  Memory = "memory",
  // Gmail SMTP (development).
  Gmail = "gmail",
  // Production: ZeptoMail, with Resend as the fallback.
  ZeptoMail = "zeptomail",
}

// Where private files live (02 D7). Local only in Phase 4; an S3-compatible
// adapter comes later.
export enum StorageDriver {
  Local = "local",
  // Cloudflare R2, or any store that speaks S3.
  S3 = "s3",
}

// How a transaction ends: saved, or rolled back after running (a dry run).
export enum TransactionEnd {
  Commit = "commit",
  Abort = "abort",
}
