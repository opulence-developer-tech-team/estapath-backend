// The hand-calculated answers of docs/architecture/17 §C4.3 and §C4.4, copied
// as they stand there and committed before any Phase 7b code. If the code
// disagrees, the code is wrong until shown otherwise by hand. Naira.

export const NOW = "2026-08-20 12:00"; // Thursday, in Lagos

export enum ReceiptKey {
  R1 = "R1", R2 = "R2", R2b = "R2b", R4 = "R4", R4b = "R4b", R7 = "R7", R7b = "R7b", R7c = "R7c", R8 = "R8",
  R9 = "R9", R10 = "R10", R10b = "R10b", R11 = "R11", R12 = "R12", R13 = "R13", R14 = "R14",
}

// What is asked of a receipt on 20 August.
export enum Standing {
  True = "true",
  // Wrong now, and a newer one is in its place.
  WrongReplaced = "wrong_replaced",
  // Was true to the end, and a newer one is in its place (R7b).
  Replaced = "replaced",
  // Wrong now, and nothing can take its place for this buyer.
  Wrong = "wrong",
}

export interface IExpectedReceipt {
  payment: string;
  buyer: string;
  // When it was made, Lagos.
  made: string;
  amount: number;
  paidOn: string;
  // The plot, or null: held, no plot.
  plot: string | null;
  // What was left to pay, or null: no such line.
  left: number | null;
  paidAhead?: number;
  held?: number;
  paidBack?: { amount: number; on: string };
  cancelledOn?: string;
  replaces?: ReceiptKey;
  today: Standing;
}

export const RECEIPTS: Record<ReceiptKey, IExpectedReceipt> = {
  R1: { payment: "P1", buyer: "amaka", made: "2026-06-16 09:00", amount: 1_500_000, paidOn: "2026-06-15", plot: "Plot 4", left: 8_500_000 /* 10 − 1.5 */, today: Standing.True },
  R2: { payment: "P2", buyer: "amaka", made: "2026-07-11 09:00", amount: 5_500_000, paidOn: "2026-07-10", plot: "Plot 4", left: 3_000_000 /* 10 − 7 */, today: Standing.WrongReplaced },
  // 5,500,000 less the 1,000,000 reversed on 5 August.
  R2b: { payment: "P2", buyer: "amaka", made: "2026-08-06 09:00", amount: 4_500_000, paidOn: "2026-07-10", plot: "Plot 4", left: 4_000_000 /* 10 − 6 */, replaces: ReceiptKey.R2, today: Standing.True },
  R4: { payment: "P4", buyer: "amaka", made: "2026-07-21 09:00", amount: 1_000_000, paidOn: "2026-07-20", plot: "Plot 9", left: 2_000_000 /* 3 − 1 */, today: Standing.WrongReplaced },
  R4b: { payment: "P4", buyer: "amaka", made: "2026-08-13 09:00", amount: 1_000_000, paidOn: "2026-07-20", plot: "Plot 9", left: null, paidBack: { amount: 600_000, on: "2026-08-12" }, cancelledOn: "2026-08-10", replaces: ReceiptKey.R4, today: Standing.True },
  R7: { payment: "P7", buyer: "sade", made: "2026-06-02 15:00", amount: 500_000, paidOn: "2026-06-01", plot: null, left: null, held: 500_000, today: Standing.WrongReplaced },
  R7b: { payment: "P7", buyer: "sade", made: "2026-06-06 09:00", amount: 500_000, paidOn: "2026-06-01", plot: null, left: null, held: 400_000, paidBack: { amount: 100_000, on: "2026-06-05" }, replaces: ReceiptKey.R7, today: Standing.Replaced },
  R7c: { payment: "P7", buyer: "sade", made: "2026-06-11 09:00", amount: 500_000, paidOn: "2026-06-01", plot: "Plot 2", left: 2_600_000 /* 3 − 0.4 */, paidBack: { amount: 100_000, on: "2026-06-05" }, replaces: ReceiptKey.R7b, today: Standing.True },
  // 200,000 of the deposit was left, then 2,400,000; 400,000 too much.
  R8: { payment: "P8", buyer: "sade", made: "2026-07-16 09:00", amount: 3_000_000, paidOn: "2026-07-15", plot: "Plot 2", left: 0, paidAhead: 400_000, today: Standing.True },
  R9: { payment: "P9", buyer: "chike", made: "2026-08-01 09:00", amount: 2_000_000, paidOn: "2026-05-10", plot: "Plot 7", left: 1_500_000 /* 6 − 4.5 */, today: Standing.True },
  R10: { payment: "P10", buyer: "dami", made: "2026-07-01 15:00", amount: 2_000_000, paidOn: "2026-06-30", plot: null, left: null, held: 2_000_000, today: Standing.Wrong },
  R10b: { payment: "P10", buyer: "chike", made: "2026-07-04 09:00", amount: 2_000_000, paidOn: "2026-06-30", plot: "Plot 7", left: 1_500_000 /* 6 − 4.5 */, today: Standing.True },
  R11: { payment: "P11", buyer: "chike", made: "2026-07-04 10:00", amount: 500_000, paidOn: "2026-07-01", plot: "Plot 7", left: 1_500_000, today: Standing.True },
  R12: { payment: "P12", buyer: "dami", made: "2026-08-06 10:00", amount: 300_000, paidOn: "2026-08-05", plot: null, left: null, held: 300_000, today: Standing.True },
  R13: { payment: "P13", buyer: "dami", made: "2026-08-09 15:00", amount: 200_000, paidOn: "2026-08-08", plot: null, left: null, held: 200_000, today: Standing.Wrong },
  R14: { payment: "P14", buyer: "dami", made: "2026-08-11 15:00", amount: 100_000, paidOn: "2026-08-10", plot: null, left: null, held: 100_000, today: Standing.Wrong },
};

// No receipt can be made for these on 20 August.
export const REFUSED = ["P5", "P6", "P13", "P14"];

export const WORDS: [number, string][] = [
  [1_500_000, "One million, five hundred thousand naira"],
  [4_500_000, "Four million, five hundred thousand naira"],
  [12_345_678_900, "Twelve billion, three hundred and forty-five million, six hundred and seventy-eight thousand, nine hundred naira"],
  [500_000.5, "Five hundred thousand naira, fifty kobo"],
];

interface IExpectedSale {
  plot: string;
  paid: number;
  // null: cancelled, so nothing is left to pay.
  left: number | null;
  overdue?: { amount: number; since: string };
  next?: { amount: number; on: string };
  // A cancelled sale: its own money paid back, and still held.
  paidBack?: number;
  held?: number;
}

export interface IExpectedStatement {
  buyer: string;
  asOf: string;
  paid: number;
  paidBack: number;
  left: number;
  // Money beyond what is owed, or not yet put towards a plot.
  held: number;
  sales: IExpectedSale[];
  corrections: string[];
  checking: { amount: number; on: string }[];
}

const ASK = "Please ask us if you have a question.";
const AMAKA_10_JULY = `Payment of ₦5,500,000 on 10 July was corrected to ₦4,500,000 on 5 August. ${ASK}`;

export const STATEMENTS: IExpectedStatement[] = [
  {
    buyer: "amaka", asOf: "2026-06-30", paid: 1_500_000, paidBack: 0, left: 8_500_000, held: 0,
    // Deposit 4,000,000 of 15 June, 1,500,000 paid.
    sales: [{ plot: "Plot 4", paid: 1_500_000, left: 8_500_000, overdue: { amount: 2_500_000, since: "2026-06-15" }, next: { amount: 2_000_000, on: "2026-07-15" } }],
    corrections: [], checking: [],
  },
  {
    // 1.5 + 4.5 + 1 = 7. P2 already reads 4,500,000: a correction counts from
    // the day of the payment.
    buyer: "amaka", asOf: "2026-07-31", paid: 7_000_000, paidBack: 0, left: 6_000_000, held: 0,
    sales: [
      { plot: "Plot 4", paid: 6_000_000, left: 4_000_000, next: { amount: 2_000_000, on: "2026-08-15" } },
      { plot: "Plot 9", paid: 1_000_000, left: 2_000_000, next: { amount: 2_000_000, on: "2026-08-20" } },
    ],
    corrections: [AMAKA_10_JULY], checking: [],
  },
  {
    buyer: "amaka", asOf: "2026-08-20", paid: 7_000_000, paidBack: 600_000, left: 4_000_000, held: 400_000,
    sales: [
      { plot: "Plot 4", paid: 6_000_000, left: 4_000_000, overdue: { amount: 2_000_000, since: "2026-08-15" }, next: { amount: 2_000_000, on: "2026-09-15" } },
      { plot: "Plot 9", paid: 1_000_000, left: null, paidBack: 600_000, held: 400_000 },
    ],
    corrections: [AMAKA_10_JULY, "We paid back ₦600,000 on 12 August."],
    checking: [{ amount: 750_000, on: "2026-08-19" }],
  },
  {
    buyer: "sade", asOf: "2026-06-30", paid: 500_000, paidBack: 100_000, left: 2_600_000, held: 0,
    sales: [{ plot: "Plot 2", paid: 400_000, left: 2_600_000, overdue: { amount: 200_000, since: "2026-06-10" }, next: { amount: 2_400_000, on: "2026-12-10" } }],
    corrections: ["We paid back ₦100,000 on 5 June."], checking: [],
  },
  ...["2026-07-31", "2026-08-20"].map((asOf) => ({
    buyer: "sade", asOf, paid: 3_500_000, paidBack: 100_000, left: 0,
    held: 400_000, // 3,500,000 − 100,000 − 3,000,000
    sales: [{ plot: "Plot 2", paid: 3_000_000, left: 0 }],
    corrections: ["We paid back ₦100,000 on 5 June."], checking: [],
  })),
  {
    // 2 + 2: P10 (30 June 23:50) is in, P11 (1 July 00:10) is out. P11 was
    // confirmed first and lies on 10 August with 1,500,000 of P10; without it
    // that instalment is 500,000 short (worked step by step in §C4.4).
    buyer: "chike", asOf: "2026-06-30", paid: 4_000_000, paidBack: 0, left: 2_000_000, held: 0,
    sales: [{ plot: "Plot 7", paid: 4_000_000, left: 2_000_000, next: { amount: 500_000, on: "2026-08-10" } }],
    corrections: [], checking: [],
  },
  ...["2026-07-31", "2026-08-20"].map((asOf) => ({
    buyer: "chike", asOf, paid: 4_500_000, paidBack: 0, left: 1_500_000, held: 0,
    sales: [{ plot: "Plot 7", paid: 4_500_000, left: 1_500_000, next: { amount: 1_500_000, on: "2026-09-10" } }],
    corrections: [], checking: [],
  })),
  {
    // Neither R10 nor R14 was shared.
    buyer: "dami", asOf: "2026-08-20", paid: 300_000, paidBack: 0, left: 0, held: 300_000, sales: [],
    corrections: [`Payment of ₦200,000 on 8 August was taken off your account on 14 August. ${ASK}`], checking: [],
  },
];

// Nothing at all: no statement is offered.
export const NO_STATEMENT = [
  { buyer: "dami", asOf: "2026-06-30" },
  { buyer: "dami", asOf: "2026-07-31" },
];

// Dami on 20 August when R10 and R14 were shared: the figures are the same,
// and each paper Dami holds is named, in the order of the payments' dates.
export const damiWithShared = (r10: string, r14: string) => [
  `Payment receipt ${r10} is no longer valid.`,
  `Payment of ₦200,000 on 8 August was taken off your account on 14 August. ${ASK}`,
  `Payment receipt ${r14} is no longer valid.`,
];

// The receipts in force, less money paid back, equal what the sale says.
export const CROSS_CHECK = [
  { plot: "Plot 4", receipts: [ReceiptKey.R1, ReceiptKey.R2b], paidBack: 0, saleSays: 6_000_000 },
  { plot: "Plot 9", receipts: [ReceiptKey.R4b], paidBack: 600_000, saleSays: 400_000 },
  { plot: "Plot 2", receipts: [ReceiptKey.R7c, ReceiptKey.R8], paidBack: 100_000, saleSays: 3_400_000 },
  { plot: "Plot 7", receipts: [ReceiptKey.R9, ReceiptKey.R10b, ReceiptKey.R11], paidBack: 0, saleSays: 4_500_000 },
];
