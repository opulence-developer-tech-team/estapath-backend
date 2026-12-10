export enum PropertyInfoStatus {
  Draft = "draft",
  Approved = "approved",
  Discarded = "discarded",
}

export enum TitleDocumentStatus {
  Obtained = "obtained",
  InProgress = "in_progress",
  NotStarted = "not_started",
}

export enum InfrastructureStatus {
  Done = "done",
  InProgress = "in_progress",
  Planned = "planned",
}

export enum Weekday {
  Monday = "monday",
  Tuesday = "tuesday",
  Wednesday = "wednesday",
  Thursday = "thursday",
  Friday = "friday",
  Saturday = "saturday",
  Sunday = "sunday",
}

// When an extra fee is paid (spec §15 item 13: "what's included and extra fees").
export enum FeeTiming {
  WithDeposit = "with_deposit",
  BeforeAllocation = "before_allocation",
  WithDocuments = "with_documents",
  BeforeBuilding = "before_building",
  Yearly = "yearly",
  Other = "other",
}

// The video sites an estate's links may point to (Part 1, 10 December).
export enum VideoHost {
  YouTube = "youtube",
  Instagram = "instagram",
  TikTok = "tiktok",
  Facebook = "facebook",
  GoogleDrive = "google_drive",
}
