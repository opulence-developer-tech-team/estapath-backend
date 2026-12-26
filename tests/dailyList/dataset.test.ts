import { describe, expect, it } from "vitest";
import { Types } from "mongoose";
import { DailyAction as A } from "../../src/dailyList/enum";
import { IDailyRow } from "../../src/dailyList/interface";
import { ILineContext, labelFor, lineFor, noteFor } from "../../src/dailyList/lines";
import { buildDailyList } from "../../src/dailyList/rules";
import { ADA, at, BOLA, ESTATE, factsOf, IBuyerFixture, id, MONDAY, TOLA, TUESDAY, WEDNESDAY, ZONE } from "./dataset";

// 15 §13.2: the three days, compared exactly: who, in what order, with
// which line, note and main action.
const context = (now: Date): ILineContext => ({
  now,
  timeZone: ZONE,
  currency: "NGN",
  locale: "en-NG",
  estates: new Map([[String(ESTATE), "Palm Grove"]]),
  units: new Map([1, 5, 8, 10, 17].map((number) => [String(id(0x3000 + number)), `Plot ${number}`])),
});
const listFor = (day: IBuyerFixture[], now: Date, repId: Types.ObjectId | undefined) => {
  const facts = day.map((fixture) => factsOf(fixture, now)).filter(({ buyer }) => String(buyer.assignedUserId) === String(repId));
  const result = buildDailyList(facts, now, ZONE);
  const show = (row: IDailyRow) => {
    const words = context(now);
    const [first, ...others] = row.reasons;
    return [row.buyer.name.split(" ")[0], lineFor(row, first, words), others.map((reason) => labelFor(row, reason, words)).join("; "), noteFor(row, words) ?? "", row.action];
  };
  return { rows: result.rows.map(show), later: result.laterToday.map(show), none: result.noNextStep.map((row) => row.buyer.name.split(" ")[0]) };
};
const MON = at(11, "08:00");
const TUE = at(12, "08:00");
const WED = at(13, "08:00");

describe("the hand-written data set (15 §13.2)", () => {
  it("Ada, Monday 11 January", () => {
    expect(listFor(MONDAY, MON, ADA)).toEqual({
      rows: [
        ["Chidi", "Inspection today at 2:00 pm, Palm Grove", "Follow-up overdue; ₦500,000 overdue", "", A.SendMessage],
        ["Grace", "New buyer, enquired yesterday from Instagram. Not contacted yet", "", "", A.SendMessage],
        ["Uche", "₦250,000 overdue since 6 Jan (5 days), Plot 17", "", "", A.SendMessage],
        ["Emeka", "Follow-up due today: Send the video", "", "", A.SendMessage],
        ["Halima", "Inspection tomorrow at 10:00 am, Palm Grove", "", "", A.OpenInspection],
      ],
      later: [],
      none: ["Musa"],
    });
  });

  it("Ada, Tuesday 12 January", () => {
    expect(listFor(TUESDAY, TUE, ADA)).toEqual({
      rows: [
        ["Halima", "Inspection today at 10:00 am, Palm Grove", "", "", A.OpenInspection],
        ["Grace", "New buyer, enquired on 10 Jan from Instagram. Not contacted yet", "", "Called yesterday, no answer", A.SendMessage],
        ["Tunde", "₦1,000,000 overdue since 4 Jan (8 days), Plot 5", "", "", A.SendMessage],
        ["Funke", "Follow-up due today: Ask about the inspection", "", "", A.SendMessage],
      ],
      later: [],
      none: ["Musa"],
    });
  });

  it("Ada, Wednesday 13 January", () => {
    expect(listFor(WEDNESDAY, WED, ADA)).toEqual({
      rows: [
        ["Funke", "Follow-up was due 12 Jan (1 day ago): Ask about the inspection", "", "", A.SendMessage],
        ["Tunde", "₦1,000,000 overdue since 4 Jan (9 days), Plot 5", "", "", A.SendMessage],
        ["Emeka", "Follow-up due today: Send the video", "", "", A.SendMessage],
        ["Halima", "Inspection was on 12 Jan. How did it go?", "", "", A.RecordOutcome],
      ],
      later: [],
      none: ["Musa"],
    });
  });

  it("Bola, all three days", () => {
    expect(listFor(MONDAY, MON, BOLA)).toEqual({
      rows: [
        ["Sade", "₦800,000 overdue since 2 Dec (40 days), Plot 10", "", "₦500,000 is waiting to be checked", A.CheckPayment],
        ["Ife", "₦750,000 overdue since 1 Jan (10 days), Plot 8", "", "Paused until 13 Jan: travelling", A.ChooseDate],
        ["Yakubu", "Inspection was on 10 Jan. How did it go?", "", "", A.RecordOutcome],
      ],
      later: [],
      none: [],
    });
    expect(listFor(TUESDAY, TUE, BOLA)).toEqual({
      rows: [
        ["Peter", "New buyer, enquired yesterday from Instagram. Not contacted yet", "", "", A.SendMessage],
        ["Sade", "₦800,000 overdue since 2 Dec (41 days), Plot 10", "", "₦500,000 is waiting to be checked", A.CheckPayment],
        ["Ife", "₦750,000 overdue since 1 Jan (11 days), Plot 8", "", "Paused until 13 Jan: travelling", A.ChooseDate],
      ],
      later: [],
      none: ["Yakubu"],
    });
    expect(listFor(WEDNESDAY, WED, BOLA)).toEqual({
      rows: [
        ["Peter", "New buyer, enquired on 11 Jan from Instagram. Not contacted yet", "", "", A.SendMessage],
        ["Ife", "₦750,000 overdue since 1 Jan (12 days), Plot 8", "", "", A.SendMessage],
        ["Sade", "₦300,000 overdue since 2 Jan (11 days), Plot 10", "", "", A.SendMessage],
        ["Kemi", "Follow-up due today: See if she still wants a plot", "", "", A.SendMessage],
      ],
      later: [],
      none: ["Yakubu"],
    });
  });

  it("buyers with no rep, on Ngozi's own list (3.1)", () => {
    expect(listFor(MONDAY, MON, undefined).rows).toEqual([
      ["Peter", "New buyer, enquired today at 7:00 am from Instagram. No rep yet", "", "", A.GiveToRep],
      ["Blessing", "Follow-up due today: Ask about the plot", "", "", A.SendMessage],
    ]);
    expect(listFor(TUESDAY, TUE, undefined).rows).toEqual([["Blessing", "Follow-up was due 11 Jan (1 day ago): Ask about the plot", "", "", A.SendMessage]]);
    expect(listFor(WEDNESDAY, WED, undefined).rows).toEqual([["Blessing", "Follow-up was due 11 Jan (2 days ago): Ask about the plot", "", "", A.SendMessage]]);
  });

  it("the buyers of Tola, who no longer has access (3.2)", () => {
    const lines = [listFor(MONDAY, MON, TOLA), listFor(TUESDAY, TUE, TOLA), listFor(WEDNESDAY, WED, TOLA)].map(({ rows }) => rows.map((row) => row.slice(0, 2)));
    expect(lines).toEqual([
      [["Kunle", "Follow-up was due 10 Jan (1 day ago): Call him"]],
      [["Kunle", "Follow-up was due 10 Jan (2 days ago): Call him"]],
      [["Kunle", "Follow-up was due 10 Jan (3 days ago): Call him"]],
    ]);
  });

  it("the same data gives the same order, in whatever order it is read", () => {
    const shuffled = (seed: number) => MONDAY.map((row, index) => ({ row, key: (index * 7919 + seed * 104_729) % 1009 })).sort((a, b) => a.key - b.key).map(({ row }) => row);
    const orders = Array.from({ length: 20 }, (_, seed) => JSON.stringify([listFor(shuffled(seed), MON, ADA), listFor(shuffled(seed), MON, BOLA)]));
    expect(new Set(orders).size).toBe(1);
  });
});
