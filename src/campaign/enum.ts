// The eight platforms of spec §2b. Offline sources (referral, realtor,
// walk-in) are buyer sources, not campaign platforms.
export enum CampaignPlatform {
  WhatsApp = "whatsapp",
  PhoneCall = "phone_call",
  Sms = "sms",
  Facebook = "facebook",
  Instagram = "instagram",
  TikTok = "tiktok",
  Snapchat = "snapchat",
  X = "x",
}

// Where the short link sends the buyer.
export enum DestinationChannel {
  WhatsApp = "whatsapp",
  Messenger = "messenger",
  Instagram = "instagram",
  ExternalLink = "external_link",
}

// How the lead is captured. Stage 1 offers tracked links and QR codes; the
// lead-form methods arrive with their integrations (Stages 2 and 5).
export enum LeadCaptureMethod {
  TrackedLink = "tracked_link",
  QrCode = "qr_code",
  MetaLeadAds = "meta_lead_ads",
  TikTokLeadForm = "tiktok_lead_form",
  SnapchatLeadForm = "snapchat_lead_form",
}

export enum CampaignStatus {
  Active = "active",
  Paused = "paused",
  Ended = "ended",
}
