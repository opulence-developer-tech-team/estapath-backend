export enum OrganizationStatus {
  Active = "active",
  Suspended = "suspended",
}

export enum OrganizationCreatedVia {
  SelfSignup = "self_signup",
  PlatformAdmin = "platform_admin",
  // Demo data from npm run seed (never in production).
  Seed = "seed",
}

// How new leads find a rep (Q33).
export enum LeadAssignment {
  CampaignThenRoundRobin = "campaign_then_round_robin",
  OwnerOnly = "owner_only",
}

// The AI plan an organisation is on (5a: one plan; its allowance can be
// changed per organisation by a platform admin).
export enum AiPlan {
  Pilot = "pilot",
}
