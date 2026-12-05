// How a buyer was linked to a campaign or source (07 §4). Later stages add
// the lead-form and ad captures.
export enum CapturedVia {
  TrackedLink = "tracked_link",
  QrCode = "qr_code",
  RefCodeInMessage = "ref_code_in_message",
  MetaLeadAds = "meta_lead_ads",
  TikTokLeadForm = "tiktok_lead_form",
  SnapchatLeadForm = "snapchat_lead_form",
  ClickToWhatsAppAd = "click_to_whatsapp_ad",
  Manual = "manual",
  Import = "import",
}

// The campaign platforms plus offline (referral, realtor, walk-in).
export enum AttributionPlatform {
  WhatsApp = "whatsapp",
  PhoneCall = "phone_call",
  Sms = "sms",
  Facebook = "facebook",
  Instagram = "instagram",
  TikTok = "tiktok",
  Snapchat = "snapchat",
  X = "x",
  Offline = "offline",
}
