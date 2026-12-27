import { afterEach, describe, expect, it } from "vitest";
import { Types } from "mongoose";
import { BuyerSource, BuyerStage } from "../../src/buyer/enum";
import { comparisonFor, chosenDates, inRange, isRealDate, rangeOf } from "../../src/metrics/period";
import { average, median, rate } from "../../src/metrics/figures";
import { enquiryRep, firstContact, firstHolder, firstQualified, Reached, repAt } from "../../src/metrics/story";
import { ComparisonKind, RateStep } from "../../src/metrics/enum";
import { IBuyerStory, IMetricBuyer } from "../../src/metrics/interface";

// The written rules of 16 §3 to §5, one case each.
const LAGOS = "Africa/Lagos";
const at = (when: string) => new Date(`${when.replace(" ", "T")}:00+01:00`);

describe("what a period is compared with (16 §3)", () => {
  it.each([
    ["a whole month", "2026-07-01", "2026-07-31", "2026-08-20", ComparisonKind.MonthBefore, "2026-06-01", "2026-06-30"],
    ["January", "2026-01-01", "2026-01-31", "2026-08-20", ComparisonKind.MonthBefore, "2025-12-01", "2025-12-31"],
    ["this month so far", "2026-08-01", "2026-08-20", "2026-08-20", ComparisonKind.SameDaysLastMonth, "2026-07-01", "2026-07-20"],
    ["30 March against February", "2026-03-01", "2026-03-30", "2026-03-30", ComparisonKind.SameDaysLastMonth, "2026-02-01", "2026-02-28"],
    ["31 March, the month finished", "2026-03-01", "2026-03-31", "2026-03-31", ComparisonKind.MonthBefore, "2026-02-01", "2026-02-28"],
    ["30 March against a leap February", "2028-03-01", "2028-03-30", "2028-03-30", ComparisonKind.SameDaysLastMonth, "2028-02-01", "2028-02-29"],
    ["early January", "2026-01-01", "2026-01-09", "2026-01-09", ComparisonKind.SameDaysLastMonth, "2025-12-01", "2025-12-09"],
    ["this year so far", "2026-01-01", "2026-08-20", "2026-08-20", ComparisonKind.SameDaysLastYear, "2025-01-01", "2025-08-20"],
    ["a year ending on a leap day", "2028-01-01", "2028-02-29", "2028-02-29", ComparisonKind.SameDaysLastYear, "2027-01-01", "2027-02-28"],
    ["any other dates", "2026-08-05", "2026-08-14", "2026-08-20", ComparisonKind.DaysBefore, "2026-07-26", "2026-08-04"],
    ["one day", "2026-08-20", "2026-08-20", "2026-08-20", ComparisonKind.DaysBefore, "2026-08-19", "2026-08-19"],
  ])("%s", (_name, from, to, today, kind, earlierFrom, earlierTo) => {
    expect(comparisonFor(from, to, today)).toEqual({ kind, from: earlierFrom, to: earlierTo });
  });

  it("this month is the default; the future, the wrong way round and before 2000 are refused", () => {
    expect(chosenDates({}, "2026-08-20")).toEqual({ from: "2026-08-01", to: "2026-08-20" });
    expect(() => chosenDates({ from: "2026-08-01", to: "2026-08-21" }, "2026-08-20")).toThrow("up to today");
    expect(() => chosenDates({ from: "2026-08-10", to: "2026-08-01" }, "2026-08-20")).toThrow("after the last");
    expect(() => chosenDates({ from: "1999-12-31", to: "2026-08-01" }, "2026-08-20")).toThrow("2000");
    expect(isRealDate("2026-02-29")).toBe(false);
    expect(isRealDate("2028-02-29")).toBe(true);
  });
});

describe("midnight in Lagos, whatever the server's own time zone", () => {
  const zone = process.env.TZ;
  afterEach(() => {
    if (zone === undefined) delete process.env.TZ;
    else process.env.TZ = zone;
  });
  it.each(["UTC", "Pacific/Auckland", "America/Los_Angeles"])("%s", (serverZone) => {
    process.env.TZ = serverZone;
    const [june, july] = [rangeOf("2026-06-01", "2026-06-30", LAGOS), rangeOf("2026-07-01", "2026-07-31", LAGOS)];
    const [chike, dami] = [{ at: at("2026-06-30 23:50") }, { at: at("2026-07-01 00:10") }];
    expect([inRange(chike, june), inRange(chike, july), inRange(dami, june), inRange(dami, july)]).toEqual([true, false, false, true]);
  });
});

describe("qualified: once, the first time (16 §4.2)", () => {
  const { Enquiry, Contacted, Qualified, InspectionScheduled, Lost } = BuyerStage;
  const steps = (...list: [string, BuyerStage][]) => list.map(([when, to]) => ({ at: at(when), to }));
  it.each<[string, [string, BuyerStage][], string | undefined]>([
    ["jumps past Qualified", [["2026-08-01 09:00", Enquiry], ["2026-08-03 09:00", InspectionScheduled]], "2026-08-03 09:00"],
    ["added at Qualified", [["2026-08-01 09:00", Qualified]], "2026-08-01 09:00"],
    ["back, then forward again", [["2026-08-01 09:00", Qualified], ["2026-08-05 09:00", Contacted], ["2026-08-09 09:00", Qualified]], "2026-08-01 09:00"],
    ["moved back to Contacted the same day", [["2026-08-01 09:00", Qualified], ["2026-08-01 09:05", Contacted]], undefined],
    ["moved back to Enquiry the same day", [["2026-08-01 09:00", Qualified], ["2026-08-01 23:59", Enquiry]], undefined],
    ["back that day, qualified on a later day (3.6)", [["2026-08-01 09:00", Qualified], ["2026-08-01 09:05", Contacted], ["2026-08-04 09:00", Qualified]], "2026-08-04 09:00"],
    ["back and forward within one day", [["2026-08-01 09:00", Qualified], ["2026-08-01 09:05", Contacted], ["2026-08-01 09:10", Qualified]], "2026-08-01 09:10"],
    ["Lost the same day still counts (3.6)", [["2026-08-01 09:00", Qualified], ["2026-08-01 09:05", Lost]], "2026-08-01 09:00"],
    ["moved back just after midnight", [["2026-08-01 23:50", Qualified], ["2026-08-02 00:10", Contacted]], "2026-08-01 23:50"],
    ["lost after qualifying", [["2026-08-01 09:00", Qualified], ["2026-08-09 09:00", Lost]], "2026-08-01 09:00"],
    ["lost without qualifying", [["2026-08-01 09:00", Enquiry], ["2026-08-09 09:00", Lost]], undefined],
  ])("%s", (_name, list, expected) => {
    expect(firstQualified(steps(...list), LAGOS)).toEqual(expected && at(expected));
  });
});

describe("time to first contact (16 §5)", () => {
  const buyer = (more: Partial<IMetricBuyer> = {}): IMetricBuyer => ({ _id: new Types.ObjectId(), enquiredAt: at("2026-08-01 09:00"), source: BuyerSource.Facebook, isDeleted: false, ...more });
  const story = (more: Partial<IBuyerStory> = {}): IBuyerStory => ({ createdStage: BuyerStage.Enquiry, stages: [], reps: [{ at: at("2026-08-01 09:00"), repId: "a" }], ...more });

  it("stops at the first contact, or a visit the buyer came to", () => {
    const contacts = [at("2026-08-03 09:00"), at("2026-08-02 09:00")];
    expect(firstContact(buyer(), story(), contacts)).toEqual({ reached: Reached.Timed, minutes: 1440, repMinutes: 1440, repId: "a" });
    expect(firstContact(buyer(), story(), [...contacts, at("2026-08-01 10:00")])).toMatchObject({ minutes: 60 });
  });
  it("isn't timed for a walk-in, a phone call, a buyer added further on, or a contact before the enquiry", () => {
    for (const source of [BuyerSource.WalkIn, BuyerSource.PhoneCall]) expect(firstContact(buyer({ source }), story(), []).reached).toBe(Reached.NotTimed);
    expect(firstContact(buyer(), story({ createdStage: BuyerStage.Contacted }), []).reached).toBe(Reached.NotTimed);
    expect(firstContact(buyer(), story(), [at("2026-07-31 09:00")]).reached).toBe(Reached.NotTimed);
  });
  it("nobody reached them", () => {
    expect(firstContact(buyer(), story(), [])).toEqual({ reached: Reached.NotYet });
  });
  it("a rep's clock starts when they were given the buyer", () => {
    const reps = [{ at: at("2026-08-01 09:00") }, { at: at("2026-08-01 20:00"), repId: "b" }];
    expect(firstContact(buyer(), story({ reps }), [at("2026-08-02 08:00")])).toEqual({ reached: Reached.Timed, minutes: 1380, repMinutes: 720, repId: "b" });
  });
});

it("who had the buyer, first and at a moment", () => {
  const buyer = { _id: new Types.ObjectId(), assignedUserId: new Types.ObjectId() } as IMetricBuyer;
  const story: IBuyerStory = { stages: [], reps: [{ at: at("2026-08-01 09:00") }, { at: at("2026-08-02 09:00"), repId: "a" }, { at: at("2026-08-03 09:00"), repId: "b" }] };
  expect(firstHolder(buyer, story)).toBe("a");
  expect(["2026-08-01 10:00", "2026-08-02 10:00", "2026-08-04 10:00"].map((when) => repAt(buyer, story, at(when)).repId)).toEqual([undefined, "a", "b"]);
  // No history kept: whoever has them now.
  expect(firstHolder(buyer)).toBe(String(buyer.assignedUserId));
});

it("whose enquiry it is: the first who was a sales rep when given the buyer (16 §7.3)", () => {
  const buyer = { _id: new Types.ObjectId(), enquiredAt: at("2026-08-01 09:00"), assignedUserId: "b" as unknown } as IMetricBuyer;
  const given = (...reps: [string, string | undefined][]): IBuyerStory => ({ stages: [], reps: reps.map(([when, repId]) => ({ at: at(when), repId })) });
  // "changed" became a rep on 2 August at 09:00.
  const wasRep = (userId: string, when: Date) => ["a", "b"].includes(userId) || (userId === "changed" && when >= at("2026-08-02 09:00"));
  expect(enquiryRep(buyer, given(["2026-08-01 09:00", "owner"], ["2026-08-01 09:01", "a"], ["2026-08-03 09:00", "b"]), wasRep)).toBe("a");
  expect(enquiryRep(buyer, given(["2026-08-01 09:00", undefined], ["2026-08-01 10:00", "owner"], ["2026-08-01 11:00", "owner2"]), wasRep)).toBe("owner");
  expect(enquiryRep(buyer, given(["2026-08-01 09:00", undefined]), wasRep)).toBeUndefined();
  expect(enquiryRep(buyer, given(["2026-08-01 09:00", "changed"], ["2026-08-04 09:00", "b"]), wasRep)).toBe("b");
  expect(enquiryRep(buyer, given(["2026-08-02 09:00", "changed"], ["2026-08-04 09:00", "b"]), wasRep)).toBe("changed");
  // No history kept: whoever has them now.
  expect(enquiryRep(buyer, undefined, wasRep)).toBe("b");
});

it("rates: none under 20 enquiries, then whole numbers, halves up (16 §4.7)", () => {
  const per100 = (count: number, of: number) => rate(RateStep.Qualified, count, of).per100;
  expect([per100(0, 0), per100(2, 3), per100(5, 19), per100(1, 20), per100(7, 25), per100(1, 40), per100(1, 200), per100(1, 201), per100(30, 20)]).toEqual([undefined, undefined, undefined, 5, 28, 3, 1, 0, 150]);
});

it("the average and the median, in whole minutes", () => {
  expect([average([]), median([])]).toEqual([null, null]);
  expect([average([1, 2]), median([3, 1]), median([10, 1, 2, 5])]).toEqual([2, 2, 4]);
});
