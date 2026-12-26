// Why a buyer, or one instalment, may not be reminded now (15 §5.3).
export enum ReminderStop {
  OptedOut = "opted_out",
  NoSale = "no_sale",
  SaleClosed = "sale_closed",
  RemindersOff = "reminders_off",
  Paused = "paused",
  // A payment that reaches this instalment is waiting to be checked.
  PaymentBeingChecked = "payment_being_checked",
}

export enum DueTiming {
  Soon = "due_soon",
  Today = "due_today",
  Overdue = "overdue",
}
