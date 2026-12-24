export enum InspectionType {
  Physical = "physical",
  Video = "video",
}

export enum InspectionStatus {
  Scheduled = "scheduled",
  Completed = "completed",
  NoShow = "no_show",
  Cancelled = "cancelled",
}

export enum InterestLevel {
  High = "high",
  Medium = "medium",
  Low = "low",
  None = "none",
}

// 5d (13 §8): the outcome form's fields, as a Fill in with AI answer names
// the ones it left empty.
export enum OutcomeField {
  InterestLevel = "interest_level",
  Objections = "objections",
  Notes = "notes",
  NextAction = "next_action",
  NextActionAt = "next_action_at",
}
