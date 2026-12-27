import { VerificationStatus } from "../paymentState/enum";

// Money collected: confirmed payments, by the day the buyer paid, less
// anything reversed. One rule for Collections, the dashboard and Performance
// (16 §6.1), so one figure can't have two answers.
export const paidIn = (periods: { start: Date; end?: Date }[]) => {
  const days = periods.map(({ start, end }) => ({ paidAt: { $gte: start, ...(end && { $lt: end }) } }));
  return days.length === 1 ? days[0] : { $or: days };
};
export const CONFIRMED = { verificationStatus: VerificationStatus.Confirmed };
export const NET_EXPRESSION = { $subtract: ["$amountMinor", "$reversedMinor"] };
export const netOf = (state: { amountMinor: number; reversedMinor: number }) => state.amountMinor - state.reversedMinor;
