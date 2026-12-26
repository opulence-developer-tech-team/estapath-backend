import { describe, expect, it } from "vitest";
import { contactGate } from "../../src/buyer/contactGate";
import { ContactStop, FollowUpChoice } from "../../src/buyer/enum";
import { followUpDate, followUpFor, suggestFollowUp } from "../../src/dailyList/followUp";
import { MessagePurpose } from "../../src/timeline/enum";

// The next follow-up (15 §4.2) and the one contact check (15 §5.1), with a
// fixed clock: Monday 11 January 2027, 08:00 in Lagos.
const ZONE = "Africa/Lagos";
const NOW = new Date("2027-01-11T07:00:00Z");
const suggested = (purpose: MessagePurpose, now = NOW) => {
  const found = suggestFollowUp(purpose, now, ZONE);
  return found && [found.date, found.nextAction];
};

describe("the next follow-up code suggests (15 §4.2)", () => {
  it.each([
    [MessagePurpose.FirstContact, "2027-01-12", "Check if they replied"],
    [MessagePurpose.FollowUp, "2027-01-14", "Follow up again"],
    [MessagePurpose.AfterInspection, "2027-01-13", "Ask what they decided after the inspection"],
    [MessagePurpose.AfterNoShow, "2027-01-12", "Agree a new inspection day"],
    [MessagePurpose.InstalmentOverdue, "2027-01-14", "Check if the payment came in"],
  ])("after %s", (purpose, date, nextAction) => {
    expect(suggested(purpose)).toEqual([date, nextAction]);
  });

  it("suggests none after an inspection reminder or confirmation: the visit is the next step", () => {
    expect(suggested(MessagePurpose.InspectionReminder)).toBeNull();
    expect(suggested(MessagePurpose.InspectionConfirm)).toBeNull();
  });

  it("moves a Sunday to Monday, and is due at 9:00 in the organisation's morning", () => {
    // Thursday 14 January + 3 days is Sunday 17.
    const { date, at } = followUpDate(3, new Date("2027-01-14T12:00:00Z"), ZONE);
    expect([date, at.toISOString()]).toEqual(["2027-01-18", "2027-01-18T08:00:00.000Z"]);
    // Late at night in Lagos it is already the next day there.
    expect(followUpDate(1, new Date("2027-01-11T23:30:00Z"), ZONE).date).toBe("2027-01-13");
  });

  it("a follow-up already set for a later day is the choice made (3.4); one due today or before is not", () => {
    const later = { nextAction: "Send the payment plan", nextActionAt: new Date("2027-01-20T08:00:00Z") };
    expect(followUpFor(later, MessagePurpose.InstalmentOverdue, NOW, ZONE)).toMatchObject({ chosen: FollowUpChoice.Keep, current: later });
    for (const at of ["2027-01-11T20:00:00Z", "2027-01-08T08:00:00Z"]) {
      expect(followUpFor({ nextAction: "Call", nextActionAt: new Date(at) }, MessagePurpose.FollowUp, NOW, ZONE).chosen).toBe(FollowUpChoice.Set);
    }
    expect(followUpFor({}, MessagePurpose.InspectionReminder, NOW, ZONE)).toMatchObject({ chosen: FollowUpChoice.None, current: null, suggested: null });
  });
});

describe("contactGate (15 §5.1)", () => {
  it("gives no number for a buyer who asked not to be contacted, whatever else is known", () => {
    expect(contactGate({ optedOut: true, phoneE164: "+2348035550100" })).toEqual({ stop: ContactStop.OptedOut, canMessage: false });
  });

  it("says when there is no number", () => {
    expect(contactGate({ optedOut: false })).toEqual({ stop: ContactStop.NoPhone, canMessage: false });
  });

  it("lets a landline be called but not messaged; a mobile, or a number of unknown type, both", () => {
    expect(contactGate({ optedOut: false, phoneE164: "+2342012700000" })).toEqual({ phoneE164: "+2342012700000", canMessage: false });
    expect(contactGate({ optedOut: false, phoneE164: "+2348035550100" }).canMessage).toBe(true);
    expect(contactGate({ optedOut: false, phoneE164: "+12025550123" }).canMessage).toBe(true);
  });
});
