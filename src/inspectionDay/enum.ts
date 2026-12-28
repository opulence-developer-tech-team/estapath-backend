export enum InspectionDayStatus {
  Open = "open",
  Closed = "closed",
  Cancelled = "cancelled",
}

// What a person at the gate taps (17 §B4).
export enum DayMark {
  Came = "came",
  DidNotCome = "did_not_come",
}

// Whose phone number somebody at the gate typed (§B2).
export enum GateFound {
  // Theirs to mark: one tap.
  Known = "known",
  // Another rep's buyer: who has them, never the buyer's name (Q34).
  Taken = "taken",
  New = "new",
  OnTheList = "on_the_list",
}

// What happened to each buyer someone asked to add (17 §B2).
export enum AddResult {
  Added = "added",
  // The visit they already had is now on this day.
  Moved = "moved",
  AlreadyOn = "already_on",
  HasVisit = "has_visit",
  NotYours = "not_yours",
  NoSeat = "no_seat",
}

// A buyer who already has a visit at this estate that week.
export enum EarlierVisit {
  Move = "move",
  KeepBoth = "keep_both",
}
