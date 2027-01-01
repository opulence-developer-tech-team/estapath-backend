// A start waits for Google; the same person then finishes on our page.
export enum GoogleSignInStage {
  Started = "started",
  Finishing = "finishing",
}

// What the finishing page shows (19 §D1, D4): one of these, never a reason
// in an address. Mirrored in the web app.
export enum GooglePage {
  // No cookie, another browser, or too late (row 11d).
  StartAgain = "start_again",
  // Rows 1 and 9.
  NewCompany = "new_company",
  // Row 2: an Owner's password once, then joined.
  Password = "password",
  // Row 10c.
  OtherGoogleAccount = "other_google_account",
  // Row 10b, joining from Settings.
  TakenByAnother = "taken_by_another",
  // Row 4.
  NotConfirmed = "not_confirmed",
  // Row 5.
  NotForReps = "not_for_reps",
  // Rows 7a and 7b.
  Deactivated = "deactivated",
  Suspended = "suspended",
  // Row 8.
  Invited = "invited",
  // Rows 11a, 11b and 11c.
  Declined = "declined",
  NoAnswer = "no_answer",
  AlreadyUsed = "already_used",
  // Google's answer failed a check (19 §D3).
  BadAnswer = "bad_answer",
}

// Why an answer from Google was refused. For our log only: it names the
// check, never a value.
export enum GoogleRefusal {
  Signature = "signature",
  UnknownKey = "unknown_key",
  Issuer = "issuer",
  Audience = "audience",
  Time = "time",
  Nonce = "nonce",
  Subject = "subject",
  Email = "email",
  NotConfirmed = "email_not_confirmed",
}
