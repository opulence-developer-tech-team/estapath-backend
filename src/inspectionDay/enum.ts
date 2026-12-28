export enum InspectionDayStatus {
  Open = "open",
  Closed = "closed",
  Cancelled = "cancelled",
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
