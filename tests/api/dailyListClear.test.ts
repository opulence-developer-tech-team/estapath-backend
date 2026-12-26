import { beforeAll, describe, expect, it } from "vitest";
import TestAgent from "supertest/lib/agent";
import { Types } from "mongoose";
import { inviteSalesRep, signUpVerified } from "../helpers/api";
import { requestContext } from "../../src/utils/requestContext";
import { zonedTime } from "../../src/utils/zonedTime";
import { Buyer } from "../../src/buyer/entity";
import { Inspection } from "../../src/inspection/entity";

// Phase 6 slice 2 (15 §4, §9): clearing a row without a message. A row goes
// only when a real record changes.
const M = 1_000_000 * 100;
const ZONE = "Africa/Lagos";
const today = () => zonedTime.calendarDate(new Date(), ZONE);
const inDays = (days: number) => zonedTime.addCalendarDays(today(), days);
const midday = (days: number) => new Date(zonedTime.startOfDate(inDays(days), ZONE).getTime() + 12 * 3_600_000).toISOString();

let owner: TestAgent;
let orgId: string;
let ada: TestAgent;
let adaId: string;
let bola: TestAgent;
let estateId: string;
let phone = 3_400_000;

const inOrg = <T>(fn: () => PromiseLike<T>) => requestContext.runInOrganization(new Types.ObjectId(orgId), async () => await fn());
const ok = <T extends { status: number; body: any }>(res: T, status = 200) => {
  expect(res.status, res.body.description).toBe(status);
  return res.body.data;
};
const addBuyer = async (name: string, body: Record<string, unknown> = {}) =>
  ok(await owner.post("/api/v1/buyers").send({ name, phone: `0807${++phone}`, source: "referral", assignedUserId: adaId, ...body }), 201).buyer.id as string;
const open = async (id: string, agent = ada) => ok(await agent.get(`/api/v1/daily-list/buyers/${id}`));
const onList = async (id: string) => {
  const { rows } = ok(await ada.get("/api/v1/daily-list"));
  return rows.find((row: { buyer: { id: string } }) => row.buyer.id === id);
};
const call = (id: string, body: Record<string, unknown> = {}) =>
  ada.post(`/api/v1/buyers/${id}/calls`).send({ direction: "outbound", outcome: "answered", startedAt: new Date().toISOString(), ...body });
const nextOf = async (id: string) => {
  const buyer = await inOrg(() => Buyer.findById(id).lean());
  return [buyer!.nextAction ?? null, buyer!.nextActionAt?.toISOString() ?? null];
};
// Bookings can be at most a week back, so a past visit is written directly.
const visit = async (buyerId: string, days: number) => {
  const { inspection } = ok(await owner.post("/api/v1/inspections").send({ buyerId, estateId, type: "physical", scheduledAt: midday(days) }), 201);
  return inspection.id as string;
};

beforeAll(async () => {
  const account = await signUpVerified({ organizationName: "Clearing Co" });
  owner = account.agent;
  orgId = account.organization.id;
  const first = await inviteSalesRep(owner);
  ada = first.agent;
  adaId = first.user.id;
  bola = (await inviteSalesRep(owner)).agent;
  estateId = ok(await owner.post("/api/v1/estates").send({ name: "Clearing Estate", location: { area: "Lekki", city: "Lagos" } }), 201).estate.id;
});

describe("GET /daily-list/buyers/:id (15 §4.5, §9)", () => {
  it("gives the reason, the brief, the next follow-up already chosen and the number; opening changes nothing", async () => {
    const id = await addBuyer("Open Buyer", {
      nextAction: "Send the plan",
      nextActionAt: midday(-2),
      budgetMinMinor: 8 * M,
      budgetMaxMinor: 10 * M,
      interests: { estateIds: [estateId] },
    });
    const before = await inOrg(() => Buyer.findById(id).lean());
    const data = await open(id);
    expect(data).toMatchObject({
      section: "due",
      row: { reason: "follow_up_overdue", action: "send_message" },
      purpose: "follow_up",
      followUp: { chosen: "set", current: { nextAction: "Send the plan" }, suggested: { nextAction: "Follow up again" } },
      contact: { phoneE164: expect.stringMatching(/^\+234807/) },
    });
    expect(data.followUp.days).toHaveLength(3);
    expect(data.brief).toEqual([
      { line: "budget", text: "₦8,000,000 to ₦10,000,000" },
      { line: "interested_in", text: "Clearing Estate" },
      { line: "last_contact", text: "Not contacted yet" },
    ]);
    expect(await inOrg(() => Buyer.findById(id).lean())).toEqual(before);
    expect(await onList(id)).toBeTruthy();
  });

  it("another rep and another organisation get 404; a wrong id 400", async () => {
    const id = await addBuyer("Private Open");
    expect((await bola.get(`/api/v1/daily-list/buyers/${id}`)).status).toBe(404);
    const outsider = await signUpVerified({ organizationName: "Outside Clearing" });
    expect((await outsider.agent.get(`/api/v1/daily-list/buyers/${id}`)).status).toBe(404);
    expect((await ada.get("/api/v1/daily-list/buyers/nonsense")).status).toBe(400);
    expect((await open(id, owner)).row.buyer.id).toBe(id);
  });

  it("a buyer who asked not to be contacted: no number anywhere in the answer, and only a date to choose", async () => {
    const id = await addBuyer("Quiet Buyer", { nextAction: "Call", nextActionAt: midday(-1) });
    await inOrg(() => Buyer.updateOne({ _id: id }, { $set: { optedOut: true, optedOutAt: new Date() } }));
    const data = await open(id);
    expect(data.contact).toEqual({ stop: "opted_out" });
    expect(data.row.action).toBe("choose_date");
    expect(JSON.stringify(data)).not.toMatch(/234807|0807/);
  });

  it("a landline is called, never messaged (15 §7.4)", async () => {
    const id = await addBuyer("Landline Buyer", { phone: "0201 270 0000" });
    expect((await open(id)).row.action).toBe("call");
  });
});

describe("Later: a new date (15 §4.4, §4.5)", () => {
  it("moves the row off today, and refuses when the follow-up isn't the one seen", async () => {
    const id = await addBuyer("Later Buyer", { nextAction: "Call", nextActionAt: midday(-1) });
    const seen = (await open(id)).followUp.current;
    ok(await owner.patch(`/api/v1/buyers/${id}/next-action`).send({ nextAction: "Owner's plan", nextActionAt: midday(0) }));
    const stale = await ada.patch(`/api/v1/buyers/${id}/next-action`).send({ nextAction: "Call", nextActionAt: midday(3), seen });
    expect([stale.status, stale.body.message, stale.body.data]).toEqual([409, "follow_up_changed", { nextAction: "Owner's plan", nextActionAt: midday(0) }]);
    expect(await nextOf(id)).toEqual(["Owner's plan", midday(0)]);
    ok(await ada.patch(`/api/v1/buyers/${id}/next-action`).send({ nextAction: "Call", nextActionAt: midday(3), seen: stale.body.data }));
    expect(await onList(id)).toBeUndefined();
    expect((await open(id)).section).toBe("none");
  });

  it("three moves with no contact show a label, the same to the rep and the Owner; a contact starts again", async () => {
    const id = await addBuyer("Moved Buyer", { nextAction: "Call", nextActionAt: midday(-9) });
    const move = async (days: number) => ok(await ada.patch(`/api/v1/buyers/${id}/next-action`).send({ nextAction: "Call", nextActionAt: midday(days) }));
    await move(-8);
    await move(-7);
    expect((await open(id)).row.movedTimes).toBeUndefined();
    await move(-6);
    expect([(await open(id)).row.movedTimes, (await open(id, owner)).row.movedTimes]).toEqual([3, 3]);
    // Brought forward isn't put off.
    await move(-7);
    expect((await open(id)).row.movedTimes).toBe(3);
    ok(await call(id, { outcome: "no_answer" }), 201);
    expect((await open(id)).row.movedTimes).toBe(3);
    ok(await call(id), 201);
    expect((await open(id)).row.movedTimes).toBeUndefined();
  });
});

describe("a call from the row (15 §4.1)", () => {
  it("answered: completes the follow-up and sets the next one, in one save", async () => {
    const id = await addBuyer("Called Row", { nextAction: "Call", nextActionAt: midday(-1) });
    const { followUp, purpose } = await open(id);
    const next = { choice: "set", nextAction: followUp.suggested.nextAction, nextActionAt: followUp.suggested.at, seen: followUp.current };
    ok(await call(id, { purpose, followUp: next }), 201);
    expect(await nextOf(id)).toEqual([followUp.suggested.nextAction, followUp.suggested.at]);
    expect(await onList(id)).toBeUndefined();
    const after = await open(id);
    expect(after.happened).toMatch(/ called at \d+:\d\d [ap]m$/);
    expect(after.brief.find((line: { line: string }) => line.line === "last_contact").text).toMatch(/, call answered$/);
  });

  it("not answered: logged, clears nothing, and can't move the follow-up", async () => {
    const id = await addBuyer("Missed Row", { nextAction: "Call", nextActionAt: midday(-1) });
    expect((await call(id, { outcome: "no_answer", followUp: { choice: "none" } })).status).toBe(400);
    ok(await call(id, { outcome: "no_answer", purpose: "follow_up" }), 201);
    expect((await onList(id)).note).toMatch(/^Called at .+, no answer$/);
    expect(await nextOf(id)).toEqual(["Call", midday(-1)]);
  });

  it("a later follow-up is kept as it is; replacing it needs the choice and the one seen (3.4)", async () => {
    const id = await addBuyer("Kept Plan", { nextAction: "Send the payment plan", nextActionAt: midday(9) });
    const { followUp } = await open(id);
    expect(followUp.chosen).toBe("keep");
    ok(await call(id, { followUp: { choice: "keep" } }), 201);
    expect(await nextOf(id)).toEqual(["Send the payment plan", midday(9)]);
    for (const choice of [{ choice: "none" }, { choice: "set", nextAction: "Other", nextActionAt: midday(2) }]) {
      const refused = await call(id, { followUp: choice });
      expect([refused.status, refused.body.message]).toEqual([409, "follow_up_changed"]);
    }
    expect(await nextOf(id)).toEqual(["Send the payment plan", midday(9)]);
    // The refused calls were not logged either.
    const { events } = ok(await ada.get(`/api/v1/buyers/${id}/timeline`));
    expect(events.filter((event: { kind: string }) => event.kind === "call")).toHaveLength(1);
    ok(await call(id, { followUp: { choice: "none", seen: followUp.current } }), 201);
    expect(await nextOf(id)).toEqual([null, null]);
    // No follow-up at all: in sight, under "No next step".
    expect((await open(id)).section).toBe("no_next_step");
  });

  it("an answered call about a debt rests the row; Collections still shows it (15 §4.3)", async () => {
    const id = await addBuyer("Owing Row");
    const { unit } = ok(await owner.post("/api/v1/units").send({ estateId, label: "C-1", type: "plot", size: { value: 500, unit: "sqm" }, priceMinor: 10 * M }), 201);
    const terms = { depositType: "fixed", depositMinor: 1 * M, instalmentCount: 3, instalmentAmountRule: "equal_split" };
    ok(await owner.post("/api/v1/sales").send({ buyerId: id, unitId: unit.id, saleDate: inDays(-10), firstDueDate: inDays(30), terms }), 201);
    const data = await open(id);
    expect(data.purpose).toBe("instalment_overdue");
    expect(data.brief.find((line: { line: string }) => line.line === "overdue").text).toMatch(/^₦1,000,000 since \d+ \w{3} \(₦10,000,000 left to pay\)$/);
    // A call about something else doesn't rest it.
    ok(await call(id, { purpose: "follow_up", followUp: { choice: "keep" } }), 201);
    expect(await onList(id)).toBeTruthy();
    const { suggested } = data.followUp;
    ok(await call(id, { purpose: data.purpose, followUp: { choice: "set", nextAction: suggested.nextAction, nextActionAt: suggested.at } }), 201);
    expect(await onList(id)).toBeUndefined();
    const { overdue } = ok(await ada.get("/api/v1/collections"));
    expect(overdue.items.some((sale: { buyer: { id: string } }) => sale.buyer.id === id)).toBe(true);
  });
});

describe("inspections on the list (15 §4.1, §4.2a)", () => {
  it("a no-show clears the row and sets the next follow-up, tomorrow by default (3.3)", async () => {
    const id = await addBuyer("No-show Buyer");
    const inspectionId = await visit(id, -1);
    const data = await open(id);
    expect(data.row).toMatchObject({ reason: "inspection_outcome", action: "record_outcome", inspectionId });
    expect(data.afterNoShow).toMatchObject({ chosen: "set", suggested: { nextAction: "Agree a new inspection day" } });
    const { suggested } = data.afterNoShow;
    ok(await ada.patch(`/api/v1/inspections/${inspectionId}/status`).send({ status: "no_show", followUp: { choice: "set", nextAction: suggested.nextAction, nextActionAt: suggested.at } }));
    expect(await nextOf(id)).toEqual(["Agree a new inspection day", suggested.at]);
    expect(await onList(id)).toBeUndefined();
  });

  it("No follow-up after a no-show works; a later one is kept; only a no-show takes one", async () => {
    const id = await addBuyer("No Follow-up", { nextAction: "Send title copies", nextActionAt: midday(8) });
    const first = await visit(id, -1);
    expect((await open(id)).afterNoShow.chosen).toBe("keep");
    const refused = await ada.patch(`/api/v1/inspections/${first}/status`).send({ status: "no_show", followUp: { choice: "none" } });
    expect(refused.status).toBe(409);
    expect((await inOrg(() => Inspection.findById(first).lean()))!.status).toBe("scheduled");
    ok(await ada.patch(`/api/v1/inspections/${first}/status`).send({ status: "no_show", followUp: { choice: "keep" } }));
    expect(await nextOf(id)).toEqual(["Send title copies", midday(8)]);
    const second = await visit(id, -1);
    expect((await ada.patch(`/api/v1/inspections/${second}/status`).send({ status: "cancelled", cancelReason: "Rain", followUp: { choice: "none" } })).status).toBe(400);
  });

  it("an answered call today puts a visit later today under Later today, and clears tomorrow's", async () => {
    const id = await addBuyer("Tomorrow Visit");
    await visit(id, 1);
    expect((await open(id)).row).toMatchObject({ reason: "inspection_tomorrow" });
    ok(await call(id, { purpose: "inspection_reminder", followUp: { choice: "none" } }), 201);
    expect(await onList(id)).toBeUndefined();
    expect((await open(id)).section).toBe("none");
  });
});

describe("giving a buyer to a rep (15 §3.1)", () => {
  it("clears the Owner's row and puts the buyer on the rep's list", async () => {
    const id = await addBuyer("Nobody Yet", { assignedUserId: undefined });
    const mine = ok(await owner.get("/api/v1/daily-list"));
    expect(mine.rows.find((row: { buyer: { id: string } }) => row.buyer.id === id).action).toBe("give_to_rep");
    ok(await owner.patch(`/api/v1/buyers/${id}/assignment`).send({ assignedUserId: adaId }));
    expect(ok(await owner.get("/api/v1/daily-list")).rows.some((row: { buyer: { id: string } }) => row.buyer.id === id)).toBe(false);
    expect((await onList(id)).reason).toBe("new_buyer");
  });
});
