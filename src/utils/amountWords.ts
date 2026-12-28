import { ICurrencyWords } from "../market/interface";
import { moneyUtil } from "./money";

// An amount in words, as a paper receipt has it (17 §A4): "Four million,
// five hundred thousand naira", "Five hundred thousand naira, fifty kobo".
// By code, from the integer amount, up to the largest the ledger allows.
const ONES = ["", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
const TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
const GROUPS = ["", "thousand", "million", "billion", "trillion", "quadrillion"];

const underHundred = (value: number) => (value < 20 ? ONES[value] : [TENS[Math.floor(value / 10)], ONES[value % 10]].filter(Boolean).join("-"));
const underThousand = (value: number) => {
  const [hundreds, rest] = [Math.floor(value / 100), value % 100];
  return [hundreds && `${ONES[hundreds]} hundred`, rest && underHundred(rest)].filter(Boolean).join(" and ");
};

const numberWords = (value: number): string => {
  if (value === 0) return "zero";
  const parts: string[] = [];
  for (let left = value, group = 0; left > 0; left = Math.floor(left / 1000), group++) {
    const three = left % 1000;
    if (three) parts.unshift([underThousand(three), GROUPS[group]].filter(Boolean).join(" "));
  }
  // "One million and five", but "one million, five hundred".
  const last = value % 1000;
  if (parts.length > 1 && last > 0 && last < 100) return `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
  return parts.join(", ");
};

// A currency no market file names: "Five hundred US dollars, 50/100".
const nameOf = (currency: string) => new Intl.NumberFormat("en", { style: "currency", currency, currencyDisplay: "name" }).formatToParts(2).find((part) => part.type === "currency")!.value;

export const amountWords = (amountMinor: number, currency: string, names?: ICurrencyWords) => {
  const unit = 10 ** moneyUtil.exponent(currency);
  const [major, minor] = [Math.floor(amountMinor / unit), amountMinor % unit];
  const said = [(major || !minor || !names) && `${numberWords(major)} ${names?.major ?? nameOf(currency)}`, minor && (names ? `${numberWords(minor)} ${names.minor}` : `${minor}/${unit}`)].filter(Boolean).join(", ");
  return said[0].toUpperCase() + said.slice(1);
};
