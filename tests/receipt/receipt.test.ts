import { describe, expect, it } from "vitest";
import { Types } from "mongoose";
import { maskSensitive, maskValue } from "../../src/receipt/privacy";
import { isCalendarDate, parseSum, sumsInText } from "../../src/receipt/parse";
import { amountReason, confidenceOf, mentionsUnit, nameReason } from "../../src/receipt/match";
import { MatchReasonKind } from "../../src/receipt/interface";

// 11-receipt-design.md §5–§7: masking, parsing and matching, as code.

describe("masking (11 §6)", () => {
  it.each([
    ["Acct: 0123456789", "Acct: [number removed]"],
    ["BVN 22212345678", "BVN [number removed]"],
    ["NIN: 12345678901.", "NIN: [number removed]."],
    ["card 4111 1111 1111 1111 ok", "card [number removed] ok"],
    ["card 5555-5555-5555-4444", "card [number removed]"],
    ["acct 0123****89", "acct [number removed]"],
    ["acct ****** 4821", "acct [number removed]"],
    ["acct 0123xxxx89", "acct [number removed]"],
    ["phone 08012345678", "phone [number removed]"],
  ])("%s", (input, output) => {
    expect(maskSensitive(input)).toEqual({ text: output, removed: 1 });
  });

  it.each([
    "Session 000013251214101530000123456789",
    "Ref FT25348QWERT",
    "Amt: NGN250,000.00 on 14/12/2026 12:30",
    "Amount 1500000",
    "Ref QA2512021015ABC",
    // 16 digits that fail Luhn: not a card.
    "Ref 1234567812345678",
  ])("keeps %s", (input) => {
    expect(maskSensitive(input)).toEqual({ text: input, removed: 0 });
  });

  // Fault 1.6: an account, BVN or NIN written in groups is still removed.
  it.each([
    ["acct 0123 456 789", "acct [number removed]"],
    ["acct 0123-456-789", "acct [number removed]"],
    ["bvn 222 1234 5678", "bvn [number removed]"],
    ["BVN: 222-1234-5678.", "BVN: [number removed]."],
    ["NIN 123 4567 8901", "NIN [number removed]"],
    ["acct 012 345 6789 GTB", "acct [number removed] GTB"],
    ["acct 01 23 45 67 89", "acct [number removed]"],
    ["acct 0123 - 456 - 789", "acct [number removed]"],
  ])("grouped: %s", (input, output) => {
    expect(maskSensitive(input)).toEqual({ text: output, removed: 1 });
  });

  it.each([
    "Price 5 000 000 000 for the block",
    "₦15,000,000",
    "₦15 000 000",
    "1 500 000 2 000 000",
    "plots at 15 000 000 20 000 000 25 000 000",
    "from 2026-12-03 2026-12-10",
    "dates 03-12-2026 10-12-2026",
    "on 03 12 2026 10 12 2026",
    "call 0803 555 0100",
    "Plot 12 14 and 16",
  ])("grouped, keeps %s", (input) => {
    expect(maskSensitive(input)).toEqual({ text: input, removed: 0 });
  });

  it("a value that was only a removed number is dropped", () => {
    expect(maskValue("0123456789")).toEqual({ value: null, removed: 1 });
    expect(maskValue("ADA OBI 0123456789")).toEqual({ value: "ADA OBI [number removed]", removed: 1 });
    expect(maskValue(null)).toEqual({ value: null, removed: 0 });
  });
});

describe("amounts and dates (11 §5)", () => {
  it.each([
    ["₦250,000.00", "NGN", 25_000_000],
    ["NGN250,000", "NGN", 25_000_000],
    ["250.000", "NGN", 25_000_000],
    ["1,200,000.50", "NGN", 120_000_050],
    ["$1,500.00", "USD", 150_000],
    ["¥12,000", "JPY", 12_000],
    ["N 1,200,000.00", "NGN", 120_000_000],
  ])("%s in %s", (sum, currency, minor) => {
    expect(parseSum(sum, currency)).toBe(minor);
  });

  it.each([null, "", "about two hundred", "0.00", "99999999999999999"])("no amount from %s", (sum) => {
    expect(parseSum(sum, "NGN")).toBeNull();
  });

  it("every amount in a text", () => {
    expect([...sumsInText("Amt: NGN250,000.00 CR. Bal: NGN1,904,330.12", "NGN")]).toEqual(expect.arrayContaining([25_000_000, 190_433_012]));
  });

  it("real calendar dates only", () => {
    expect(isCalendarDate("2026-02-28")).toBe(true);
    expect(isCalendarDate("2026-02-30")).toBe(false);
    expect(isCalendarDate("2026-13-01")).toBe(false);
  });
});

describe("matching (11 §7)", () => {
  const row = (sequence: number, dueDate: string, amountDueMinor: number, paidMinor = 0) => ({ instalmentId: new Types.ObjectId(), sequence, dueDate, amountDueMinor, paidMinor });

  it("the amount: next instalment, then overdue ones, then the full balance", () => {
    const rows = [row(0, "2026-10-01", 1000, 1000), row(1, "2026-11-01", 500, 200), row(2, "2026-12-01", 500), row(3, "2027-01-01", 500)];
    expect(amountReason(300, rows, 1300, "2026-12-14")).toEqual({ kind: MatchReasonKind.NextInstalment, amountMinor: 300, dueDate: "2026-11-01" });
    expect(amountReason(800, rows, 1300, "2026-12-14")).toEqual({ kind: MatchReasonKind.OverdueInstalments, amountMinor: 800 });
    expect(amountReason(500, rows, 1300, "2026-12-14")).toEqual({ kind: MatchReasonKind.OverdueInstalments, amountMinor: 500 });
    expect(amountReason(1300, rows, 1300, "2026-12-14")).toEqual({ kind: MatchReasonKind.FullBalance, amountMinor: 1300 });
    expect(amountReason(999, rows, 1300, "2026-12-14")).toBeNull();
  });

  it("names: the same words in any order, close names, and nothing from one shared word alone", () => {
    expect(nameReason("OBI ADA", "Ada Obi")).toEqual({ kind: MatchReasonKind.SameName });
    expect(nameReason("Adá  Obi.", "Ada Obi")).toEqual({ kind: MatchReasonKind.SameName });
    expect(nameReason("ADA CHIOMA OBI", "Ada Obi")).toEqual({ kind: MatchReasonKind.CloseName });
    // An initial stands for a word only when it is written as an initial.
    expect(nameReason("A. OBI", "Ada Obi")).toEqual({ kind: MatchReasonKind.CloseName });
    expect(nameReason("OBI A", "Ada Obi")).toEqual({ kind: MatchReasonKind.CloseName });
    expect(nameReason("ABU OBI", "Ada Obi")).toBeNull();
    expect(nameReason("NOBODY QA-UNKNOWN", "QA Alert Nkem")).toBeNull();
    expect(nameReason("B. OBI", "Ada Obi")).toBeNull();
    expect(nameReason("TUNDE OBI", "Ada Obi")).toBeNull();
    expect(nameReason(null, "Ada Obi")).toBeNull();
  });

  it("a unit is mentioned as a word, never as part of another number", () => {
    expect(mentionsUnit("deposit plot 12", "12")).toBe(true);
    expect(mentionsUnit("payment for A12", "A12")).toBe(true);
    expect(mentionsUnit("ref 4512 paid", "12")).toBe(false);
    expect(mentionsUnit("plot 120", "12")).toBe(false);
    expect(mentionsUnit("QA-12 instalment", "QA-12")).toBe(true);
  });

  it("confidence from points", () => {
    expect([confidenceOf(110), confidenceOf(70), confidenceOf(69), confidenceOf(40), confidenceOf(20), confidenceOf(19)]).toEqual(["high", "high", "medium", "medium", "low", null]);
  });
});
