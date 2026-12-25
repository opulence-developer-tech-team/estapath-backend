import { DateOrder } from "./enum";
import { phoneUtil } from "../utils/phone";

// Code reads every cell it can (09 §4 step 3); only what it can't goes to
// the AI row reader, and whatever the reader returns is checked here
// against the cell's own text.

const MONTHS: Record<string, number> = {
  jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4, may: 5, jun: 6, june: 6,
  jul: 7, july: 7, aug: 8, august: 8, sep: 9, sept: 9, september: 9, oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12,
};
const MONTH_NAME = Object.keys(MONTHS).join("|");

// Currency marks people put around an amount. The batch's own are dropped;
// any other currency's makes the amount unreadable, for a person to decide
// ("$500" in a naira ledger is not ₦500).
const CURRENCY_MARKS: Record<string, RegExp> = {
  NGN: /₦|naira|ngn|\bn(?=\s?\d)/gi,
  USD: /\$|usd|dollars?/gi,
  EUR: /€|eur|euros?/gi,
  GBP: /£|gbp|pounds?/gi,
};
const foreignMark = (text: string, currency: string) => Object.entries(CURRENCY_MARKS).some(([code, marks]) => code !== currency && new RegExp(marks.source, "i").test(text));
const ownMarks = (currency: string) => CURRENCY_MARKS[currency] ?? /(?!)/g;
const MULTIPLIERS: Record<string, number> = { k: 1_000, m: 1_000_000, mn: 1_000_000, million: 1_000_000, b: 1_000_000_000, bn: 1_000_000_000, billion: 1_000_000_000 };
// One amount: 1,200,000 / 1200000 / 1.2m / 600k / 4.8 million, with an optional sign or brackets.
// Final fix 1.1: the number alone, starting where a run of digits starts.
// The old pattern also took an optional "(", "-" and ")" around it, which
// nothing read; with its spaces on both sides of each, a long run of spaces
// (or of digits before a letter) was tried from every character, so 60,000
// characters took 19 s. The same numbers are found.
const AMOUNT_TOKEN = /(?<!\d)(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d+))?(?:\s*(k|mn|m|million|bn|b|billion))?\b/gi;

export interface IAmountReading {
  minor: number;
  // A negative or bracketed amount: money going out (a refund), D9.
  negative: boolean;
}

const pad = (value: number) => String(value).padStart(2, "0");

export const isoDate = (year: number, month: number, day: number): string | null => {
  if (month < 1 || month > 12 || day < 1 || day > 31 || year < 1900 || year > 2200) return null;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return `${year}-${pad(month)}-${pad(day)}`;
};

const fullYear = (text: string) => {
  const year = Number(text);
  return text.length === 2 ? 2000 + year : year;
};

class ImportConvert {
  // A cell is blank when it holds nothing but spaces and dashes.
  public isBlank(text: string | undefined) {
    return !text || /^[\s\-–—_.]*$/.test(text);
  }

  public cleanText(text: string) {
    return text.replace(/\s+/g, " ").trim();
  }

  // ---- amounts ---------------------------------------------------------------

  private toMinor(whole: string, fraction: string | undefined, suffix: string | undefined, exponent: number): number | null {
    const multiplier = suffix ? MULTIPLIERS[suffix.toLowerCase()] : 1;
    const digits = whole.replace(/,/g, "");
    // Whole currency units × multiplier, then minor units: in integers, so
    // 1.2m is exactly 1,200,000 and never 1,199,999.99.
    const fractionDigits = fraction ?? "";
    const scale = 10 ** fractionDigits.length;
    const units = BigInt(digits) * BigInt(scale) + BigInt(fractionDigits || "0");
    const scaled = units * BigInt(multiplier) * BigInt(10 ** exponent);
    if (scaled % BigInt(scale) !== 0n) return null;
    const minor = scaled / BigInt(scale);
    return minor <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(minor) : null;
  }

  // The amount a cell states, when it states exactly one and nothing else.
  public amount(text: string, exponent: number, currency: string): IAmountReading | null {
    if (foreignMark(text, currency)) return null;
    const plain = this.cleanText(text).replace(ownMarks(currency), "").trim();
    if (!plain) return null;
    const match = /^(\()?\s*(-)?\s*(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d+))?\s*(k|mn|m|million|bn|b|billion)?\s*(\))?$/i.exec(plain);
    if (!match) return null;
    const [, open, minus, whole, fraction, suffix, close] = match;
    if (Boolean(open) !== Boolean(close)) return null;
    // A fraction longer than the currency allows, with no multiplier, is not money we can read.
    if (fraction && !suffix && fraction.length > exponent) return null;
    const minor = this.toMinor(whole, fraction, suffix, exponent);
    if (minor === null || minor === 0) return null;
    return { minor, negative: Boolean(minus || open) };
  }

  // Every amount a text mentions: what a reader's answer must be one of.
  public amountCandidates(text: string, exponent: number, currency: string): number[] {
    if (foreignMark(text, currency)) return [];
    const plain = this.cleanText(text).replace(ownMarks(currency), " ");
    const found = new Set<number>();
    for (const match of plain.matchAll(AMOUNT_TOKEN)) {
      const [, whole, fraction, suffix] = match;
      const minor = this.toMinor(whole, fraction, suffix, exponent);
      if (minor) found.add(minor);
    }
    return [...found];
  }

  // ---- dates -----------------------------------------------------------------

  // A date written with numbers (02/03/2026, 2-3-26, 2026-03-02) or a month
  // name (5th July 2026, Jul 5 2026, 05-Jul-26). `ambiguous` when the day and
  // month could be either way round and the order was used to decide.
  public date(text: string, order: DateOrder): { iso: string; ambiguous: boolean } | null {
    const plain = this.cleanText(text).toLowerCase().replace(/,/g, " ").replace(/\s+/g, " ");
    let match = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[ t].*)?$/.exec(plain);
    if (match) {
      const iso = isoDate(Number(match[1]), Number(match[2]), Number(match[3]));
      return iso ? { iso, ambiguous: false } : null;
    }
    match = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})$/.exec(plain);
    if (match) {
      const a = Number(match[1]);
      const b = Number(match[2]);
      const year = fullYear(match[3]);
      const dayFirst = isoDate(year, b, a);
      const monthFirst = isoDate(year, a, b);
      if (dayFirst && monthFirst && a !== b) return { iso: order === DateOrder.DayFirst ? dayFirst : monthFirst, ambiguous: true };
      const iso = dayFirst ?? monthFirst;
      return iso ? { iso, ambiguous: false } : null;
    }
    const named = new RegExp(`^(\\d{1,2})(?:st|nd|rd|th)?(?: of)?[ -](${MONTH_NAME})\\.?[ -](\\d{4}|\\d{2})$`).exec(plain);
    if (named) {
      const iso = isoDate(fullYear(named[3]), MONTHS[named[2]], Number(named[1]));
      return iso ? { iso, ambiguous: false } : null;
    }
    const monthFirst = new RegExp(`^(${MONTH_NAME})\\.? (\\d{1,2})(?:st|nd|rd|th)? (\\d{4})$`).exec(plain);
    if (monthFirst) {
      const iso = isoDate(Number(monthFirst[3]), MONTHS[monthFirst[1]], Number(monthFirst[2]));
      return iso ? { iso, ambiguous: false } : null;
    }
    return null;
  }

  // Whether a date the reader gave can be read from the text: its day, its
  // month (as a number or a name) and its year all appear there.
  public dateInText(iso: string, text: string): boolean {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
    if (!match) return false;
    const [, year, month, day] = match;
    const plain = this.cleanText(text).toLowerCase();
    const numbers = (plain.match(/\d+/g) ?? []).map(Number);
    const hasYear = plain.includes(year) || numbers.includes(Number(year.slice(2)));
    const monthNumber = Number(month);
    const monthNames = Object.entries(MONTHS)
      .filter(([, value]) => value === monthNumber)
      .map(([name]) => name);
    const hasMonth = numbers.includes(monthNumber) || monthNames.some((name) => new RegExp(`\\b${name}\\b`).test(plain));
    return hasYear && hasMonth && numbers.includes(Number(day));
  }

  // ---- phones and names -------------------------------------------------------

  public phone(text: string, country: string): string | null {
    const plain = this.cleanText(text);
    if (!/^[+\d][\d\s().-]{5,24}$/.test(plain)) return null;
    // A national number written without its leading 0 (8031110003) is read as
    // the same number.
    return phoneUtil.toE164(plain, country) ?? phoneUtil.toE164(`0${plain.replace(/\D/g, "")}`, country);
  }

  public phoneInText(e164: string, text: string, country: string): boolean {
    const digits = phoneUtil.digits(text);
    const national = phoneUtil.toE164(e164, country) ? e164.replace(/^\+\d{1,3}/, "") : "";
    return Boolean(national) && digits.includes(national);
  }

  // A person's name: letters, spaces and the marks names use; no digits.
  public name(text: string): string | null {
    const plain = this.cleanText(text);
    if (plain.length < 2 || plain.length > 80) return null;
    if (!/^[\p{L}][\p{L}\p{M} .'’-]*$/u.test(plain)) return null;
    return plain;
  }

  public nameInText(name: string, text: string): boolean {
    const squash = (value: string) => value.toLowerCase().replace(/[^\p{L}]/gu, "");
    return squash(name).length >= 2 && squash(text).includes(squash(name));
  }

  public email(text: string): string | null {
    const plain = this.cleanText(text).toLowerCase();
    return /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/.test(plain) && plain.length <= 254 ? plain : null;
  }

  // ---- rows that aren't records ----------------------------------------------

  // "TOTAL", "Grand total", "Sum", "Balance b/f" … in any cell.
  public isTotalsText(text: string) {
    return /^(grand\s+)?(sub\s*)?totals?\b|^sum\b|^balance\s+(b\/f|c\/f|brought|carried)/i.test(this.cleanText(text));
  }

  // Money going back out, or a change of plan, written in words (D9).
  public needsPerson(text: string) {
    return /\b(refund(ed)?|revers(al|ed)|bounced|chargeback|plan change|changed? (the )?plan|transfer(red)? to)\b/i.test(text);
  }

  // A header row: two or more filled cells and not a digit among them.
  public isHeaderRow(cells: string[]) {
    const filled = cells.filter((cell) => !this.isBlank(cell));
    return filled.length >= 2 && filled.every((cell) => !/\d/.test(cell));
  }
}

export const importConvert = new ImportConvert();
