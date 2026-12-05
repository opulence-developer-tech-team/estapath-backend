import { describe, expect, it } from "vitest";
import { scheduleGenerator } from "../../src/ledger/schedule";
import { DepositType, InstalmentAmountRule, PlanFrequency } from "../../src/paymentPlan/enum";
import { ITermsInput } from "../../src/ledger/interface";

// Q29: calendar dates, month-end clamping, the rounding remainder on the
// last instalment, the deposit as instalment 0; fixed amounts balanced on
// the last instalment (your decision of 5 December 2026).

const terms = (overrides: Partial<ITermsInput> = {}): ITermsInput => ({
  name: "Plan",
  depositType: DepositType.Fixed,
  depositMinor: 0,
  instalmentCount: 3,
  instalmentAmountRule: InstalmentAmountRule.EqualSplit,
  frequency: PlanFrequency.Monthly,
  ...overrides,
});

const build = (totalMinor: number, t: ITermsInput, firstDueDate = "2026-01-31", depositDueDate = "2026-01-10") =>
  scheduleGenerator.build({ totalMinor, depositMinor: scheduleGenerator.depositFor(totalMinor, t), depositDueDate, terms: t, firstDueDate, nextSequence: 1 });

describe("schedule arithmetic (Q29)", () => {
  it("clamps to the end of shorter months and keeps the day afterwards", () => {
    const lines = build(600, terms({ instalmentCount: 6 }));
    expect(lines.map((line) => line.dueDate)).toEqual(["2026-01-31", "2026-02-28", "2026-03-31", "2026-04-30", "2026-05-31", "2026-06-30"]);
  });

  it("uses 29 February in a leap year", () => {
    expect(build(200, terms({ instalmentCount: 2 }), "2028-01-31").map((line) => line.dueDate)).toEqual(["2028-01-31", "2028-02-29"]);
  });

  it("crosses the year end", () => {
    expect(build(300, terms({ instalmentCount: 3 }), "2026-11-15").map((line) => line.dueDate)).toEqual(["2026-11-15", "2026-12-15", "2027-01-15"]);
  });

  it("puts the rounding remainder on the last instalment and totals the price exactly", () => {
    // ₦1,000,000 with a 10% deposit; ₦900,000 over 7 instalments in kobo.
    const t = terms({ depositType: DepositType.Percent, depositMinor: undefined, depositBasisPoints: 1_000, instalmentCount: 7 });
    const lines = build(100_000_000, t);
    expect(lines[0]).toEqual({ sequence: 0, kind: "deposit", dueDate: "2026-01-10", amountDueMinor: 10_000_000 });
    expect(lines.slice(1).map((line) => line.amountDueMinor)).toEqual([12_857_142, 12_857_142, 12_857_142, 12_857_142, 12_857_142, 12_857_142, 12_857_148]);
    expect(lines.reduce((total, line) => total + line.amountDueMinor, 0)).toBe(100_000_000);
    expect(lines.map((line) => line.sequence)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
  });

  it("rounds a percentage deposit down to a whole minor unit", () => {
    expect(scheduleGenerator.depositFor(333, terms({ depositType: DepositType.Percent, depositBasisPoints: 3_333 }))).toBe(110);
  });

  it("has no instalment 0 when there is no deposit", () => {
    const lines = build(900, terms());
    expect(lines.map((line) => [line.sequence, line.kind, line.amountDueMinor])).toEqual([
      [1, "instalment", 300],
      [2, "instalment", 300],
      [3, "instalment", 300],
    ]);
  });

  it("fixed amounts: the last instalment balances the price", () => {
    const t = terms({ instalmentAmountRule: InstalmentAmountRule.FixedAmount, instalmentAmountMinor: 250, instalmentCount: 4, depositMinor: 100 });
    expect(build(1_000, t).map((line) => line.amountDueMinor)).toEqual([100, 250, 250, 250, 150]);
    // Last one larger, too.
    expect(build(1_300, t).map((line) => line.amountDueMinor)).toEqual([100, 250, 250, 250, 450]);
  });

  it("fixed amounts that reach the price before the last instalment are refused: use custom terms", () => {
    const t = terms({ instalmentAmountRule: InstalmentAmountRule.FixedAmount, instalmentAmountMinor: 400, instalmentCount: 4 });
    expect(() => build(1_000, t)).toThrow(/Use custom terms/);
    expect(() => build(1_200, t)).toThrow(/Use custom terms/);
  });

  it("refuses a deposit above the price, too many instalments for the amount, and no instalments for a remainder", () => {
    expect(() => build(100, terms({ depositMinor: 101 }))).toThrow(/deposit/);
    expect(() => build(2, terms({ instalmentCount: 3 }))).toThrow(/Too many instalments/);
    expect(() => build(100, terms({ instalmentCount: 0, depositMinor: 50 }))).toThrow(/at least one instalment/);
    expect(build(100, terms({ instalmentCount: 0, depositMinor: 100 }))).toHaveLength(1);
  });
});
