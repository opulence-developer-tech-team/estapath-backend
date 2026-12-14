import { moneyUtil } from "../utils/money";

// 11 §5: the amount as written ("₦250,000.00", "NGN 1.2m" is not accepted:
// a receipt states the exact sum) into minor units of the currency.
export const parseSum = (sum: string | null, currency: string): number | null => {
  if (!sum) return null;
  const cleaned = sum.replace(/[^\d.,]/g, "");
  if (!/\d/.test(cleaned)) return null;
  const exponent = moneyUtil.exponent(currency);
  // The last "." or "," followed by exactly the currency's decimals is the
  // decimal point; every other separator groups thousands.
  const decimal = exponent > 0 ? cleaned.match(new RegExp(`[.,](\\d{${exponent}})$`)) : null;
  const whole = (decimal ? cleaned.slice(0, decimal.index) : cleaned).replace(/[.,]/g, "");
  if (!/^\d{1,13}$/.test(whole)) return null;
  const minor = Number(whole) * 10 ** exponent + (decimal ? Number(decimal[1]) : 0);
  return Number.isSafeInteger(minor) && minor > 0 ? minor : null;
};

// Every amount written in a text, in minor units, for the check that a
// pasted alert states the amount read (11 §5).
export const sumsInText = (text: string, currency: string): Set<number> => {
  const found = new Set<number>();
  for (const match of text.matchAll(/\d[\d,.]*/g)) {
    const minor = parseSum(match[0].replace(/[.,]$/, ""), currency);
    if (minor !== null) found.add(minor);
  }
  return found;
};

export const isCalendarDate = (value: string) => {
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
};

// Names compared as words: case, accents, punctuation and order ignored.
// nameTokens keeps one-letter initials ("A. Obi" gives a, obi).
export const nameTokens = (name: string) =>
  name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z\s]/g, " ")
    .split(/\s+/)
    .filter(Boolean);

export const nameWords = (name: string) => nameTokens(name).filter((word) => word.length > 1);
