// Where an import is (09 §3). The happy path is uploaded → mapping (sheets
// only) → review → dry_run → confirmed → importing → done. Editing a row after
// the dry run goes back to review; an import can be undone within 30 days.
export enum ImportBatchStatus {
  Uploaded = "uploaded",
  Mapping = "mapping",
  Review = "review",
  DryRun = "dry_run",
  Confirmed = "confirmed",
  Importing = "importing",
  Done = "done",
  Failed = "failed",
  Undoing = "undoing",
  Undone = "undone",
  Abandoned = "abandoned",
}

// A spreadsheet (CSV or Excel) or photos of ledger pages.
export enum ImportSourceKind {
  Sheet = "sheet",
  Photo = "photo",
}

// The file types a sheet may be, read from the bytes, not the name.
export enum SheetFormat {
  Csv = "csv",
  Xlsx = "xlsx",
}

// What a column (or a photo's cell) holds. "ignore" columns are kept as text
// on the row and never used.
export enum ImportField {
  BuyerName = "buyer_name",
  Phone = "phone",
  Email = "email",
  Unit = "unit",
  Price = "price",
  Plan = "plan",
  SaleDate = "sale_date",
  PaymentDate = "payment_date",
  Amount = "payment_amount",
  Reference = "reference",
  Notes = "notes",
  Ignore = "ignore",
}

// How a date with every part ≤ 12 is read (decision D8: the market's order).
export enum DateOrder {
  DayFirst = "day_first",
  MonthFirst = "month_first",
}

// Work done in the background (09 §10), one at a time per batch.
export enum ImportJobKind {
  // Sheets: parse, then propose the column mapping. Photos: read every page.
  Read = "read",
  // Sheets: convert every cell with the accepted mapping (the row reader for
  // cells code couldn't convert).
  Convert = "convert",
  DryRun = "dry_run",
  Import = "import",
  Undo = "undo",
}

export enum ImportJobState {
  Queued = "queued",
  Running = "running",
}

// A row's confidence (09 §5): mostly computed, not asked of the model.
export enum ImportConfidence {
  High = "high",
  Check = "check",
  Low = "low",
}

// What the reviewer decided for a row.
export enum ImportRowDecision {
  Import = "import",
  Skip = "skip",
}

// Where a value came from.
export enum ImportValueSource {
  // Converted by code from its own cell.
  Code = "code",
  // Read by the AI row reader and found in its cell's text.
  Reader = "reader",
  // Read from a photo; its text re-parsed by code.
  Photo = "photo",
  // Typed or chosen by the reviewer.
  Person = "person",
}

// Why a row needs a look. Blocking issues stop the row from being imported
// until a person fixes or skips it.
export enum ImportIssue {
  UnreadableAmount = "unreadable_amount",
  UnreadableDate = "unreadable_date",
  AmbiguousDate = "ambiguous_date",
  FutureDate = "future_date",
  InvalidPhone = "invalid_phone",
  MissingBuyer = "missing_buyer",
  MissingUnit = "missing_unit",
  MissingPrice = "missing_price",
  MissingSaleDate = "missing_sale_date",
  DuplicatePayment = "duplicate_payment",
  PhoneMatchesExistingBuyer = "phone_matches_existing_buyer",
  NameDiffersForPhone = "name_differs_for_phone",
  UnitAlreadySold = "unit_already_sold",
  PlanUnknown = "plan_unknown",
  PaidMoreThanPrice = "paid_more_than_price",
  ConflictingSaleDetails = "conflicting_sale_details",
  // Refunds, reversals and plan changes from before Estapath (D9).
  NeedsPerson = "needs_person",
  LowConfidence = "low_confidence",
  // A photo line the model read but whose text gives no usable value.
  NotARecord = "not_a_record",
}

// Why a row is skipped before anyone looks (09 §4 step 2).
export enum ImportSkipReason {
  Blank = "blank",
  Totals = "totals",
  Header = "header",
  NotARecord = "not_a_record",
  Duplicate = "duplicate",
  Person = "person",
}

// The undo limits (09 §8): each blocks the whole undo.
export enum UndoBlock {
  TooOld = "too_old",
  OtherMoneyOnSale = "other_money_on_sale",
  PaymentChanged = "payment_changed",
  PlanChanged = "plan_changed",
  SaleCancelled = "sale_cancelled",
  // The organisation requires a different person to verify (Q22), and the
  // pending payments were recorded by the person undoing.
  DifferentPersonNeeded = "different_person_needed",
  NotFinished = "not_finished",
}

// Who proposed the column mapping on screen.
export enum MappingSource {
  Ai = "ai",
  // The header guess, when the AI was unavailable.
  Guess = "guess",
  Person = "person",
}

// The review screen's bulk actions (09 §5).
export enum BulkRowAction {
  AcceptHigh = "accept_high",
  SkipIssue = "skip_issue",
  VerifyAll = "verify_all",
  UnverifyAll = "unverify_all",
}

// Who set a row's decision: the rules, or a person (a person's choice stays).
export enum DecisionBy {
  Rules = "rules",
  Person = "person",
}
