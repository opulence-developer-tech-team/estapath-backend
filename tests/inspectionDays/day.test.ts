import crypto from "node:crypto";
import { Types } from "mongoose";
import TestAgent from "supertest/lib/agent";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { AuditEvent } from "../../src/auditEvent/entity";
import { auditEventService } from "../../src/auditEvent/service";
import { AuditAction } from "../../src/auditEvent/enum";
import { Buyer } from "../../src/buyer/entity";
import { BuyerStage } from "../../src/buyer/enum";
import { Inspection } from "../../src/inspection/entity";
import { InspectionStatus } from "../../src/inspection/enum";
import { InspectionDay } from "../../src/inspectionDay/entity";
import { AddResult, InspectionDayStatus } from "../../src/inspectionDay/enum";
import { IAddedBuyer, IPublicDayPage, IPublicInspectionDay } from "../../src/inspectionDay/interface";
import { SystemEvent } from "../../src/timeline/entity";
import { SystemEventType } from "../../src/timeline/enum";
import { inviteSalesRep, newAgent, signedInPlatformAdmin, signUpVerified } from "../helpers/api";
import { asOrganization } from "../helpers/context";

// 17 Part B: a day, who is on it, and its seats, over the API.
const DAY_MS = 86_400_000;
let owner: TestAgent;
let ada: TestAgent;
let bayo: TestAgent;
let outsider: TestAgent;
let organizationId: Types.ObjectId;
const people = {} as Record<"owner" | "ada" | "bayo", string>;
let estateId: string;
let otherEstateId: string;

const inOrg = <T>(fn: () => PromiseLike<T>) => asOrganization(organizationId, fn);
const inDays = (days: number) => new Date(Math.round(Date.now() / 1000) * 1000 + days * DAY_MS).toISOString();
const ok = (res: { status: number; body: any }, status = 201) => {
  expect(res.status, res.body.description).toBe(status);
  return res.body.data;
};

let phone = 4_000_000;
const addBuyer = async (agent: TestAgent, name = "Day Buyer", extra: Record<string, unknown> = {}) =>
  ok(await agent.post("/api/v1/buyers").send({ name: `${name} ${++phone}`, phone: `0803${phone}`, source: "referral", ...extra })).buyer.id as string;
const fields = (extra: Record<string, unknown> = {}) => ({ startsAt: inDays(5), meetingPoint: "Main gate, Palm Grove", inChargeUserId: people.ada, ...extra });
const makeDay = async (extra: Record<string, unknown> = {}) => ok(await owner.post("/api/v1/inspection-days").send({ estateId, ...fields(extra) })).day as IPublicInspectionDay;
const add = (agent: TestAgent, day: string, buyers: (string | Record<string, unknown>)[]) =>
  agent.post(`/api/v1/inspection-days/${day}/buyers`).send({ buyers: buyers.map((row) => (typeof row === "string" ? { buyerId: row } : row)) });
const answers = async (agent: TestAgent, day: string, buyers: (string | Record<string, unknown>)[]) => (ok(await add(agent, day, buyers)).answers as IAddedBuyer[]).map((row) => row.result);
const page = async (day: string, agent = owner) => ok(await agent.get(`/api/v1/inspection-days/${day}`), 200) as IPublicDayPage;
const book = async (buyerId: string, days: number, extra: Record<string, unknown> = {}, agent = owner) => ok(await agent.post("/api/v1/inspections").send({ buyerId, estateId, type: "physical", scheduledAt: inDays(days), ...extra })).inspection.id as string;
const stageOf = (id: string) => inOrg(async () => (await Buyer.findById(id).lean())!.stage);

beforeAll(async () => {
  const account = await signUpVerified();
  owner = account.agent;
  organizationId = new Types.ObjectId(account.organization.id);
  people.owner = account.user.id;
  const [a, b] = [await inviteSalesRep(owner), await inviteSalesRep(owner)];
  [ada, bayo] = [a.agent, b.agent];
  [people.ada, people.bayo] = [a.user.id, b.user.id];
  outsider = (await signUpVerified()).agent;
  estateId = ok(await owner.post("/api/v1/estates").send({ name: "Palm Grove", location: { city: "Lagos" } })).estate.id;
  otherEstateId = ok(await owner.post("/api/v1/estates").send({ name: "Lakeside", location: { city: "Lagos" } })).estate.id;
}, 60_000);
afterEach(() => vi.restoreAllMocks());

describe("making and changing a day (corrections 8 and 13)", () => {
  it("is for an Owner/Admin: a rep, the person in charge, another company, support and nobody are refused, on every route", async () => {
    const support = await signedInPlatformAdmin();
    const day = await makeDay();
    const buyer = await addBuyer(ada);
    ok(await add(ada, day.id, [buyer]));
    // Ada is in charge of the day: that gives no right to change it.
    const routes: [string, (agent: TestAgent) => PromiseLike<{ status: number }>, number[]][] = [
      ["make", (agent) => agent.post("/api/v1/inspection-days").send({ estateId, ...fields() }), [403, 403, 403, 401, 401]],
      ["change", (agent) => agent.patch(`/api/v1/inspection-days/${day.id}`).send({ ...fields(), version: 1 }), [403, 403, 403, 401, 401]],
      ["cancel", (agent) => agent.post(`/api/v1/inspection-days/${day.id}/cancel`).send({ reason: "Rain" }), [403, 403, 403, 401, 401]],
      ["read", (agent) => agent.get(`/api/v1/inspection-days/${day.id}`), [200, 200, 404, 401, 401]],
      ["list", (agent) => agent.get("/api/v1/inspection-days"), [200, 200, 200, 401, 401]],
      ["how many with them", (agent) => agent.patch(`/api/v1/inspection-days/${day.id}/buyers/${buyer}`).send({ guests: 1 }), [200, 404, 404, 401, 401]],
      ["take off", (agent) => agent.post(`/api/v1/inspection-days/${day.id}/buyers/${buyer}/take-off`).send({}), [201, 404, 404, 401, 401]],
    ];
    const outsiderOwner = outsider;
    for (const [name, ask, expected] of routes) {
      const found = [];
      for (const agent of [ada, bayo, outsiderOwner, newAgent(), support.agent]) found.push((await ask(agent)).status);
      // The other company's Owner may make days, but not with our estate, and finds none of ours.
      const theirs: Record<string, number> = { make: 400, change: 404, cancel: 404 };
      expect(found, name).toEqual(expected.map((status, index) => (index === 2 ? theirs[name] ?? status : status)));
    }
    expect(ok(await outsider.get("/api/v1/inspection-days"), 200).days).toEqual([]);
  });

  it("refuses what isn't a day: no meeting point, a year away, long past, an archived estate, somebody who left, no key", async () => {
    const post = (extra: Record<string, unknown>) => owner.post("/api/v1/inspection-days").send({ estateId, ...fields(extra) });
    expect((await post({ meetingPoint: " " })).body.description).toBe("Please say where buyers should meet.");
    expect((await post({ startsAt: inDays(400) })).body.description).toBe("A group day can be at most a year ahead.");
    expect((await post({ startsAt: inDays(-8) })).body.description).toBe("A group day more than a week ago can't be added.");
    expect((await post({ seats: 0 })).status).toBe(400);
    expect((await post({ inChargeUserId: String(new Types.ObjectId()) })).body.description).toBe("Please choose an active member of your team.");
    expect((await post({}).set("Idempotency-Key", "")).status).toBe(400);
    const archived = ok(await owner.post("/api/v1/estates").send({ name: "Old Place", location: { city: "Lagos" } })).estate.id;
    ok(await owner.patch(`/api/v1/estates/${archived}/archive`).send({}), 200);
    expect((await post({ estateId: archived })).body.description).toBe("Please choose an active estate.");
    // A day that has happened can be written down for a week.
    expect((await post({ startsAt: inDays(-6) })).body.data.day.stillToClose).toBe(true);
  });

  it("a new time moves every visit; two people changing it: the second looks again", async () => {
    const day = await makeDay({ seats: 9 });
    const [first, second] = [await addBuyer(ada), await addBuyer(bayo)];
    await add(owner, day.id, [first, { buyerId: second, guests: 2 }]);
    const startsAt = inDays(8);
    const changed = ok(await owner.patch(`/api/v1/inspection-days/${day.id}`).send({ ...fields({ startsAt, seats: 9 }), version: day.version }), 200).day as IPublicInspectionDay;
    expect(changed).toMatchObject({ startsAt, version: 2, seatsTaken: 4 });
    await inOrg(async () => {
      const visits = await Inspection.find({ inspectionDayId: day.id }).lean();
      expect(visits.map((visit) => visit.scheduledAt.toISOString())).toEqual([startsAt, startsAt]);
      expect(await SystemEvent.countDocuments({ eventType: SystemEventType.InspectionScheduled, "data.groupDayId": day.id, "data.rescheduled": true })).toBe(2);
      expect((await InspectionDay.findById(day.id).lean())!.changedAt).toBeInstanceOf(Date);
    });
    const late = await owner.patch(`/api/v1/inspection-days/${day.id}`).send({ ...fields({ startsAt, seats: 9 }), version: day.version });
    expect([late.status, late.body.description]).toEqual([409, "This group day was changed a moment ago. Look at it again, then make your change."]);
    const fewer = await owner.patch(`/api/v1/inspection-days/${day.id}`).send({ ...fields({ startsAt, seats: 3 }), version: 2 });
    expect([fewer.status, fewer.body.description]).toEqual([400, "4 seats are taken already, so there can't be fewer."]);
    // Seats alone tell nobody anything new.
    const before = await inOrg(() => InspectionDay.findById(day.id).lean());
    ok(await owner.patch(`/api/v1/inspection-days/${day.id}`).send({ ...fields({ startsAt, seats: 12 }), version: 2 }), 200);
    expect((await inOrg(() => InspectionDay.findById(day.id).lean()))!.changedAt).toEqual(before!.changedAt);
  });

  it("cancelling it cancels every visit with the reason, frees nobody's stage, and it can't be added to again", async () => {
    const day = await makeDay();
    const buyer = await addBuyer(ada);
    await add(ada, day.id, [buyer]);
    const off = ok(await owner.post(`/api/v1/inspection-days/${day.id}/cancel`).send({ reason: "Heavy rain" })).day;
    expect(off).toMatchObject({ status: InspectionDayStatus.Cancelled, cancelReason: "Heavy rain", seatsTaken: 0 });
    const [visit] = await inOrg(() => Inspection.find({ inspectionDayId: day.id }).lean());
    expect(visit).toMatchObject({ status: InspectionStatus.Cancelled, cancelReason: "Heavy rain", isOnDay: true });
    expect(await stageOf(buyer)).toBe(BuyerStage.InspectionScheduled);
    expect((await add(ada, day.id, [await addBuyer(ada)])).status).toBe(409);
  });

  it("a day is never deleted", async () => {
    const day = await makeDay();
    await expect(inOrg(() => InspectionDay.deleteOne({ _id: day.id }))).rejects.toThrow("A group day is cancelled, never deleted.");
  });
});

describe("who is coming (§B2)", () => {
  it("each buyer has their own answer, those who can be added are added together, and the same key answers the same", async () => {
    const day = await makeDay({ seats: 4 });
    const [plain, already, visiting, theirs, big] = [await addBuyer(ada), await addBuyer(ada), await addBuyer(ada), await addBuyer(bayo), await addBuyer(ada)];
    await add(ada, day.id, [already]);
    const visitId = await book(visiting, 6, {}, ada);
    const body = { buyers: [{ buyerId: plain, guests: 1 }, { buyerId: already }, { buyerId: visiting }, { buyerId: theirs }, { buyerId: big, guests: 5 }] };
    const key = crypto.randomUUID();
    const send = () => ada.post(`/api/v1/inspection-days/${day.id}/buyers`).set("Idempotency-Key", key).send(body);
    const first = await send();
    expect(ok(first)).toMatchObject({ seats: 4, seatsTaken: 3 });
    const results = first.body.data.answers as IAddedBuyer[];
    expect(results.map((row) => row.result)).toEqual([AddResult.Added, AddResult.AlreadyOn, AddResult.HasVisit, AddResult.NotYours, AddResult.NoSeat]);
    expect(results[2].visitAt).toBeTruthy();
    expect((await send()).body).toEqual(first.body);
    expect((await page(day.id)).buyers).toHaveLength(2);

    // The visit they had is moved to the day: still one visit.
    expect(await answers(ada, day.id, [{ buyerId: visiting, earlierVisit: "move" }])).toEqual([AddResult.Moved]);
    const visits = await inOrg(() => Inspection.find({ buyerId: visiting }).lean());
    expect(visits).toHaveLength(1);
    expect(visits[0]).toMatchObject({ _id: new Types.ObjectId(visitId), isOnDay: true, scheduledAt: new Date(day.startsAt) });
    expect((await page(day.id)).day.seatsTaken).toBe(4);
  });

  it("keeping both leaves the earlier visit as it was; a visit at another estate or a video tour isn't asked about", async () => {
    const day = await makeDay();
    const [both, elsewhere] = [await addBuyer(ada), await addBuyer(ada)];
    await book(both, 6, {}, ada);
    await book(elsewhere, 6, { estateId: otherEstateId }, ada);
    await book(elsewhere, 6, { type: "video" }, ada);
    expect(await answers(ada, day.id, [{ buyerId: both, earlierVisit: "keep_both" }, elsewhere])).toEqual([AddResult.Added, AddResult.Added]);
    expect(await inOrg(() => Inspection.countDocuments({ buyerId: both, status: InspectionStatus.Scheduled }))).toBe(2);
  });

  it("moved from another group day, their seats there are free", async () => {
    const [from, to] = [await makeDay({ seats: 5 }), await makeDay({ startsAt: inDays(6) })];
    const buyer = await addBuyer(ada);
    await add(ada, from.id, [{ buyerId: buyer, guests: 2 }]);
    expect(await answers(ada, to.id, [{ buyerId: buyer, guests: 1, earlierVisit: "move" }])).toEqual([AddResult.Moved]);
    expect([(await page(from.id)).day.seatsTaken, (await page(to.id)).day.seatsTaken]).toEqual([0, 2]);
  });

  it("moves each buyer's stage forward once, never out of a later one, and says so on the timeline", async () => {
    const day = await makeDay();
    const [fresh, further] = [await addBuyer(ada), await addBuyer(ada, "Further", { stage: "negotiation" })];
    await add(ada, day.id, [fresh, further]);
    expect([await stageOf(fresh), await stageOf(further)]).toEqual([BuyerStage.InspectionScheduled, BuyerStage.Negotiation]);
    const kinds = (id: string) => inOrg(async () => (await SystemEvent.find({ buyerId: id, eventType: { $in: [SystemEventType.StageChanged, SystemEventType.InspectionScheduled] } }).lean()).map((event) => event.eventType).sort());
    expect(await kinds(fresh)).toEqual([SystemEventType.InspectionScheduled, SystemEventType.StageChanged]);
    expect(await kinds(further)).toEqual([SystemEventType.InspectionScheduled]);
    const [visit] = await inOrg(() => Inspection.find({ buyerId: fresh }).lean());
    // Their rep's visit, not the person in charge's.
    expect(String(visit.handledByUserId)).toBe(people.ada);
  });

  it("two reps at the same moment, one seat left: one gets it, and nobody sits twice", async () => {
    for (let round = 0; round < 3; round++) {
      const day = await makeDay({ seats: 1 });
      const [one, two] = [await addBuyer(ada), await addBuyer(bayo)];
      const both = await Promise.all([answers(ada, day.id, [one]), answers(bayo, day.id, [two])]);
      expect(both.flat().sort()).toEqual([AddResult.Added, AddResult.NoSeat]);
      const now = await page(day.id);
      expect([now.day.seatsTaken, now.buyers.length]).toEqual([1, 1]);
    }
  });

  it("a write that fails halfway adds nobody, takes no seat and moves no stage", async () => {
    const day = await makeDay({ seats: 9 });
    const buyers = [await addBuyer(ada), await addBuyer(ada)];
    vi.spyOn(auditEventService, "recordMany").mockImplementation(async () => {
      throw new Error("The write failed halfway.");
    });
    expect((await add(ada, day.id, buyers)).status).toBe(500);
    vi.restoreAllMocks();
    expect(await inOrg(() => Inspection.countDocuments({ inspectionDayId: day.id }))).toBe(0);
    expect((await page(day.id)).day.seatsTaken).toBe(0);
    expect([await stageOf(buyers[0]), await stageOf(buyers[1])]).toEqual([BuyerStage.Enquiry, BuyerStage.Enquiry]);
  });

  it("more people with a buyer need a seat; taking a buyer off gives theirs back, and they can come back", async () => {
    const day = await makeDay({ seats: 3 });
    const buyer = await addBuyer(ada);
    await add(ada, day.id, [buyer]);
    const guests = (count: number) => ada.patch(`/api/v1/inspection-days/${day.id}/buyers/${buyer}`).send({ guests: count });
    expect(ok(await guests(2), 200)).toEqual({ seats: 3, seatsTaken: 3 });
    const full = await guests(3);
    expect([full.status, full.body.message, full.body.description]).toEqual([409, "no_seat", "Full: 3 of 3."]);
    expect(ok(await guests(1), 200).seatsTaken).toBe(2);
    expect(ok(await ada.post(`/api/v1/inspection-days/${day.id}/buyers/${buyer}/take-off`).send({ reason: "Travelling" })).seatsTaken).toBe(0);
    expect((await page(day.id)).buyers).toMatchObject([{ status: InspectionStatus.Cancelled, isOnDay: false }]);
    expect(await answers(ada, day.id, [buyer])).toEqual([AddResult.Added]);
    // One line for the buyer: the visit that stands.
    expect((await page(day.id)).buyers).toMatchObject([{ status: InspectionStatus.Scheduled, isOnDay: true }]);
  });

  it("at most 50 at a time, nobody twice in one list, and 200 on a day", async () => {
    const day = await makeDay();
    const many = Array.from({ length: 51 }, () => String(new Types.ObjectId()));
    expect((await add(ada, day.id, many)).body.description).toBe("Add at most 50 buyers at a time.");
    expect((await add(ada, day.id, [many[0], many[0]])).body.description).toBe("The same buyer is on this list twice.");
    await inOrg(async () => {
      const now = new Date();
      const row = { estateId, type: "physical", scheduledAt: new Date(day.startsAt), timezone: "Africa/Lagos", status: "scheduled", statusChangedAt: now, createdBy: people.owner, inspectionDayId: day.id, isOnDay: true, onDaySince: now, guests: 0 };
      await Inspection.insertMany(Array.from({ length: 200 }, () => ({ ...row, buyerId: new Types.ObjectId() })));
    });
    expect((await add(ada, day.id, [await addBuyer(ada)])).body.description).toBe("A group day can have at most 200 buyers. Make a second day for the others.");
  });
});

describe("a visit on a day, from the buyer's own page (§B5)", () => {
  const visitOn = async (day: string, buyer: string) => (await inOrg(() => Inspection.findOne({ inspectionDayId: day, buyerId: buyer }).lean()))!;

  it("moving it is warned about first, then the buyer leaves the day and their seats are free", async () => {
    const day = await makeDay({ seats: 5 });
    const buyer = await addBuyer(ada);
    await add(ada, day.id, [{ buyerId: buyer, guests: 1 }]);
    const { _id } = await visitOn(day.id, buyer);
    const move = (extra: Record<string, unknown> = {}) => ada.patch(`/api/v1/inspections/${_id}`).send({ estateId, type: "physical", scheduledAt: inDays(7), ...extra });
    const warned = await move();
    expect([warned.status, warned.body.message]).toEqual([409, "on_group_day"]);
    expect((await page(day.id)).day.seatsTaken).toBe(2);
    expect(ok(await move({ leaveDay: true }), 200).inspection.day).toBeUndefined();
    expect(await page(day.id)).toMatchObject({ day: { seatsTaken: 0 }, buyers: [] });
  });

  it("cancelled there, the buyer is off the day; didn't come there, they are marked on it", async () => {
    const day = await makeDay({ seats: 5 });
    const [off, absent] = [await addBuyer(ada), await addBuyer(ada)];
    await add(ada, day.id, [off, absent]);
    const status = async (buyer: string, body: Record<string, unknown>) => ada.patch(`/api/v1/inspections/${(await visitOn(day.id, buyer))._id}/status`).send(body);
    ok(await status(off, { status: "cancelled", cancelReason: "Ill" }), 200);
    ok(await status(absent, { status: "no_show" }), 200);
    const now = await page(day.id);
    expect(now.day.seatsTaken).toBe(1);
    expect(now.buyers.map((row) => [row.buyer.id, row.status, row.isOnDay]).sort()).toEqual([[off, "cancelled", false], [absent, "no_show", true]].sort());
    expect((await visitOn(day.id, absent)).mark).toMatchObject({ byUserId: new Types.ObjectId(people.ada) });
    // A day with somebody marked can't be moved or called off.
    expect((await owner.patch(`/api/v1/inspection-days/${day.id}`).send({ ...fields({ startsAt: inDays(9), seats: 5 }), version: 1 })).status).toBe(409);
    expect((await owner.post(`/api/v1/inspection-days/${day.id}/cancel`).send({ reason: "Rain" })).status).toBe(409);
  });
});

describe("what each person reads (§B3)", () => {
  it("a rep sees their own buyers and the seats taken, and nothing of the others", async () => {
    const day = await makeDay({ seats: 9 });
    const [mine, theirs] = [await addBuyer(ada, "Mine"), await addBuyer(bayo, "Hidden")];
    await add(owner, day.id, [mine, { buyerId: theirs, guests: 3 }]);
    const forAda = await page(day.id, ada);
    expect(forAda.buyers.map((row) => row.buyer.id)).toEqual([mine]);
    expect(forAda.day.seatsTaken).toBe(5);
    expect(JSON.stringify(forAda)).not.toContain("Hidden");
    expect((await page(day.id)).buyers).toHaveLength(2);
    expect([forAda.can, (await page(day.id, bayo)).can, (await page(day.id)).can]).toEqual([
      { canChange: false, canClose: true, canMarkAll: false, canReopen: false },
      { canChange: false, canClose: false, canMarkAll: false, canReopen: false },
      { canChange: true, canClose: true, canMarkAll: true, canReopen: false },
    ]);
  });

  it("the inspections list leaves the day's visits to the day's own line; the buyer's page has them, with the day", async () => {
    const day = await makeDay();
    const buyer = await addBuyer(ada);
    await add(ada, day.id, [{ buyerId: buyer, guests: 2 }]);
    const list = ok(await owner.get("/api/v1/inspections"), 200).inspections as { buyer: { id: string } }[];
    expect(list.map((row) => row.buyer.id)).not.toContain(buyer);
    expect(ok(await ada.get(`/api/v1/inspections?buyerId=${buyer}`), 200).inspections).toMatchObject([{ day: { id: day.id, guests: 2 } }]);
    const { days } = ok(await owner.get(`/api/v1/inspection-days?estateId=${estateId}`), 200) as { days: IPublicInspectionDay[] };
    expect(days.map((row) => row.id)).toContain(day.id);
    const open = days.filter((row) => row.status === InspectionDayStatus.Open).map((row) => row.startsAt);
    expect(open).toEqual([...open].sort());
    expect(ok(await owner.get(`/api/v1/inspection-days?estateId=${otherEstateId}`), 200).days).toEqual([]);
  });

  it("every change of a day is in the activity log", async () => {
    const day = await makeDay();
    ok(await owner.patch(`/api/v1/inspection-days/${day.id}`).send({ ...fields({ meetingPoint: "Second gate" }), version: 1 }), 200);
    ok(await owner.post(`/api/v1/inspection-days/${day.id}/cancel`).send({ reason: "Rain" }));
    const actions = await inOrg(async () => (await AuditEvent.find({ entityId: day.id }).sort({ createdAt: 1 }).lean()).map((event) => event.action));
    expect(actions).toEqual([AuditAction.InspectionDayMade, AuditAction.InspectionDayChanged, AuditAction.InspectionDayCancelled]);
  });
});
