import { CampaignPlatform } from "../campaign/enum";
import { AttributionPlatform } from "./enum";

// A campaign's platform as an attribution platform (same eight, by name).
export const ATTRIBUTION_PLATFORM: Record<CampaignPlatform, AttributionPlatform> = {
  [CampaignPlatform.WhatsApp]: AttributionPlatform.WhatsApp,
  [CampaignPlatform.PhoneCall]: AttributionPlatform.PhoneCall,
  [CampaignPlatform.Sms]: AttributionPlatform.Sms,
  [CampaignPlatform.Facebook]: AttributionPlatform.Facebook,
  [CampaignPlatform.Instagram]: AttributionPlatform.Instagram,
  [CampaignPlatform.TikTok]: AttributionPlatform.TikTok,
  [CampaignPlatform.Snapchat]: AttributionPlatform.Snapchat,
  [CampaignPlatform.X]: AttributionPlatform.X,
};
