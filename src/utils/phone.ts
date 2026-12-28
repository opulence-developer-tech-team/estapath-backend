import { CountryCode, parsePhoneNumberFromString } from "libphonenumber-js";
// The full number data: the small set can't tell a landline from a mobile.
import { parsePhoneNumberFromString as parseWithTypes } from "libphonenumber-js/max";

// Phone numbers are stored in E.164 (spec §2a). People type them the way
// they say them ("0803 123 4567", "+234 803…", "(0803) 123-4567"); a number
// without a country code is read in the organisation's country.
export const E164_REGEX = /^\+[1-9]\d{6,14}$/;

class PhoneUtil {
  // The E.164 form, or null when it isn't a valid number.
  public toE164(input: string, defaultCountry: string): string | null {
    const parsed = parsePhoneNumberFromString(input.trim(), defaultCountry as CountryCode);
    if (!parsed || !parsed.isValid()) return null;
    return parsed.number;
  }

  // A landline can be called, not messaged (15 §7.4). A number whose type
  // isn't known counts as a mobile.
  public isLandline(e164: string) {
    return parseWithTypes(e164)?.getType() === "FIXED_LINE";
  }

  // As people read it: "+234 803 555 0142".
  public display(e164: string) {
    return parsePhoneNumberFromString(e164)?.formatInternational() ?? e164;
  }

  // Digits only, for searching by part of a number.
  public digits(input: string) {
    return input.replace(/\D/g, "");
  }

  // For logs: never a whole number at info level (spec §9).
  public mask(e164: string) {
    return e164.length > 6 ? `${e164.slice(0, 4)}•••${e164.slice(-3)}` : "•••";
  }
}

export const phoneUtil = new PhoneUtil();
