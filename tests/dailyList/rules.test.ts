import { describe, expect, it } from "vitest";
import { BuyerSource, BuyerStage, PreferredChannel } from "../../src/buyer/enum";
import { ContactKind, DailyAction, DailyReason } from "../../src/dailyList/enum";
import { DailyBuyer, IDailyRow } from "../../src/dailyList/interface";
import { buildDailyList, dailyCursor } from "../../src/dailyList/rules";
import { reminderEligibility } from "../../src/reminder/eligibility";
import { DueTiming, ReminderStop } from "../../src/reminder/enum";
import { MessagePurpose } from "../../src/timeline/enum";
import { at, factsOf, IBuyerFixture, id, ZONE } from "./dataset";

const list = (fixture: Omit<IBuyerFixture, "number" | "name">, now: Date, zone = ZONE) => buildDailyList([factsOf({ number: 1, name: "Test Buyer", ...fixture }, now)], now, zone);
const reasons = (fixture: Omit<IBuyerFixture, "number" | "name">, now: Date) => list(fixture, now).rows.flatMap((row) => row.reasons.map(({ reason }) => reason));
const next = (when: Date, setAt = at(1)): Partial<DailyBuyer> => ({ nextAction: "Call", nextActionAt: when, nextActionSetAt: setAt });
const debt = [{ due: "2027-01-05", amount: 500_000 }];
const message = (when: Date, purpose = MessagePurpose.InstalmentOverdue) => ({ kind: ContactKind.Message, at: when, purpose, instalmentIds: [id(0x2000 + 16)], inspectionId: id(0x4001) });

describe("daily list rules (15 §2, §4)", () => {
  it("midnight belongs to the new day, in Lagos and across a clock change", () => {
    const due = { buyer: next(at(12, "00:00")) };
    expect(reasons(due, at(11, "23:59"))).toEqual([]);
    expect(reasons(due, at(12, "00:00"))).toEqual([DailyReason.FollowUpToday]);
    expect(reasons(due, at(12, "23:59"))).toEqual([DailyReason.FollowUpToday]);
    expect(reasons(due, at(13, "00:00"))).toEqual([DailyReason.FollowUpOverdue]);
    // London's clocks go forward on 28 March 2027: that day has 23 hours.
    const london = { buyer: next(new Date("2027-03-28T22:30:00Z")) };
    const on = (iso: string) => list(london, new Date(iso), "Europe/London").rows.flatMap((row) => row.reasons.map(({ reason }) => reason));
    expect(on("2027-03-27T23:59:00Z")).toEqual([]);
    expect(on("2027-03-28T00:00:00Z")).toEqual([DailyReason.FollowUpToday]);
    expect(on("2027-03-28T22:59:00Z")).toEqual([DailyReason.FollowUpToday]);
    expect(on("2027-03-28T23:00:00Z")).toEqual([DailyReason.FollowUpOverdue]);
  });

  it("a rep's new buyer leaves after 14 days; one with no rep stays until given (3.1)", () => {
    const buyer = { stage: BuyerStage.Enquiry, enquiredAt: at(1), lastContactAt: undefined };
    expect(reasons({ buyer }, at(14))).toEqual([DailyReason.NewBuyer]);
    expect(reasons({ buyer }, at(15))).toEqual([]);
    expect(list({ buyer }, at(15)).noNextStep).toHaveLength(1);
    expect(reasons({ buyer: { ...buyer, assignedUserId: undefined } }, at(28))).toEqual([DailyReason.NewBuyer]);
    expect(reasons({ buyer: { ...buyer, assignedUserId: undefined, importBatchId: id(9), source: BuyerSource.Import } }, at(2))).toEqual([]);
  });

  it("an imported buyer with no rep is a row for a follow-up or an inspection, never for a debt (3.1)", () => {
    const nobody = { assignedUserId: undefined, importBatchId: id(9), source: BuyerSource.Import };
    expect(reasons({ buyer: { ...nobody, ...next(at(11)) } }, at(11))).toEqual([DailyReason.FollowUpToday]);
    expect(reasons({ buyer: nobody, inspection: at(12) }, at(11))).toEqual([DailyReason.InspectionTomorrow]);
    expect(reasons({ buyer: nobody, inspection: at(10) }, at(11))).toEqual([DailyReason.InspectionOutcome]);
    expect(reasons({ buyer: nobody, instalments: debt }, at(11))).toEqual([]);
  });

  it("a debt rests three calendar days after a reminder, then comes back", () => {
    const sent = { instalments: debt, contacts: [message(at(11, "22:00"))] };
    expect([11, 12, 13, 14].map((day) => reasons(sent, at(day, "23:00")).length)).toEqual([0, 0, 0, 1]);
    // A message about something else doesn't rest it; nor does a call nobody answered.
    expect(reasons({ instalments: debt, contacts: [message(at(11), MessagePurpose.FollowUp)] }, at(12))).toEqual([DailyReason.InstalmentOverdue]);
    expect(reasons({ instalments: debt, contacts: [{ ...message(at(11)), kind: ContactKind.MissedCall }] }, at(12))).toEqual([DailyReason.InstalmentOverdue]);
  });

  it("a date set since the debt became overdue rests it, for at most 14 days; an older one doesn't (3.4)", () => {
    const agreed = { instalments: debt, buyer: next(at(31), at(8)) };
    expect(reasons(agreed, at(21))).toEqual([]);
    expect(reasons(agreed, at(22))).toEqual([DailyReason.InstalmentOverdue]);
    expect(reasons({ instalments: debt, buyer: next(at(31), at(5)) }, at(11))).toEqual([DailyReason.InstalmentOverdue]);
    expect(reasons({ instalments: debt, buyer: next(at(12), at(8)) }, at(12))).toEqual([DailyReason.InstalmentOverdue, DailyReason.FollowUpToday]);
  });

  it("after three reminders about the same instalment the main action is a call", () => {
    const sent = (count: number) => list({ instalments: debt, contacts: Array.from({ length: count }, (_, index) => message(at(6 + index * 3))) }, at(20)).rows[0].action;
    expect([sent(2), sent(3)]).toEqual([DailyAction.SendMessage, DailyAction.Call]);
  });

  // Found while building slice 3: the next instalment, only due soon, made
  // the row offer a message about the overdue one being checked (3.5).
  it("a payment being checked stops the message even when a later instalment is due soon", () => {
    const both = [...debt, { due: "2027-01-15", amount: 500_000 }];
    expect(list({ instalments: both, pending: 100_000 }, at(11)).rows[0].action).toBe(DailyAction.CheckPayment);
    expect(list({ instalments: both }, at(11)).rows[0].action).toBe(DailyAction.SendMessage);
  });

  it("a visit later today waits once the buyer was contacted, then asks how it went", () => {
    const visit = { inspection: at(11, "14:00"), contacts: [message(at(11, "09:00"), MessagePurpose.InspectionConfirm)] };
    const morning = list(visit, at(11, "10:00"));
    expect([morning.rows.length, morning.laterToday.length, morning.noNextStep.length]).toEqual([0, 1, 0]);
    expect(list(visit, at(11, "14:00")).rows[0].action).toBe(DailyAction.RecordOutcome);
    expect(list({ inspection: at(11, "14:00") }, at(11, "10:00")).rows[0].action).toBe(DailyAction.SendMessage);
  });

  it("tomorrow's visit is cleared by its own reminder or an answered call, not by another message", () => {
    const visit = (contacts: IBuyerFixture["contacts"]) => reasons({ inspection: at(12, "10:00"), contacts }, at(11, "12:00"));
    expect(visit([message(at(11), MessagePurpose.InspectionReminder)])).toEqual([]);
    expect(visit([{ kind: ContactKind.AnsweredCall, at: at(11) }])).toEqual([]);
    expect(visit([message(at(11), MessagePurpose.FollowUp)])).toEqual([DailyReason.InspectionTomorrow]);
    expect(visit([{ kind: ContactKind.MissedCall, at: at(11) }])).toEqual([DailyReason.InspectionTomorrow]);
  });

  it("a buyer not to be contacted stays for a visit, a debt or a follow-up, with no message or call", () => {
    const optedOut = { optedOut: true };
    const action = (fixture: Omit<IBuyerFixture, "number" | "name">) => list({ ...fixture, buyer: { ...fixture.buyer, ...optedOut } }, at(11, "08:00")).rows.map((row) => row.action);
    expect(action({ inspection: at(12) })).toEqual([DailyAction.OpenInspection]);
    expect(action({ instalments: debt })).toEqual([DailyAction.ChooseDate]);
    expect(action({ buyer: next(at(9)) })).toEqual([DailyAction.ChooseDate]);
    const nothing = list({ buyer: { ...optedOut, stage: BuyerStage.Enquiry, lastContactAt: undefined, enquiredAt: at(10) } }, at(11));
    expect([nothing.rows, nothing.noNextStep]).toEqual([[], []]);
  });

  it("the main action follows the phone, the channel and the reminders switch", () => {
    const action = (buyer: Partial<DailyBuyer>) => list({ instalments: debt, buyer }, at(11)).rows[0].action;
    expect(action({ phoneE164: undefined })).toBe(DailyAction.AddPhone);
    expect(action({ preferredChannel: PreferredChannel.Call })).toBe(DailyAction.Call);
    expect(action({ paymentReminders: false })).toBe(DailyAction.TurnOnReminders);
  });

  it("no next step: open stages only, longest waiting first, never a buyer with a visit to come", () => {
    const facts = [
      factsOf({ number: 1, name: "Later", buyer: { lastContactAt: at(9) } }, at(11)),
      factsOf({ number: 2, name: "Longest", buyer: { lastContactAt: at(2) } }, at(11)),
      factsOf({ number: 3, name: "Bought", buyer: { stage: BuyerStage.FullyPaid } }, at(11)),
      factsOf({ number: 4, name: "Lost", buyer: { stage: BuyerStage.Lost, ...next(at(9)) } }, at(11)),
      factsOf({ number: 5, name: "Visit", inspection: at(20) }, at(11)),
      factsOf({ number: 6, name: "No date", buyer: { nextAction: "Send the plan", lastContactAt: at(5) } }, at(11)),
    ];
    const result = buildDailyList(facts, at(11), ZONE);
    expect(result.rows).toEqual([]);
    expect(result.noNextStep.map((row) => row.buyer.name)).toEqual(["Longest", "No date", "Later"]);
  });

  it("paging by position: clearing rows between pages skips and repeats nobody", () => {
    const now = at(11);
    const facts = Array.from({ length: 200 }, (_, index) => factsOf({ number: index + 1, name: `Buyer ${index}`, buyer: next(at(1 + (index % 9))) }, now));
    let left = facts;
    let cursor: string | undefined;
    const seen: string[] = [];
    const expected = buildDailyList(facts, now, ZONE).rows.map((row) => String(row.buyer._id));
    for (;;) {
      const page: IDailyRow[] = dailyCursor.after(buildDailyList(left, now, ZONE).rows, cursor).slice(0, 20);
      if (!page.length) break;
      seen.push(...page.map((row) => String(row.buyer._id)));
      cursor = dailyCursor.encode(page[page.length - 1].position);
      expect(cursor).toMatch(dailyCursor.pattern);
      const cleared = new Set(page.slice(0, 7).map((row) => String(row.buyer._id)));
      left = left.filter(({ buyer }) => !cleared.has(String(buyer._id)));
    }
    expect(seen).toEqual(expected);
  });
});

// Each line of 15 §5.3 and each sentence of 04 §7.
describe("reminderEligibility", () => {
  const row = (number: number, dueDate: string, amount: number, paid = 0) => ({ instalmentId: id(number), sequence: number, dueDate, amountDueMinor: amount, paidMinor: paid });
  const account = (instalments = [row(1, "2027-01-04", 100), row(2, "2027-01-11", 100), row(3, "2027-01-15", 100), row(4, "2027-02-15", 100)]) => ({ saleId: id(50), isActive: true, isFullyPaid: false, instalments });
  const buyer = { optedOut: false, hasSale: true, paymentReminders: true };
  const check = (extra: Partial<Parameters<typeof reminderEligibility>[0]> = {}) => reminderEligibility({ buyer, account: account(), pending: [], now: at(11, "08:00"), timeZone: ZONE, ...extra });
  const allowed = (pending: { amountMinor: number; expectedInstalmentIds: ReturnType<typeof id>[] }[]) => check({ pending }).instalments.filter((item) => item.allowed).map((item) => item.sequence);

  it("stops everything, in the order of the table", () => {
    expect(check({ buyer: { ...buyer, optedOut: true, paymentReminders: false } }).stop).toBe(ReminderStop.OptedOut);
    expect(check({ account: undefined }).stop).toBe(ReminderStop.NoSale);
    expect(check({ account: { ...account(), isActive: false } }).stop).toBe(ReminderStop.SaleClosed);
    expect(check({ account: { ...account(), isFullyPaid: true } }).stop).toBe(ReminderStop.SaleClosed);
    expect(check({ buyer: { ...buyer, paymentReminders: false } }).stop).toBe(ReminderStop.RemindersOff);
    const paused = { ...buyer, paymentRemindersPausedUntil: at(13, "00:00"), pauseReason: "travelling" };
    expect(check({ buyer: paused })).toEqual({ stop: ReminderStop.Paused, pausedUntil: at(13, "00:00"), pauseReason: "travelling", instalments: [] });
    expect(check({ buyer: paused, now: at(13, "00:00") }).stop).toBeUndefined();
  });

  it("due soon, due today and overdue; nothing further away or already paid", () => {
    expect(check().instalments.map((item) => [item.sequence, item.timing, item.allowed])).toEqual([
      [1, DueTiming.Overdue, true],
      [2, DueTiming.Today, true],
      [3, DueTiming.Soon, true],
    ]);
    expect(check({ account: account([row(1, "2027-01-04", 100, 100), row(2, "2027-01-11", 100, 99)]) }).instalments.map((item) => [item.sequence, item.owedMinor])).toEqual([[2, 1]]);
  });

  it("a pending payment stops every kind it reaches: named, reached, partly reached (3.5)", () => {
    expect(allowed([])).toEqual([1, 2, 3]);
    // Named: due soon, due today or overdue.
    expect(allowed([{ amountMinor: 100, expectedInstalmentIds: [id(3)] }])).toEqual([1, 2]);
    expect(allowed([{ amountMinor: 100, expectedInstalmentIds: [id(2)] }])).toEqual([1, 3]);
    // Matched to the sale only: the oldest first, even one it covers in part.
    expect(allowed([{ amountMinor: 100, expectedInstalmentIds: [] }])).toEqual([2, 3]);
    expect(allowed([{ amountMinor: 101, expectedInstalmentIds: [] }])).toEqual([3]);
    expect(allowed([{ amountMinor: 1, expectedInstalmentIds: [] }])).toEqual([2, 3]);
    expect(allowed([{ amountMinor: 300, expectedInstalmentIds: [] }])).toEqual([]);
    // Two payments, and money past what a named instalment owes.
    expect(allowed([{ amountMinor: 60, expectedInstalmentIds: [] }, { amountMinor: 60, expectedInstalmentIds: [] }])).toEqual([3]);
    expect(allowed([{ amountMinor: 150, expectedInstalmentIds: [id(3)] }])).toEqual([2]);
  });
});
