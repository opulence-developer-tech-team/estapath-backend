// What the text of a message may hold in place of a name, date or figure
// (15 §6.2): code fills each one; nobody else writes them.
export enum MessageMarker {
  Buyer = "buyer",
  Rep = "rep",
  Company = "company",
  Estate = "estate",
  Plot = "plot",
  Amount = "amount",
  DueDate = "due_date",
  DaysOverdue = "days_overdue",
  VisitDate = "visit_date",
  VisitTime = "visit_time",
  VisitPlace = "visit_place",
  Fact = "fact",
}

// The same, for a message that carries a paper of ours (17 §A6).
export enum PaperMarker {
  Buyer = "buyer",
  Rep = "rep",
  Company = "company",
  // The whole receipt in words, from the same words as the file.
  Receipt = "receipt",
  ReceiptNumber = "receipt_number",
  // The statement in words, from the same words as the file.
  Statement = "statement",
}

// The same, for a message about a group day (17 §B6).
export enum DayMarker {
  Buyer = "buyer",
  Rep = "rep",
  Company = "company",
  Estate = "estate",
  VisitDate = "visit_date",
  VisitTime = "visit_time",
  MeetingPoint = "meeting_point",
}

export enum MessageAnswer {
  Sent = "sent",
  NotSent = "not_sent",
}

export enum MessageLanguage {
  English = "en",
  Pidgin = "pcm",
}

// Where a buyer's AI draft stands (15 §10).
export enum DraftState {
  // Being written now: another opening of the row waits for it.
  Asking = "asking",
  Ready = "ready",
  // The answer failed a check: kept, and not asked for again.
  Refused = "refused",
  // A timeout or an outage: one more try at a later opening.
  Failed = "failed",
}

// Which check an AI draft failed. Kept on the AI run, never shown.
export enum DraftRefusal {
  Marker = "marker",
  MissingMarker = "missing_marker",
  Fact = "fact",
  HiddenText = "hidden_text",
  Figure = "figure",
  Money = "money",
  Link = "link",
  Date = "date",
  Phrase = "phrase",
  Topic = "topic",
  TooLong = "too_long",
}
