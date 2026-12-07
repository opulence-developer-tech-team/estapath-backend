// What the AI needs for an estate before it can be switched on (spec §15
// item 13). Each is checked against the latest APPROVED property information.
export enum AiReadinessItem {
  PricesAndPlans = "prices_and_plans",
  LocationAndDirections = "location_and_directions",
  TitleDocuments = "title_documents",
  IncludedAndFees = "included_and_fees",
  InspectionTimes = "inspection_times",
  BuyerQuestions = "buyer_questions",
}

// An estate's AI as people see it: off; on and working; or on but handed
// to a person because something it needs is missing.
export enum EstateAiState {
  Off = "off",
  Active = "active",
  Inactive = "inactive",
}

// How close an organisation (or the platform) is to its monthly AI limit.
export enum AiLimitLevel {
  Ok = "ok",
  Warning = "warning",
  Reached = "reached",
}

export enum AiAlertScope {
  Organization = "organization",
  Platform = "platform",
}

// A change that could leave an estate's AI without what it needs: asked
// about before the change is made, so the person is warned (§15 item 13).
export enum AiImpactChange {
  ApproveVersion = "approve_version",
  DeactivatePlan = "deactivate_plan",
  DeletePlan = "delete_plan",
  ArchiveEstate = "archive_estate",
}
