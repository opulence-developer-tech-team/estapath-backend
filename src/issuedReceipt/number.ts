import crypto from "crypto";

// A receipt's number (17 §A3): eight random digits and a Luhn check digit,
// so one misheard digit is caught when it is typed. No sequence: it says
// nothing about how many sales the company has made.
const checkDigit = (digits: string) => {
  const sum = [...digits].reverse().reduce((total, digit, index) => {
    const value = Number(digit) * (index % 2 === 0 ? 2 : 1);
    return total + (value > 9 ? value - 9 : value);
  }, 0);
  return String((10 - (sum % 10)) % 10);
};

const inThrees = (digits: string) => `${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6)}`;

export const receiptNumber = {
  // The first digit is never 0, so a number typed into a sheet keeps nine.
  draw() {
    const digits = String(crypto.randomInt(10_000_000, 100_000_000));
    return inThrees(digits + checkDigit(digits));
  },
  // As typed, with or without the dashes; null when it can't be one.
  parse(typed: string) {
    const digits = typed.replace(/[\s-]/g, "");
    if (!/^\d{9}$/.test(digits) || checkDigit(digits.slice(0, 8)) !== digits[8]) return null;
    return inThrees(digits);
  },
};
