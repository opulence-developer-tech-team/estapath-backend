import { CountryCode, findPhoneNumbersInText, parsePhoneNumberFromString } from "libphonenumber-js";
import { maskSensitive } from "../receipt/privacy";
import { phoneUtil } from "../utils/phone";

// 13 §4.7. What is stored: message bodies with bank, card, BVN and NIN
// numbers removed (receipt/privacy.ts, which also removes an 11-digit local
// phone number: it can't be told from a NIN). What a prompt gets, on top:
// phone numbers as [phone] and emails as [email] (Q47), and people as roles.

export const PHONE = "[phone]";
export const EMAIL = "[email]";
// An email, tried at one place in each run of the characters before "@"
// (final fix 1.1). Tried from every character, a long run of them took
// time growing with the square of its length; from anywhere in one run the
// answer is the same (the part before "@" always reaches the run's end), so
// one try per run finds the same emails.
const EMAIL_AT = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/y;
const isLocal = (char: string) => /[A-Za-z0-9._%+-]/.test(char);
export const withoutEmails = (text: string) => {
  const parts: string[] = [];
  let kept = 0;
  let i = 0;
  while (i < text.length) {
    if (!isLocal(text[i])) {
      i++;
      continue;
    }
    EMAIL_AT.lastIndex = i;
    const found = EMAIL_AT.exec(text);
    if (found) {
      parts.push(text.slice(kept, i), EMAIL);
      i += found[0].length;
      kept = i;
      continue;
    }
    while (i < text.length && isLocal(text[i])) i++;
  }
  parts.push(text.slice(kept));
  return parts.join("");
};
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
  let out = withoutEmails(text);
  const found = findPhoneNumbersInText(out, country as CountryCode);
  for (const number of [...found].sort((a, b) => b.startsAt - a.startsAt)) out = `${out.slice(0, number.startsAt)}${PHONE}${out.slice(number.endsAt)}`;
  return out;
};

const SHORT_NAME = 2;
// Every word of a person's name out of a text for a prompt.
export const withoutName = (text: string, name: string): string => {
  const names = (name.normalize("NFC").match(/[\p{L}\p{M}]+/gu) ?? []).filter((part) => part.length >= SHORT_NAME);
  return names.length ? text.normalize("NFC").replace(new RegExp(`(?<![\\p{L}\\p{M}])(?:${names.join("|")})(?![\\p{L}\\p{M}])`, "giu"), "[buyer]") : text;
};

// A rep's own note (an inspection's, correction 2.7) for a prompt: every
// kind of number and the emails out.
export const maskNoteForPrompt = (note: string, country: string) => maskForPrompt(maskBody(note), country);
