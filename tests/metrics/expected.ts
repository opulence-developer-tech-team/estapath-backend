// The hand-calculated answers of docs/architecture/16-metrics-design.md §13,
// copied as they stand there and committed before any metrics code. If the
// code disagrees, the code is wrong until shown otherwise by hand.
// Money in naira; time to first contact in minutes; null: nothing to time.

export enum Who {
  Company = "company",
  Ada = "ada",
  Bayo = "bayo",
  Chidi = "chidi",
  NoRep = "no_rep",
}

export interface IExpected {
  enquiries: number;
  qualified: number;
  booked: number;
  completed: number;
  noShows: number;
  purchases: number;
  value: number;
  cancelled: number;
  cancelledValue: number;
  average: number | null;
  median: number | null;
  notYetContacted: number;
  notTimed: number;
  collected: number;
  refunded: number;
  reminded: number;
  paidAfter: number;
  outstanding: number;
  overdue: number;
  overdueBuyers: number;
}

const nothing: IExpected = {
  enquiries: 0, qualified: 0, booked: 0, completed: 0, noShows: 0, purchases: 0, value: 0, cancelled: 0, cancelledValue: 0, average: null, median: null,
  notYetContacted: 0, notTimed: 0, collected: 0, refunded: 0, reminded: 0, paidAfter: 0, outstanding: 0, overdue: 0, overdueBuyers: 0,
};
const M = 1_000_000;

export interface IRange {
  from: string;
  to: string;
  // §13.4 for the company, §13.5 for each rep.
  expected: Record<Who, IExpected>;
}

export const NOW = "2026-08-20T11:00:00.000Z"; // Thursday, 12:00 in Lagos

export const JUNE: IRange = {
  from: "2026-06-01",
  to: "2026-06-30",
  expected: {
    [Who.Company]: {
      ...nothing,
      enquiries: 3, // Amaka, Bola, Chike (23:50 on the 30th). Gbenga is imported.
      qualified: 2, // Amaka 3 Jun, Bola 12 Jun
      booked: 1, // I1
      completed: 1, // I1
      purchases: 2, // S1, and S4 (imported, dated 10 Jun)
      value: 18 * M, // 10 + 8
      average: 320, // (120 + 240 + 600) / 3
      median: 240,
      collected: 5 * M, // P1 4 less 1 reversed on 10 Jul, and P7 2
      outstanding: 13 * M, // S1 10 - 3 = 7; S4 8 - 2 = 6. S2 and S3 aren't made yet
      overdue: 1 * M, // S1: 4 due on 15 Jun, 3 paid
      overdueBuyers: 1, // Amaka
    },
    [Who.Ada]: { ...nothing, enquiries: 1, qualified: 1, booked: 1, completed: 1, purchases: 1, value: 10 * M, average: 120, median: 120, collected: 3 * M, outstanding: 7 * M, overdue: 1 * M, overdueBuyers: 1 },
    // Bola is Ada's now; the enquiry, the qualification and the reply stay Bayo's.
    [Who.Bayo]: { ...nothing, enquiries: 1, qualified: 1, purchases: 1, value: 8 * M, average: 240, median: 240, collected: 2 * M, outstanding: 6 * M },
    [Who.Chidi]: { ...nothing, enquiries: 1, average: 600, median: 600 },
    [Who.NoRep]: nothing,
  },
};

export const JULY: IRange = {
  from: "2026-07-01",
  to: "2026-07-31",
  expected: {
    [Who.Company]: {
      ...nothing,
      enquiries: 4, // Dami (00:10 on the 1st), Efe, Funmi, Lola
      qualified: 3, // Efe 7 Jul (booking), Funmi 13 Jul (booking), Lola 28 Jul. Bola's second time doesn't count
      booked: 4, // I2, I3, I4, I7
      completed: 2, // I2, I3
      noShows: 1, // I4
      purchases: 1, // S3, cancelled later
      value: 7 * M,
      average: 1440, // Efe: 24 h. The message marked not sent stops nothing
      median: 1440,
      notYetContacted: 1, // Dami
      notTimed: 2, // Funmi walked in, Lola phoned
      collected: 6 * M, // P2 2, P3 1, P5 3
      reminded: 1,
      paidAfter: 1, // Amaka: reminded 17 Jul, paid 25 Jul
      outstanding: 14 * M, // S1 4, S3 4, S4 6
      overdue: 2 * M, // S4: 4 due, 2 paid
      overdueBuyers: 1, // Gbenga
    },
    [Who.Ada]: { ...nothing, enquiries: 2, qualified: 2, booked: 3, completed: 2, purchases: 1, value: 7 * M, average: 720, median: 720, notTimed: 1, collected: 6 * M, reminded: 1, paidAfter: 1, outstanding: 8 * M },
    [Who.Bayo]: { ...nothing, enquiries: 1, qualified: 1, booked: 1, noShows: 1, notTimed: 1, outstanding: 6 * M, overdue: 2 * M, overdueBuyers: 1 },
    [Who.Chidi]: nothing,
    [Who.NoRep]: { ...nothing, enquiries: 1, notYetContacted: 1 },
  },
};

export const AUGUST: IRange = {
  from: "2026-08-01",
  to: "2026-08-20",
  expected: {
    [Who.Company]: {
      ...nothing,
      enquiries: 5, // Halima, Musa, Jide, Ify, Nkem. Kemi was removed
      qualified: 2, // Halima 14 Aug, Musa 16 Aug (booking). Jide was moved back within minutes
      booked: 2, // I5, and I6 (cancelled)
      completed: 2, // I5, I7
      purchases: 1, // S2
      value: 4 * M,
      cancelled: 1, // S3
      cancelledValue: 7 * M,
      average: 260, // (240 + 480 + 60) / 3
      median: 240,
      notYetContacted: 2, // Ify, Nkem
      collected: 4 * M, // P6. P4 is pending
      refunded: 2.5 * M,
      reminded: 2, // Gbenga 5 Aug, Amaka 18 Aug. Gbenga's of 19 Aug wasn't sent
      paidAfter: 0,
      outstanding: 10 * M, // S1 4, S2 0, S4 6
      overdue: 6 * M, // S1: 8 due, 6 paid. S4: 6 due, 2 paid
      overdueBuyers: 2, // Amaka, Gbenga
    },
    [Who.Ada]: { ...nothing, enquiries: 2, completed: 1, purchases: 1, value: 4 * M, cancelled: 1, cancelledValue: 7 * M, average: 60, median: 60, notYetContacted: 1, collected: 4 * M, refunded: 2.5 * M, reminded: 1, outstanding: 4 * M, overdue: 2 * M, overdueBuyers: 1 },
    [Who.Bayo]: { ...nothing, enquiries: 2, qualified: 2, booked: 2, completed: 1, average: 480, median: 480, notYetContacted: 1, reminded: 1, outstanding: 6 * M, overdue: 4 * M, overdueBuyers: 1 },
    [Who.Chidi]: { ...nothing, enquiries: 1, average: 240, median: 240 },
    [Who.NoRep]: nothing,
  },
};

// The company on 1-20 July, which 1-20 August is compared with.
export const EARLY_JULY = {
  from: "2026-07-01",
  to: "2026-07-20",
  company: {
    ...nothing,
    enquiries: 3, // Dami, Efe, Funmi
    qualified: 2, // Efe, Funmi
    booked: 3, // I2, I3, I4
    completed: 2,
    noShows: 1,
    purchases: 1,
    value: 7 * M,
    average: 1440,
    median: 1440,
    notYetContacted: 1,
    notTimed: 1,
    collected: 5 * M, // P2 2, P5 3
    reminded: 1,
    paidAfter: 1,
    outstanding: 15 * M, // S1 5, S3 4, S4 6
    overdue: 3 * M, // S1 1, S4 2
    overdueBuyers: 2,
  } as IExpected,
};

// 21-31 July: with 1-20 July it makes July.
export const LATE_JULY = { from: "2026-07-21", to: "2026-07-31", company: { enquiries: 1, qualified: 1, booked: 1, completed: 0, noShows: 0, purchases: 0, value: 0, cancelled: 0, cancelledValue: 0, collected: 1 * M, refunded: 0 } };

// Now, whatever the period: Ify's was due yesterday; Halima's is due today; Funmi is lost.
export const FOLLOW_UPS_NOW: Record<Who, number> = { [Who.Company]: 1, [Who.Ada]: 0, [Who.Bayo]: 1, [Who.Chidi]: 0, [Who.NoRep]: 0 };
export const WAITING_NOW = 500_000; // P4

// §13.7: what each source brought.
export const ENQUIRIES_BY_SOURCE: [IRange, Record<string, number>][] = [
  [JUNE, { facebook: 1, instagram: 1, whatsapp: 1 }],
  [JULY, { referral: 1, facebook: 1, walk_in: 1, phone_call: 1 }],
  [AUGUST, { facebook: 2, tiktok: 1, x: 1, other: 1 }],
];
export const VALUE_BY_SOURCE: [IRange, Record<string, number>][] = [
  [JUNE, { facebook: 10 * M, import: 8 * M }],
  [JULY, { instagram: 7 * M }],
  [AUGUST, { facebook: 4 * M }],
];
export const CAMPAIGNS = {
  // 300,000 / 4 = 75,000; / 3 (I1, I3, I5) = 100,000; / 2 (S1, S2) = 150,000
  "Lekki Launch": { spent: 300_000, enquiries: 4, completed: 3, sales: 2, perEnquiry: 75_000, perInspection: 100_000, perSale: 150_000 },
  "Abuja Reels": { spent: 200_000, enquiries: 0, completed: 0, sales: 0, perEnquiry: null, perInspection: null, perSale: null },
};

// Typed for May 2026; June against it.
export const MAY_BASELINE = { enquiries: 5, qualified: 2, avgFirstContactMinutes: 600, collectionsMinor: 4 * M * 100 };
export const JUNE_AGAINST_MAY = { enquiries: -2, qualified: 0, firstContact: -280, collected: 1 * M };
// 1-20 August against 1-20 July.
export const AUGUST_AGAINST_JULY = { enquiries: 2, qualified: 0, booked: -1, completed: 0, purchases: 0, collected: -1 * M, firstContact: -1180, outstanding: -5 * M, overdue: 3 * M };

// AI, 1-20 August: used, changed, turned down, not answered, waiting.
export const AI_AUGUST = {
  receipt_match: { used: 2, changed: 1, turnedDown: 0, notAnswered: 0, waiting: 0 },
  draft_message: { used: 1, changed: 1, turnedDown: 1, notAnswered: 1, waiting: 1 },
};

// §13.6, a company of its own: Tunde moves from Emeka to Zainab on 5 July.
interface IMoved {
  enquiries: number;
  purchases: number;
  value: number;
  collected: number;
  outstanding: number;
}
const none: IMoved = { enquiries: 0, purchases: 0, value: 0, collected: 0, outstanding: 0 };
const made = { enquiries: 1, purchases: 1, value: 6 * M };
export const MOVED = {
  before: {
    now: "2026-07-04T11:00:00.000Z",
    june: { company: { ...made, collected: 2 * M, outstanding: 4 * M }, emeka: { ...made, collected: 2 * M, outstanding: 4 * M }, zainab: none },
    july: { company: { ...none, outstanding: 4 * M }, emeka: { ...none, outstanding: 4 * M }, zainab: none },
  },
  after: {
    now: "2026-07-31T11:00:00.000Z",
    // The enquiry and the sale stay Emeka's; all the money is Zainab's.
    june: { company: { ...made, collected: 2 * M, outstanding: 4 * M }, emeka: { ...made, collected: 0, outstanding: 0 }, zainab: { ...none, collected: 2 * M, outstanding: 4 * M } },
    july: { company: { ...none, collected: 2 * M, outstanding: 2 * M }, emeka: none, zainab: { ...none, collected: 2 * M, outstanding: 2 * M } },
  },
};
