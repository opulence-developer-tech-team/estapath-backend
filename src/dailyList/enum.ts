// Why a buyer is on the daily list (15 §2.1), most urgent first.
export enum DailyReason {
  InspectionToday = "inspection_today",
  NewBuyer = "new_buyer",
  FollowUpOverdue = "follow_up_overdue",
  InstalmentOverdue = "instalment_overdue",
  FollowUpToday = "follow_up_today",
  InspectionOutcome = "inspection_outcome",
  InspectionTomorrow = "inspection_tomorrow",
  // Its own section, below the list (15 §2.3).
  NoNextStep = "no_next_step",
}

// The one main action of a row (15 §4.1, §5.2, §5.3).
export enum DailyAction {
  SendMessage = "send_message",
  Call = "call",
  AddPhone = "add_phone",
  RecordOutcome = "record_outcome",
  GiveToRep = "give_to_rep",
  CheckPayment = "check_payment",
  TurnOnReminders = "turn_on_reminders",
  // Nobody may be messaged: the date is the only thing to change.
  ChooseDate = "choose_date",
  OpenInspection = "open_inspection",
  SetNextStep = "set_next_step",
}

// How a buyer was contacted, as the list reads it from the timeline.
export enum ContactKind {
  Message = "message",
  AnsweredCall = "answered_call",
  MissedCall = "missed_call",
}
