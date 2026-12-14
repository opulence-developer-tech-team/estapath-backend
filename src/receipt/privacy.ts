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
    replace(CARD, (match) => luhn(match.replace(/\D/g, ""))),
    replace(MASKED, isMaskedNumber),
    replace(ACCOUNT_OR_ID, () => true),
  ];
  const text = steps.reduce((value, step) => step(value), input);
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
