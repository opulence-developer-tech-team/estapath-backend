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

export enum MessageAnswer {
  Sent = "sent",
  NotSent = "not_sent",
}

export enum MessageLanguage {
  English = "en",
  Pidgin = "pcm",
}
