import { Types } from "mongoose";
import TestAgent from "supertest/lib/agent";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { AuditEvent } from "../../src/auditEvent/entity";
import { AuditAction } from "../../src/auditEvent/enum";
import { auditEventService } from "../../src/auditEvent/service";
import { Buyer } from "../../src/buyer/entity";
import { BuyerStage } from "../../src/buyer/enum";
import { Inspection } from "../../src/inspection/entity";
import { InspectionStatus } from "../../src/inspection/enum";
import { InspectionDay } from "../../src/inspectionDay/entity";
import { InspectionDayStatus } from "../../src/inspectionDay/enum";
import { IPublicDayPage, IPublicInspectionDay } from "../../src/inspectionDay/interface";
import { inspectionDayService } from "../../src/inspectionDay/service";
import { SystemEvent } from "../../src/timeline/entity";
import { SystemEventType } from "../../src/timeline/enum";
import { inviteSalesRep, newAgent, signedInPlatformAdmin, signUpVerified } from "../helpers/api";
import { asOrganization } from "../helpers/context";

// 17 §B4, corrections 8 to 12: on the day itself, over the API.
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY_MS = 24 * HOUR;
let owner: TestAgent;
let ada: TestAgent;
let bayo: TestAgent;
let outsider: TestAgent;
let organizationId: Types.ObjectId;
const people = {} as Record<"owner" | "ada" | "bayo", string>;
let estateId: string;

const inOrg = <T>(fn: () => PromiseLike<T>) => asOrganization(organizationId, fn);
const ok = (res: { status: number; body: any }, status = 201) => {
  expect(res.status, res.body.description).toBe(status);
  return res.body.data;
};
const said = (res: { status: number; body: any }) => [res.status, res.body.message, res.body.description];

let phone = 5_000_000;
const nextPhone = () => `0803${++phone}`;
const addBuyer = async (agent: TestAgent, name = "Gate Buyer", extra: Record<string, unknown> = {}) =>
  ok(await agent.post("/api/v1/buyers").send({ name: `${name} ${phone + 1}`, phone: nextPhone(), source: "referral", ...extra })).buyer.id as string;

// The day was yesterday, so that a tap hours ago is still on the day whatever
// the hour this test runs at. Its buyers were added two days before that.
const url = (day: string, rest = "") => `/api/v1/inspection-days/${day}${rest}`;
const makeDay = async (extra: Record<string, unknown> = {}) =>
  ok(await owner.post("/api/v1/inspection-days").send({ estateId, startsAt: new Date(Date.now() - DAY_MS).toISOString(), meetingPoint: "Main gate", inChargeUserId: people.ada, ...extra })).day as IPublicInspectionDay;
const put = async (day: string, ...buyerIds: string[]) => {
  ok(await owner.post(url(day, "/buyers")).send({ buyers: buyerIds.map((buyerId) => ({ buyerId })) }));
  await inOrg(() => Inspection.updateMany({ inspectionDayId: day, status: InspectionStatus.Scheduled }, { $set: { statusChangedAt: new Date(Date.now() - 3 * DAY_MS) } }));
};
const mark = (agent: TestAgent, day: string, buyerId: string, which = "came", seen = "scheduled", tappedAgoMs = 0) => agent.post(url(day, "/marks")).send({ buyerId, mark: which, seen, tappedAgoMs });
const undo = (agent: TestAgent, day: string, buyerId: string, seen = "completed") => agent.post(url(day, `/buyers/${buyerId}/undo`)).send({ seen });
const close = (agent: TestAgent, day: string, markRest = false) => agent.post(url(day, "/close")).send({ markRest });
const gate = (day: string, userId: string | null, agent = owner) => agent.patch(url(day, "/gate")).send({ userId });
const page = async (day: string, agent = owner) => ok(await agent.get(url(day)), 200) as IPublicDayPage;
const visitOf = async (day: string, buyerId: string) => (await inOrg(() => Inspection.findOne({ inspectionDayId: day, buyerId }).lean()))!;
const buyerOf = async (id: string) => (await inOrg(() => Buyer.findById(id).lean()))!;
const lines = (buyerId: string, extra: Record<string, unknown>) => inOrg(() => SystemEvent.countDocuments({ buyerId, eventType: SystemEventType.InspectionStatusChanged, ...extra }));
// The gate list was given that long ago.
const gateSince = (day: string, ms: number) => inOrg(() => InspectionDay.updateOne({ _id: day }, { $set: { "gates.$[].from": new Date(Date.now() - ms) } }));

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
}, 60_000);
afterEach(() => vi.restoreAllMocks());

describe("who may do what (correction 8)", () => {
  it("every route, for the person in charge, another rep, another company, nobody and support", async () => {
    const support = await signedInPlatformAdmin();
    const [day, buyer] = [await makeDay(), await addBuyer(bayo)];
    await put(day.id, buyer);
    // Ada is in charge; the buyer is Bayo's. In this order nothing changes
    // what the next one finds.
    const routes: [string, (agent: TestAgent) => PromiseLike<{ status: number }>, number[]][] = [
      ["who can mark everyone", (agent) => gate(day.id, people.ada, agent), [403, 403, 403, 401, 401]],
      ["open again", (agent) => agent.post(url(day.id, "/reopen")).send({}), [403, 403, 404, 401, 401]],
      ["mark", (agent) => mark(agent, day.id, buyer), [404, 201, 404, 401, 401]],
      ["undo", (agent) => undo(agent, day.id, buyer), [404, 201, 404, 401, 401]],
      ["whose number", (agent) => agent.post(url(day.id, "/arrivals/find")).send({ phone: "08039999999" }), [200, 200, 404, 401, 401]],
      ["arrive", (agent) => agent.post(url(day.id, "/arrivals")).send({ buyerId: buyer }), [404, 409, 404, 401, 401]],
      ["close", (agent) => (agent === ada ? bayo : agent).post(url(day.id, "/close")).send({ markRest: false }), [403, 403, 404, 401, 401]],
    ];
    for (const [name, ask, expected] of routes) {
      const found = [];
      for (const agent of [ada, bayo, outsider, newAgent(), support.agent]) found.push((await ask(agent)).status);
      if (name === "who can mark everyone") expected[2] = 404;
      expect(found, name).toEqual(expected);
    }
    // The person in charge may.
    ok(await close(ada, day.id));
  });

  it("the gate list is off by default, shows only what the gate needs, and ends when turned off or when the day closes", async () => {
    const day = await makeDay();
    const [hers, his] = [await addBuyer(ada, "Hers"), await addBuyer(bayo, "His")];
    await put(day.id, hers, his);
    // In charge, without the gate list: her own buyer only, and a count.
    const before = await page(day.id, ada);
    expect(before.can).toMatchObject({ canClose: true, canMarkAll: false, canChange: false });
    expect(before.buyers.map((row) => row.buyer.id)).toEqual([hers]);
    expect(before.othersNotMarked).toBe(1);
    expect((await mark(ada, day.id, his)).status).toBe(404);

    ok(await gate(day.id, people.ada), 200);
    const during = await page(day.id, ada);
    expect(during.can.canMarkAll).toBe(true);
    const row = during.buyers.find((one) => one.buyer.id === his)!;
    expect(row).toMatchObject({ isOwn: false, guests: 0, status: InspectionStatus.Scheduled });
    expect(Object.keys(row.buyer).sort()).toEqual(["id", "name", "phoneEnd"]);
    expect(row.buyer.phoneEnd).toMatch(/^\d{3}$/);
    expect(row.assignedTo).toBeUndefined();
    // The figures stay her own buyers'.
    expect(during.figures.bookedBefore).toBe(1);
    ok(await mark(ada, day.id, his));
    // It opens nothing else of his buyer.
    expect((await ada.get(`/api/v1/buyers/${his}`)).status).toBe(404);
    expect((await ada.patch(url(day.id, `/buyers/${his}`)).send({ guests: 2 })).status).toBe(404);
    expect((await page(day.id)).gate).toMatchObject({ id: people.ada });

    ok(await gate(day.id, null), 200);
    expect((await page(day.id, ada)).buyers.map((one) => one.buyer.id)).toEqual([hers]);
    expect((await undo(ada, day.id, his)).status).toBe(404);

    // One person at a time; closing ends it.
    ok(await gate(day.id, people.ada), 200);
    ok(await gate(day.id, people.bayo), 200);
    expect((await page(day.id, ada)).can.canMarkAll).toBe(false);
    expect((await page(day.id, bayo)).can.canMarkAll).toBe(true);
    ok(await close(owner, day.id));
    expect((await page(day.id, bayo)).can.canMarkAll).toBe(false);
    await inOrg(async () => {
      expect(await AuditEvent.countDocuments({ entityId: day.id, action: AuditAction.InspectionDayGateOn })).toBe(3);
      expect(await AuditEvent.countDocuments({ entityId: day.id, action: AuditAction.InspectionDayGateOff })).toBe(1);
    });
  });

  it("the gate list ends at the end of the following day, and moves with the day", async () => {
    const day = await makeDay({ startsAt: new Date(Date.now() + 3 * DAY_MS).toISOString() });
    ok(await gate(day.id, people.ada), 200);
    const endsAt = async () => (await inOrg(() => InspectionDay.findById(day.id).lean()))!.gates[0].endsAt.getTime();
    const first = await endsAt();
    // Midnight in Lagos, after the day that follows it.
    expect(new Date(first).toISOString()).toContain("T23:00:00.000Z");
    expect(first - new Date(day.startsAt).getTime()).toBeGreaterThan(DAY_MS);
    expect(first - new Date(day.startsAt).getTime()).toBeLessThanOrEqual(2 * DAY_MS);
    ok(await owner.patch(url(day.id)).send({ startsAt: new Date(Date.now() + 5 * DAY_MS).toISOString(), meetingPoint: "Main gate", inChargeUserId: people.ada, version: 1 }), 200);
    expect((await endsAt()) - first).toBe(2 * DAY_MS);
    const past = await makeDay({ startsAt: new Date(Date.now() - 4 * DAY_MS).toISOString() });
    expect((await gate(past.id, people.ada)).status).toBe(409);
  });
});

describe("one tap marks, and says who was first", () => {
  it("Came completes the visit with no outcome and moves the stage; the same mark twice is one; Didn't come moves nothing", async () => {
    const [day, came, missed] = [await makeDay(), await addBuyer(ada), await addBuyer(ada)];
    await put(day.id, came, missed);
    ok(await mark(ada, day.id, came));
    ok(await mark(ada, day.id, came));
    ok(await mark(ada, day.id, missed, "did_not_come"));
    const visit = await visitOf(day.id, came);
    expect(visit).toMatchObject({ status: InspectionStatus.Completed, mark: { byUserId: new Types.ObjectId(people.ada) } });
    expect(visit.outcome).toBeUndefined();
    expect(await lines(came, { "data.status": "completed" })).toBe(1);
    expect((await buyerOf(came)).stage).toBe(BuyerStage.InspectionCompleted);
    expect((await visitOf(day.id, missed)).status).toBe(InspectionStatus.NoShow);
    expect((await buyerOf(missed)).stage).toBe(BuyerStage.InspectionScheduled);
    expect((await page(day.id)).figures).toMatchObject({ came: 1, didNotCome: 1, notMarked: 0, withoutOutcome: 1 });
  });

  it("the opposite mark is asked about, with who and when, and changed only after they say so", async () => {
    const [day, buyer] = [await makeDay(), await addBuyer(ada, "Kola")];
    await put(day.id, buyer);
    ok(await mark(ada, day.id, buyer));
    const asked = await mark(owner, day.id, buyer, "did_not_come");
    expect(asked.status).toBe(409);
    expect(asked.body.message).toBe("marked_already");
    expect(asked.body.description).toMatch(/^.+ marked Kola \d+ as Came at \d\d:\d\d\. Change it\?$/);
    expect(asked.body.data).toMatchObject({ status: InspectionStatus.Completed });
    expect((await visitOf(day.id, buyer)).status).toBe(InspectionStatus.Completed);
    // Seen, and still meant: the stage goes back with it.
    ok(await mark(owner, day.id, buyer, "did_not_come", "completed"));
    expect((await visitOf(day.id, buyer)).status).toBe(InspectionStatus.NoShow);
    expect((await buyerOf(buyer)).stage).toBe(BuyerStage.InspectionScheduled);
    expect(await lines(buyer, { "data.corrected": true })).toBe(1);
  });

  it("two opposite marks at the same moment: one stands, the other is told", async () => {
    const [day, buyer] = [await makeDay(), await addBuyer(ada)];
    await put(day.id, buyer);
    const answers = await Promise.all([mark(ada, day.id, buyer), mark(owner, day.id, buyer, "did_not_come")]);
    expect(answers.map((answer) => answer.status).sort()).toEqual([201, 409]);
    expect(await lines(buyer, { "data.groupDayId": day.id })).toBe(1);
  });

  it("not before the day", async () => {
    const [day, buyer] = [await makeDay({ startsAt: new Date(Date.now() + 3 * DAY_MS).toISOString() }), await addBuyer(ada)];
    ok(await owner.post(url(day.id, "/buyers")).send({ buyers: [{ buyerId: buyer }] }));
    expect(said(await mark(ada, day.id, buyer))).toEqual([409, "mark_not_saved", "This group day hasn't come yet."]);
    expect([day.isMarking, (await makeDay()).isMarking]).toEqual([false, true]);
    expect((await close(owner, day.id)).body.description).toBe("This group day hasn't come yet.");
    expect((await owner.post(url(day.id, "/arrivals/find")).send({ phone: "08039999999" })).status).toBe(409);
  });
});

describe("undo (correction 12)", () => {
  it("a booked buyer goes back to Coming, and the stage back to where it was", async () => {
    const [day, buyer] = [await makeDay(), await addBuyer(ada)];
    await put(day.id, buyer);
    const before = await buyerOf(buyer);
    ok(await mark(ada, day.id, buyer));
    expect(ok(await undo(ada, day.id, buyer)).removed).toBe(false);
    const visit = await visitOf(day.id, buyer);
    expect(visit.status).toBe(InspectionStatus.Scheduled);
    expect(visit.mark).toBeUndefined();
    expect(await buyerOf(buyer)).toMatchObject({ stage: before.stage, stageChangedAt: before.stageChangedAt });
    expect(await lines(buyer, { "data.undone": true })).toBe(1);
    // It can be marked again.
    ok(await mark(ada, day.id, buyer, "did_not_come"));
  });

  it("the stage stays when something else has changed it since", async () => {
    const [day, buyer] = [await makeDay(), await addBuyer(ada)];
    await put(day.id, buyer);
    ok(await mark(ada, day.id, buyer));
    ok(await ada.patch(`/api/v1/buyers/${buyer}/stage`).send({ stage: "negotiation" }), 200);
    ok(await undo(ada, day.id, buyer));
    expect((await buyerOf(buyer)).stage).toBe(BuyerStage.Negotiation);
    expect((await visitOf(day.id, buyer)).status).toBe(InspectionStatus.Scheduled);
  });

  it("after a sale the mark changes and the stage never does", async () => {
    const [day, buyer] = [await makeDay(), await addBuyer(ada)];
    await put(day.id, buyer);
    ok(await mark(ada, day.id, buyer));
    await inOrg(() => Buyer.updateOne({ _id: buyer }, { $set: { stage: BuyerStage.PayingInstalments, stageChangedAt: new Date() } }));
    ok(await undo(ada, day.id, buyer));
    expect((await buyerOf(buyer)).stage).toBe(BuyerStage.PayingInstalments);
    expect((await visitOf(day.id, buyer)).status).toBe(InspectionStatus.Scheduled);
  });

  it("is refused once how it went has been written, with the reason; and once the day is closed", async () => {
    const [day, written, other] = [await makeDay(), await addBuyer(ada), await addBuyer(ada)];
    await put(day.id, written, other);
    const visit = await visitOf(day.id, written);
    ok(await ada.patch(`/api/v1/inspections/${visit._id}/status`).send({ status: "completed", outcome: { interestLevel: "high" } }), 200);
    const refused = "How it went has been written down, so this can't be undone.";
    expect((await undo(ada, day.id, written)).body.description).toBe(refused);
    expect((await mark(ada, day.id, written, "did_not_come", "completed")).body.description).toBe(refused);
    ok(await mark(ada, day.id, other));
    ok(await close(ada, day.id));
    expect((await undo(ada, day.id, other)).status).toBe(409);
  });
});

describe("a mark that arrives late (correction 10)", () => {
  it("tapped before the day was closed, and nobody has marked since: saved with the time of the tap, and says it was late", async () => {
    const [day, buyer] = [await makeDay(), await addBuyer(ada)];
    await put(day.id, buyer);
    ok(await close(ada, day.id));
    ok(await mark(ada, day.id, buyer, "came", "scheduled", 2 * HOUR));
    const { mark: made, statusChangedAt } = await visitOf(day.id, buyer);
    expect(made!.lateAt!.getTime() - made!.at.getTime()).toBe(2 * HOUR);
    expect(statusChangedAt).toEqual(made!.at);
    expect(await lines(buyer, { "data.late": true, "data.tappedAt": made!.at.toISOString() })).toBe(1);
  });

  it("a slow server doesn't make a tap later than it was: the time runs back from when the request arrived", async () => {
    const [day, before, after] = [await makeDay(), await addBuyer(ada), await addBuyer(ada)];
    await put(day.id, before, after);
    ok(await close(ada, day.id));
    const closedAt = (await inOrg(() => InspectionDay.findById(day.id).lean()))!.closedAt!.getTime();
    // A tap that long after the day was closed, sent now, and a day that takes 700 ms to read.
    const sent = async (buyer: string, afterClosing: number) => {
      await new Promise((resolve) => setTimeout(resolve, Math.max(0, closedAt + afterClosing - Date.now())));
      const load = inspectionDayService.load.bind(inspectionDayService);
      vi.spyOn(inspectionDayService, "load").mockImplementationOnce(async (...args) => {
        await new Promise((resolve) => setTimeout(resolve, 700));
        return load(...args);
      });
      return mark(ada, day.id, buyer, "came", "scheduled", Date.now() - closedAt - afterClosing);
    };
    ok(await sent(before, -300));
    expect((await visitOf(day.id, before)).mark!.at.getTime()).toBeLessThan(closedAt);
    expect(said(await sent(after, 100))).toEqual([409, "mark_not_saved", "The day was already closed when this was tapped."]);
  });

  it("refused, with the reason: tapped after closing, marked since, over 48 hours, before the day", async () => {
    const [day, open, closedOut] = [await makeDay({ startsAt: new Date(Date.now() - 4 * DAY_MS).toISOString() }), await addBuyer(ada), await addBuyer(ada)];
    await put(day.id, open, closedOut);
    await inOrg(() => Inspection.updateMany({ inspectionDayId: day.id }, { $set: { statusChangedAt: new Date(Date.now() - 6 * DAY_MS) } }));
    expect(said(await mark(ada, day.id, open, "came", "scheduled", 48 * HOUR + MINUTE))).toEqual([409, "mark_not_saved", "This was tapped more than 48 hours ago."]);
    expect(said(await mark(ada, day.id, open, "came", "scheduled", 6 * DAY_MS))).toEqual([409, "mark_not_saved", "This was tapped before the day."]);
    // The person in charge marks the rest "Didn't come" while the tap waits.
    ok(await close(owner, day.id, true));
    expect(said(await mark(ada, day.id, closedOut, "came", "scheduled", HOUR))).toEqual([409, "mark_not_saved", "Somebody else marked this buyer before this reached Estapath. Their mark stands."]);
    expect((await visitOf(day.id, closedOut)).status).toBe(InspectionStatus.NoShow);
    expect(said(await mark(ada, day.id, closedOut))).toEqual([409, "mark_not_saved", "The day was already closed when this was tapped."]);
    // The phone never sends a time, and a tap can't be in the future.
    expect((await mark(ada, day.id, open, "came", "scheduled", -1)).status).toBe(400);
    expect((await ada.post(url(day.id, "/marks")).send({ buyerId: open, mark: "came", seen: "scheduled", tappedAgoMs: 0, tappedAt: new Date() })).status).toBe(400);
  });

  it("the gate list: judged by who held it when they tapped, not when it arrives", async () => {
    const [day, first, second] = [await makeDay(), await addBuyer(bayo), await addBuyer(bayo)];
    await put(day.id, first, second);
    ok(await gate(day.id, people.ada), 200);
    await gateSince(day.id, 2 * HOUR);
    ok(await gate(day.id, null), 200);
    ok(await mark(ada, day.id, first, "came", "scheduled", HOUR));
    expect((await visitOf(day.id, first)).mark!.lateAt).toBeInstanceOf(Date);
    // Before she was given it, and after it ended.
    for (const ago of [3 * HOUR, 0]) expect(said(await mark(ada, day.id, second, "came", "scheduled", ago))).toEqual([409, "mark_not_saved", "You couldn't mark everyone when this was tapped."]);
    // Somebody who never held it finds nobody.
    const other = await addBuyer(ada);
    await put(day.id, other);
    expect((await mark(bayo, day.id, other, "came", "scheduled", HOUR)).status).toBe(404);
  });

  it("a tap that waited while the day stayed open keeps its time, and gives way to a later undo", async () => {
    const [day, buyer] = [await makeDay(), await addBuyer(ada)];
    await put(day.id, buyer);
    ok(await mark(ada, day.id, buyer, "came", "scheduled", 10 * MINUTE));
    expect((await visitOf(day.id, buyer)).mark!.lateAt).toBeUndefined();
    ok(await undo(owner, day.id, buyer));
    const waited = await mark(ada, day.id, buyer, "came", "scheduled", 5 * MINUTE);
    expect(waited.status).toBe(409);
    expect(waited.body.description).toMatch(/^Somebody undid the mark on .+ Change it\?$/);
  });
});

describe("someone else came (correction 11)", () => {
  const find = (agent: TestAgent, day: string, number: string) => agent.post(url(day, "/arrivals/find")).send({ phone: number });
  const arrive = (agent: TestAgent, day: string, body: Record<string, unknown>) => agent.post(url(day, "/arrivals")).send(body);
  const newcomer = (extra: Record<string, unknown> = {}) => ({ name: "Peju", phone: nextPhone(), source: "walk_in", ...extra });

  it("somebody new: a buyer of the rep who adds them, on the list and Came, never refused for a seat", async () => {
    const [day, booked] = [await makeDay({ seats: 1 }), await addBuyer(ada)];
    await put(day.id, booked);
    const person = newcomer({ source: "facebook", guests: 2 });
    expect(ok(await find(bayo, day.id, person.phone), 200)).toEqual({ found: "new" });
    const added = ok(await arrive(bayo, day.id, person));
    expect(added).toMatchObject({ isNew: true, seats: 1, seatsTaken: 4 });
    expect(await buyerOf(added.buyer.id)).toMatchObject({ source: "facebook", stage: BuyerStage.InspectionCompleted, assignedUserId: new Types.ObjectId(people.bayo) });
    expect(await visitOf(day.id, added.buyer.id)).toMatchObject({ status: InspectionStatus.Completed, arrivedUnbooked: true, guests: 2, isOnDay: true, handledByUserId: new Types.ObjectId(people.bayo) });
    // The answer to "how did they hear about us?" is never guessed.
    expect((await arrive(bayo, day.id, newcomer({ source: undefined }))).body.description).toBe("Please choose how they heard about you.");
    expect((await arrive(bayo, day.id, newcomer({ assignedUserId: people.ada }))).status).toBe(403);
  });

  it("an Owner/Admin chooses the rep, or none", async () => {
    const day = await makeDay();
    const given = ok(await arrive(owner, day.id, newcomer({ assignedUserId: people.ada })));
    const none = ok(await arrive(owner, day.id, newcomer({ assignedUserId: null })));
    expect(String((await buyerOf(given.buyer.id)).assignedUserId)).toBe(people.ada);
    expect((await buyerOf(none.buyer.id)).assignedUserId).toBeUndefined();
  });

  it("another rep's buyer: taken and by whom, never the name; with the gate list, one tap", async () => {
    const [day, his] = [await makeDay(), await addBuyer(bayo, "Secret Name")];
    const number = (await buyerOf(his)).phoneE164!;
    const answer = await find(ada, day.id, number);
    expect(ok(answer, 200)).toEqual({ found: "taken", assignedTo: expect.any(String) });
    expect(JSON.stringify(answer.body)).not.toContain("Secret Name");
    expect((await arrive(ada, day.id, { buyerId: his })).status).toBe(404);
    const again = await arrive(ada, day.id, newcomer({ phone: number }));
    expect([again.status, again.body.message]).toEqual([409, "duplicate_phone"]);
    expect(JSON.stringify(again.body)).not.toContain("Secret Name");

    ok(await gate(day.id, people.ada), 200);
    expect(ok(await find(ada, day.id, number), 200)).toMatchObject({ found: "known", buyer: { id: his } });
    ok(await arrive(ada, day.id, { buyerId: his }));
    // Still Bayo's buyer, and Bayo's visit in the figures.
    expect(String((await visitOf(day.id, his)).handledByUserId)).toBe(people.bayo);
    expect(ok(await find(ada, day.id, number), 200).found).toBe("on_the_list");
    expect(said(await arrive(ada, day.id, { buyerId: his }))).toEqual([409, "on_the_list", "This buyer is on the list already. Mark them there."]);
  });

  it("undone: off the day and out of every count, their seats free, the new buyer kept; and they can come back", async () => {
    const day = await makeDay();
    const { buyer } = ok(await arrive(ada, day.id, newcomer({ guests: 1 })));
    const undone = await undo(ada, day.id, buyer.id);
    expect(ok(undone)).toMatchObject({ removed: true, seatsTaken: 0 });
    expect(undone.body.description).toBe("Taken off the day. The buyer stays in your list of buyers.");
    expect((await buyerOf(buyer.id)).stage).toBe(BuyerStage.Enquiry);
    expect((await page(day.id)).buyers).toEqual([]);
    expect(await inOrg(() => Inspection.countDocuments({ buyerId: buyer.id }))).toBe(0);
    ok(await arrive(ada, day.id, { buyerId: buyer.id }));
    expect((await page(day.id)).day.seatsTaken).toBe(1);
  });

  it("the same number typed by two people at once makes one buyer; a write that fails halfway makes none", async () => {
    const day = await makeDay();
    const person = newcomer();
    const both = await Promise.all([arrive(ada, day.id, person), arrive(bayo, day.id, person)]);
    expect(both.map((answer) => answer.status).sort()).toEqual([201, 409]);
    expect((await page(day.id)).day.seatsTaken).toBe(1);

    const failing = newcomer();
    vi.spyOn(auditEventService, "record").mockRejectedValue(new Error("halfway"));
    expect((await arrive(ada, day.id, failing)).status).toBe(500);
    vi.restoreAllMocks();
    expect(ok(await find(ada, day.id, failing.phone), 200).found).toBe("new");
    expect((await page(day.id)).day.seatsTaken).toBe(1);
  });
});

describe("closing the day (correction 9)", () => {
  it("in charge without the gate list: only their own become Didn't come; the others are left, as a count without names", async () => {
    const [day, hers, his, also] = [await makeDay(), await addBuyer(ada, "Hers"), await addBuyer(bayo, "His"), await addBuyer(bayo, "Also")];
    await put(day.id, hers, his, also);
    const answer = await close(ada, day.id, true);
    expect(ok(answer)).toMatchObject({ marked: 1, left: 2, day: { status: InspectionDayStatus.Closed } });
    expect(JSON.stringify(answer.body)).not.toMatch(/His|Also/);
    expect((await visitOf(day.id, hers)).status).toBe(InspectionStatus.NoShow);
    for (const left of [his, also]) expect((await visitOf(day.id, left)).status).toBe(InspectionStatus.Scheduled);
    // A list sent by the screen is refused: whose they are is read here.
    expect((await ada.post(url(day.id, "/close")).send({ markRest: true, buyerIds: [his] })).status).toBe(400);
  });

  it("with the gate list, or as Owner/Admin, everyone; or nobody, when they are left for their reps", async () => {
    const [first, second, third] = [await makeDay(), await makeDay(), await makeDay()];
    const buyers = [await addBuyer(ada), await addBuyer(bayo)];
    for (const day of [first, second, third]) await put(day.id, ...[await addBuyer(ada), await addBuyer(bayo)]);
    ok(await gate(first.id, people.ada), 200);
    expect(ok(await close(ada, first.id, true))).toMatchObject({ marked: 2, left: 0 });
    expect(ok(await close(owner, second.id, true))).toMatchObject({ marked: 2, left: 0 });
    expect(ok(await close(owner, third.id))).toMatchObject({ marked: 0, left: 2 });
    expect(buyers).toHaveLength(2);
  });

  it("an Owner/Admin opens it again, and it can be marked as before", async () => {
    const [day, buyer] = [await makeDay(), await addBuyer(ada)];
    await put(day.id, buyer);
    ok(await close(ada, day.id, true));
    expect((await page(day.id)).can.canReopen).toBe(true);
    expect(ok(await owner.post(url(day.id, "/reopen")).send({})).day.status).toBe(InspectionDayStatus.Open);
    ok(await undo(ada, day.id, buyer, "no_show"));
    ok(await mark(ada, day.id, buyer));
    const actions = await inOrg(() => AuditEvent.find({ entityId: day.id }).distinct("action"));
    expect(actions).toEqual(expect.arrayContaining([AuditAction.InspectionDayClosed, AuditAction.InspectionDayReopened]));
  });
});
