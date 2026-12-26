// The pipeline, exactly as spec §3 names it.
export enum BuyerStage {
  Enquiry = "enquiry",
  Contacted = "contacted",
  Qualified = "qualified",
  InspectionScheduled = "inspection_scheduled",
  InspectionCompleted = "inspection_completed",
  Negotiation = "negotiation",
  Purchased = "purchased",
  PayingInstalments = "paying_instalments",
  FullyPaid = "fully_paid",
  Lost = "lost",
}

// Where the buyer came from (Q31): the eight platforms, then offline sources.
export enum BuyerSource {
  WhatsApp = "whatsapp",
  Facebook = "facebook",
  Instagram = "instagram",
  TikTok = "tiktok",
  X = "x",
  Snapchat = "snapchat",
  PhoneCall = "phone_call",
  Sms = "sms",
  Referral = "referral",
  Realtor = "realtor",
  WalkIn = "walk_in",
  Import = "import",
  Other = "other",
}

export enum BuyerLocationType {
  InCountry = "in_country",
  Abroad = "abroad",
}

export enum LostReason {
  Price = "price",
  Location = "location",
  WentElsewhere = "went_elsewhere",
  NoResponse = "no_response",
  NotReady = "not_ready",
  FraudFear = "fraud_fear",
  Other = "other",
}

export enum PreferredChannel {
  WhatsApp = "whatsapp",
  Sms = "sms",
  Call = "call",
  Messenger = "messenger",
  Instagram = "instagram",
}

// The two per-buyer automation switches (spec §4); there is no other AI
// on/off field.
export enum BuyerSwitch {
  SalesAutomation = "salesAutomation",
  PaymentReminders = "paymentReminders",
}

// Phase 6 (15 §5.1): why nobody may contact a buyer now.
export enum ContactStop {
  OptedOut = "opted_out",
  NoPhone = "no_phone",
}

// The next follow-up chosen after a contact or a visit (15 §4.2).
export enum FollowUpChoice {
  // Leave the one already set, exactly as it is (correction 3.4).
  Keep = "keep",
  Set = "set",
  None = "none",
}
