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
//
// Final fix 1.1: the runs are read with a plain loop, in one pass, and
// "only money or dates" is decided group by group (below). A pattern with
// a repeat inside a repeat tried every way of splitting "100 100 … 1", so
// 40 groups took seconds and held the API's only thread.
//
// A run: 2 or more groups of 1 to 5 digits; between two groups one space,
// or a dash with any spaces around it; not after a letter, digit, ",", "."
// or "+" (after "+", an international number: kept, as before); not ending
// before a letter or digit, nor before "," or "." and a digit (then the
// last group is left out of it).
interface IRun {
  start: number;
  end: number;
  groups: string[];
  // seps[k] is between groups[k] and groups[k + 1].
  seps: string[];
  starts: number[];
}

const isDigit = (char: string | undefined) => char !== undefined && char >= "0" && char <= "9";
const isSpace = (char: string | undefined) => char === " " || char === "\u00A0";
const isWordChar = (char: string | undefined) => char !== undefined && (isDigit(char) || (char >= "A" && char <= "Z") || (char >= "a" && char <= "z"));
const NOT_AFTER = new Set([",", ".", "+"]);
const MAX_GROUP = 5;

// The end of a separator starting at `at` and followed by a digit, or -1.
const separatorEnd = (text: string, at: number) => {
  let i = at;
  while (isSpace(text[i])) i++;
  if (text[i] === "-") {
    i++;
    while (isSpace(text[i])) i++;
    if (isDigit(text[i])) return i;
  }
  return isSpace(text[at]) && isDigit(text[at + 1]) ? at + 1 : -1;
};

const runsIn = (text: string): IRun[] => {
  const runs: IRun[] = [];
  let i = 0;
  while (i < text.length) {
    if (!isDigit(text[i]) || (i > 0 && (isWordChar(text[i - 1]) || NOT_AFTER.has(text[i - 1])))) {
      i++;
      continue;
    }
    const groups: string[] = [];
    const seps: string[] = [];
    const starts: number[] = [];
    let at = i;
    let end = i;
    for (;;) {
      let stop = at;
      while (isDigit(text[stop])) stop++;
      if (stop - at > MAX_GROUP) {
        seps.length = groups.length - 1 < 0 ? 0 : groups.length - 1;
        break;
      }
      groups.push(text.slice(at, stop));
      starts.push(at);
      end = stop;
      const next = separatorEnd(text, stop);
      if (next < 0) break;
      seps.push(text.slice(stop, next));
      at = next;
    }
    seps.length = Math.max(0, groups.length - 1);
    const after = text[end];
    if (groups.length && (isWordChar(after) || ((after === "," || after === ".") && isDigit(text[end + 1])))) {
      groups.pop();
      starts.pop();
      seps.length = Math.max(0, groups.length - 1);
      end = groups.length ? starts[groups.length - 1] + groups[groups.length - 1].length : end;
    }
    if (groups.length >= 2) {
      runs.push({ start: starts[0], end, groups, seps, starts });
      i = end;
    } else i++;
  }
  return runs;
};

// Groups split by separators, for a string that is only that (a card
// number's match); null otherwise.
const groupsOf = (text: string): { groups: string[]; seps: string[] } | null => {
  const groups: string[] = [];
  const seps: string[] = [];
  let i = 0;
  while (i < text.length) {
    const start = i;
    while (isDigit(text[i])) i++;
    if (i === start) return null;
    groups.push(text.slice(start, i));
    if (i === text.length) break;
    const next = separatorEnd(text, i);
    if (next < 0) return null;
    seps.push(text.slice(i, next));
    i = next;
  }
  return groups.length ? { groups, seps } : null;
};

const isYear = (group: string) => group.length === 4 && (group.startsWith("19") || group.startsWith("20"));
const isDayOrMonth = (group: string) => group.length === 1 || group.length === 2;
// A date starting at group i, as whole groups: 2026-12-03, 03 12 2026, or
// 03-12-26 (dashes only).
const dateAt = (groups: string[], seps: string[], i: number) => {
  if (i + 2 >= groups.length) return false;
  const [a, b, c] = [groups[i], groups[i + 1], groups[i + 2]];
  if (isYear(a) && isDayOrMonth(b) && isDayOrMonth(c)) return true;
  if (!isDayOrMonth(a) || !isDayOrMonth(b)) return false;
  return isYear(c) || (c.length === 2 && seps[i] === "-" && seps[i + 1] === "-");
};

// Only sums in thousands ("1 500 000": a lead of 1 to 3 digits not starting
// with 0, then groups of 3 after one space) and dates, back to back. Decided
// from the last group back: fits[i] says groups i… can be read that way, and
// a sum starting at i may end at any group its chain of threes reaches, so
// a count of the fitting places answers each step at once.
const onlyMoneyOrDates = (groups: string[], seps: string[]) => {
  const n = groups.length;
  const fits = new Array<boolean>(n + 1).fill(false);
  // fitsFrom[k]: how many of fits[k…n] are true.
  const fitsFrom = new Array<number>(n + 2).fill(0);
  // reach[k]: the last group of the chain of threes that goes on from k
  // (groups k… each 3 digits after one space), or k - 1 if group k isn't one.
  const reach = new Array<number>(n + 1).fill(0);
  fits[n] = true;
  fitsFrom[n] = 1;
  reach[n] = n - 1;
  for (let k = n - 1; k >= 1; k--) {
    const three = groups[k].length === 3 && seps[k - 1].length === 1 && isSpace(seps[k - 1]);
    reach[k] = three ? Math.max(k, reach[k + 1]) : k - 1;
  }
  for (let i = n - 1; i >= 0; i--) {
    let fit = dateAt(groups, seps, i) && fits[i + 3];
    const lead = groups[i];
    if (!fit && lead.length <= 3 && lead[0] !== "0" && i + 1 < n) {
      const last = reach[i + 1];
      // A sum i…j, for j from i + 1 to last, with fits[j + 1].
      if (last >= i + 1) fit = fitsFrom[i + 2] - fitsFrom[last + 2] > 0;
    }
    fits[i] = fit;
    fitsFrom[i] = fitsFrom[i + 1] + (fit ? 1 : 0);
  }
  return fits[0];
};

const MOBILE = /^0[789][01]\d{8}$/;
// The rest of "+234 803 555 0101" after its country code.
const INTERNATIONAL_BEFORE = /\+\d{1,4}[ \u00A0-]*$/;

// A phone number among the numbers a step found (keepPhones, decision 2.1):
// a Nigerian mobile typed without spaces, alone or first in a match that
// ran on into the next number; 234 and a mobile; or, after "+", up to the
// 15 digits a phone number can have.
const STARTS_WITH_MOBILE = /^(?:0|234)[789][01]\d{8}(?!\d)/;
const MAX_PHONE_DIGITS = 15;
const isPhone = (match: string, before: string) =>
  STARTS_WITH_MOBILE.test(match) || ((before.endsWith("+") || INTERNATIONAL_BEFORE.test(before)) && match.replace(/\D/g, "").length <= MAX_PHONE_DIGITS);

const maskGrouped = (run: IRun, text: string, count: () => void) => {
  const { groups, seps, starts } = run;
  if (onlyMoneyOrDates(groups, seps)) return text.slice(run.start, run.end);
  const cuts: { start: number; end: number }[] = [];
  for (let i = 0; i < groups.length; ) {
    if (dateAt(groups, seps, i)) {
      i += 3;
      continue;
    }
    let digits = "";
    let found = -1;
    for (let j = i; j < groups.length && digits.length < 11; j++) {
      digits += groups[j];
      if (digits.length === 10 || digits.length === 11) found = j;
    }
    if (found < 0) {
      i++;
      continue;
    }
    const all = groups.slice(i, found + 1).join("");
    if (!(all.length === 11 && MOBILE.test(all))) cuts.push({ start: starts[i], end: starts[found] + groups[found].length });
    i = found + 1;
  }
  const parts: string[] = [];
  let at = run.start;
  for (const cut of cuts) {
    count();
    parts.push(text.slice(at, cut.start), REMOVED);
    at = cut.end;
  }
  parts.push(text.slice(at, run.end));
  return parts.join("");
};

// Each run in the text through `change`, the rest as it is.
const eachRun = (text: string, change: (run: IRun) => string) => {
  const parts: string[] = [];
  let at = 0;
  for (const run of runsIn(text)) {
    parts.push(text.slice(at, run.start), change(run));
    at = run.end;
  }
  parts.push(text.slice(at));
  return parts.join("");
};

const isOnlyMoneyOrDates = (match: string) => {
  const read = groupsOf(match);
  return read !== null && onlyMoneyOrDates(read.groups, read.seps);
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

// keepPhones: for words a person keeps (an inspection's outcome), where a
// phone number stays however it is typed. An 11-digit number starting like
// a Nigerian mobile is then read as one, never as a NIN. Without it (chats,
// receipts, prompts) an unspaced mobile is removed.
export const maskSensitive = (input: string, { keepPhones = false }: { keepPhones?: boolean } = {}): IMasked => {
  let removed = 0;
  const replace = (pattern: RegExp, test: (match: string) => boolean) => (text: string) =>
    text.replace(pattern, (match, offset: number) => {
      if (!test(match) || (keepPhones && isPhone(match, text.slice(Math.max(0, offset - 8), offset)))) return match;
      removed++;
      return REMOVED;
    });
  const steps = [
    // A card number, but never money in thousands or dates (fault 1.6).
    replace(CARD, (match) => !isOnlyMoneyOrDates(match) && luhn(match.replace(/\D/g, ""))),
    replace(MASKED, isMaskedNumber),
    replace(ACCOUNT_OR_ID, () => true),
    (text: string) =>
      eachRun(text, (run) => (INTERNATIONAL_BEFORE.test(text.slice(Math.max(0, run.start - 8), run.start)) ? text.slice(run.start, run.end) : maskGrouped(run, text, () => removed++))),
  ];
  // Money in thousands and dates are set aside first, so no step reads into
  // them: each becomes one mark, a private-use character the text doesn't
  // hold, and they are put back in order (no step adds, drops or moves one).
  let mark = 0xe000;
  while (mark <= 0xf8ff && input.includes(String.fromCharCode(mark))) mark++;
  const sign = String.fromCharCode(mark);
  const kept: string[] = [];
  const aside = mark > 0xf8ff ? input : eachRun(input, (run) => {
    const whole = input.slice(run.start, run.end);
    if (!onlyMoneyOrDates(run.groups, run.seps)) return whole;
    kept.push(whole);
    return sign;
  });
  const masked = steps.reduce((value, step) => step(value), aside);
  let next = 0;
  const text = kept.length ? masked.replaceAll(sign, () => kept[next++]) : masked;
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
