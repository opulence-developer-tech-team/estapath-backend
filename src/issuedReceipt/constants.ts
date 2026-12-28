import { NoReceipt } from "./enum";

export const ISSUED_RECEIPT = {
  // The layout new receipts are made with; every old one keeps its own.
  layout: 1,
  // Draws of a number, or tries when two people ask at once.
  attempts: 5,
  // Today speaks of a receipt no longer true for this long (17 §A2).
  tellDays: 60,
  name: 200,
  text: 300,
} as const;

// Eight random digits and a check digit, in threes: 482-930-716 (17 §A3).
export const RECEIPT_NUMBER = /^\d{3}-\d{3}-\d{3}$/;

export const NO_RECEIPT_WORDS: Record<NoReceipt, string> = {
  [NoReceipt.Pending]: "This payment is still being checked, so there is no receipt yet.",
  [NoReceipt.Rejected]: "This payment was rejected, so it has no receipt.",
  [NoReceipt.NoBuyer]: "This payment isn't matched to a buyer yet, so it has no receipt.",
  [NoReceipt.NothingLeft]: "This payment was fully reversed, so it has no receipt.",
};
