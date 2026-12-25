// 11 §6: account numbers, BVN, NIN and card details never reach the model
// from pasted text, and never leave a read. Applied before the prompt and
// to every value read.

export const REMOVED = "[number removed]";

const luhn = (digits: string) => {
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let digit = Number(digits[digits.length - 1 - i]);
    if (i % 2 === 1) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
  }
  return sum % 10 === 0;
};

// Card numbers: 13 to 19 digits, spaces or dashes allowed between groups.
const CARD = /(?<![\dA-Za-z])\d(?:[ -]?\d){12,18}(?![\dA-Za-z])/g;
// Masked accounts or cards: digits with * or x standing for some of them.
const MASKED = /(?<![\dA-Za-z])[\d*xX•](?:[ -]?[\d*xX•]){7,22}(?![\dA-Za-z])/g;
// NUBAN accounts (10 digits), BVN and NIN (11 digits), standing alone.
const ACCOUNT_OR_ID = /(?<![\dA-Za-z])\d{10,11}(?![\dA-Za-z])/g;

// Fault 1.6: an account, BVN or NIN written in groups ("0123 456 789",
// "0123-456-789", "222 1234 5678"). A run of digit groups split by spaces or
// dashes is read whole: a run that is only money in thousands ("5 000 000
// 000", "1 500 000 2 000 000") or only dates is kept; otherwise each 10 or
// 11 digits of whole groups in it is removed, except a date in it and a
// spaced Nigerian mobile number (070, 080, 081, 090, 091: kept as before,
// it becomes [phone] in a prompt).
const SEP = "(?:[ \\u00A0]*-[ \\u00A0]*|[ \\u00A0])";
// After "+", an international number: kept, as before ([phone] in a prompt).
const GROUPED = new RegExp(`(?<![\\dA-Za-z,.+])\\d{1,5}(?:${SEP}\\d{1,5})+(?![\\dA-Za-z]|[,.]\\d)`, "g");
const THOUSANDS = "[1-9]\\d{0,2}(?:[ \\u00A0]\\d{3})+";
const DATE = `(?:(?:19|20)\\d{2}${SEP}\\d{1,2}${SEP}\\d{1,2}|\\d{1,2}${SEP}\\d{1,2}${SEP}(?:19|20)\\d{2}|\\d{1,2}-\\d{1,2}-\\d{2})`;
const ONLY_MONEY_OR_DATES = new RegExp(`^(?:${THOUSANDS}|${DATE})(?:${SEP}(?:${THOUSANDS}|${DATE}))*$`);
const DATE_AT = new RegExp(`^${DATE}(?![\\d])`);
const MOBILE = /^0[789][01]\d{8}$/;
// The rest of "+234 803 555 0101" after its country code.
const INTERNATIONAL_BEFORE = /\+\d{1,4}[ \u00A0-]*$/;

const maskGrouped = (run: string, count: () => void) => {
  if (ONLY_MONEY_OR_DATES.test(run)) return run;
  const groups = [...run.matchAll(/\d+/g)].map((match) => ({ start: match.index!, end: match.index! + match[0].length, digits: match[0] }));
  const cuts: { start: number; end: number }[] = [];
  for (let i = 0; i < groups.length; ) {
    const date = DATE_AT.exec(run.slice(groups[i].start));
    if (date) {
      const end = groups[i].start + date[0].length;
      while (i < groups.length && groups[i].end <= end) i++;
      continue;
    }
    let digits = "";
    let found = -1;
    for (let j = i; j < groups.length && digits.length < 11; j++) {
      digits += groups[j].digits;
      if (digits.length === 10 || digits.length === 11) found = j;
    }
    if (found < 0) {
      i++;
      continue;
    }
    const all = groups.slice(i, found + 1).map((group) => group.digits).join("");
    if (!(all.length === 11 && MOBILE.test(all))) cuts.push({ start: groups[i].start, end: groups[found].end });
    i = found + 1;
  }
  let out = run;
  for (const cut of cuts.reverse()) {
    count();
    out = `${out.slice(0, cut.start)}${REMOVED}${out.slice(cut.end)}`;
  }
  return out;
};

// "0123****89", "**** 4821", "0123xxxx89": some digits shown, the rest hidden.
const isMaskedNumber = (match: string) => {
  const digits = match.match(/\d/g)?.length ?? 0;
  if (/[*•]/.test(match)) return digits >= 2;
  return /[xX]/.test(match) && digits >= 4;
};

export interface IMasked {
  text: string;
  removed: number;
}

export const maskSensitive = (input: string): IMasked => {
  let removed = 0;
  const replace = (pattern: RegExp, test: (match: string) => boolean) => (text: string) =>
    text.replace(pattern, (match) => {
      if (!test(match)) return match;
      removed++;
      return REMOVED;
    });
  const steps = [
    // A card number, but never money in thousands or dates (fault 1.6).
    replace(CARD, (match) => !ONLY_MONEY_OR_DATES.test(match) && luhn(match.replace(/\D/g, ""))),
    replace(MASKED, isMaskedNumber),
    replace(ACCOUNT_OR_ID, () => true),
    (text: string) =>
      text.replace(GROUPED, (run: string, offset: number) => (INTERNATIONAL_BEFORE.test(text.slice(Math.max(0, offset - 8), offset)) ? run : maskGrouped(run, () => removed++))),
  ];
  // Money in thousands and dates are set aside first, so no step reads into them.
  const kept: string[] = [];
  const aside = input.replace(GROUPED, (run) => (ONLY_MONEY_OR_DATES.test(run) ? String.fromCharCode(0xe000 + kept.push(run) - 1) : run));
  const masked = steps.reduce((value, step) => step(value), aside);
  const text = kept.length ? masked.replace(/[\ue000-\uf8ff]/g, (mark) => kept[mark.charCodeAt(0) - 0xe000] ?? mark) : masked;
  return { text, removed };
};

// A value read from a receipt, cleaned: a value that was only a removed
// number is dropped.
export const maskValue = (value: string | null): { value: string | null; removed: number } => {
  if (value === null) return { value, removed: 0 };
  const { text, removed } = maskSensitive(value);
  const left = text.replaceAll(REMOVED, "").replace(/[\s,.:;/-]+/g, "");
  return { value: left ? text.trim() : null, removed };
};
