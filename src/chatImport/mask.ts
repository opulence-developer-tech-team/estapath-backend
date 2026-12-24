import { CountryCode, findPhoneNumbersInText, parsePhoneNumberFromString } from "libphonenumber-js";
import { maskSensitive } from "../receipt/privacy";
import { phoneUtil } from "../utils/phone";

// 13 §4.7. What is stored: message bodies with bank, card, BVN and NIN
// numbers removed (receipt/privacy.ts, which also removes an 11-digit local
// phone number: it can't be told from a NIN). What a prompt gets, on top:
// phone numbers as [phone] and emails as [email] (Q47), and people as roles.

export const PHONE = "[phone]";
export const EMAIL = "[email]";
const EMAIL_PATTERN = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const PHONE_LABEL = /^[+\d][\d\s().-]{5,24}$/;

// A message body as it is stored.
export const maskBody = (text: string) => maskSensitive(text).text;

// A sender label that is a phone number: its E.164 form for matching the
// buyer (computed before masking, never kept) and the label as stored, with
// the last four digits only.
export const readLabel = (label: string, country: string): { e164: string | null; stored: string } => {
  if (!PHONE_LABEL.test(label)) return { e164: null, stored: label };
  const e164 = phoneUtil.toE164(label, country);
  if (!e164) return { e164: null, stored: label };
  const code = parsePhoneNumberFromString(e164)?.countryCallingCode;
  const prefix = label.trim().startsWith("+") && code ? `+${code} ` : "";
  return { e164, stored: `${prefix}••• ••• ${e164.slice(-4)}` };
};

// Phone numbers and emails out of text for a prompt (after maskBody).
export const maskForPrompt = (text: string, country: string): string => {
  let out = text.replace(EMAIL_PATTERN, EMAIL);
  const found = findPhoneNumbersInText(out, country as CountryCode);
  for (const number of [...found].sort((a, b) => b.startsAt - a.startsAt)) out = `${out.slice(0, number.startsAt)}${PHONE}${out.slice(number.endsAt)}`;
  return out;
};

// A rep's own note (an inspection's, correction 2.7) for a prompt: every
// kind of number and the emails out.
export const maskNoteForPrompt = (note: string, country: string) => maskForPrompt(maskBody(note), country);
