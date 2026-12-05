import { CampaignPlatform, LeadCaptureMethod } from "./enum";

// WhatsApp's prefilled text is capped at 140 characters (07 §4) with the
// code added: " [ref " + up to 12 + "]" leaves 121 for the message.
const WHATSAPP_PREFILL_MAX = 140;
const REF_SUFFIX_MAX = " [ref ]".length + 12;

export const CAMPAIGN_LIMITS = {
  name: 120,
  whatsappPrefill: WHATSAPP_PREFILL_MAX,
  prefilledMessage: WHATSAPP_PREFILL_MAX - REF_SUFFIX_MAX,
  pageId: 100,
  url: 500,
  maxAdSpendMinor: 1_000_000_000_000_00,
};

// Uppercase letters, digits and hyphens, 3 to 12 (07 §4).
export const REF_CODE_REGEX = /^[A-Z0-9-]{3,12}$/;

// A ref code inside a message: "[ref TK-07]", "ref: TK-07", "REF TK-07".
export const REF_CODE_IN_TEXT = /\bref\b[\s:#-]*([A-Za-z0-9][A-Za-z0-9-]{2,11})\b/gi;

// Generated codes start with the platform: TK-07, IG-12.
export const REF_CODE_PREFIX: Record<CampaignPlatform, string> = {
  [CampaignPlatform.WhatsApp]: "WA",
  [CampaignPlatform.PhoneCall]: "PC",
  [CampaignPlatform.Sms]: "SM",
  [CampaignPlatform.Facebook]: "FB",
  [CampaignPlatform.Instagram]: "IG",
  [CampaignPlatform.TikTok]: "TK",
  [CampaignPlatform.Snapchat]: "SC",
  [CampaignPlatform.X]: "X",
};

export const STAGE_1_CAPTURE_METHODS = [LeadCaptureMethod.TrackedLink, LeadCaptureMethod.QrCode];

// The WhatsApp message a buyer sends when none is set.
export const DEFAULT_PREFILL = "Hi, I'm interested";

// The message a WhatsApp link opens with: the campaign's text and its code.
export const prefillWithRef = (message: string | undefined, refCode: string) => `${(message ?? DEFAULT_PREFILL).trim()} [ref ${refCode}]`;

// At most this many codes are looked up from one message.
export const MAX_CODES_PER_MESSAGE = 5;
export const DETECT_TEXT_MAX = 4096;

// The codes written in a message, upper case, in order, without repeats.
export const refCodesIn = (text: string) => {
  const codes: string[] = [];
  for (const match of text.matchAll(REF_CODE_IN_TEXT)) {
    const code = match[1].toUpperCase();
    if (REF_CODE_REGEX.test(code) && !codes.includes(code)) codes.push(code);
    if (codes.length === MAX_CODES_PER_MESSAGE) break;
  }
  return codes;
};
