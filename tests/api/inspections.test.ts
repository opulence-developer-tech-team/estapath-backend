import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import TestAgent from "supertest/lib/agent";
import { Types } from "mongoose";
import { inviteSalesRep, newAgent, signUpVerified } from "../helpers/api";
import { requestContext } from "../../src/utils/requestContext";
import { Inspection } from "../../src/inspection/entity";
import { Buyer } from "../../src/buyer/entity";
import { BuyerStage } from "../../src/buyer/enum";
import { AuditEvent } from "../../src/auditEvent/entity";
import { AuditEntity } from "../../src/auditEvent/enum";
import { auditEventService } from "../../src/auditEvent/service";

// P3-S5 (Q37): inspections. Booking moves the buyer forward to Inspection
// scheduled, completing to Inspection completed (forward only, never out of
// a sale stage); each change is on the timeline and in the audit log in the
// same transaction. Reps work only their own buyers' inspections.

let owner: TestAgent;
let rep: TestAgent;
let otherRep: TestAgent;
let repId: string;
let otherRepId: string;
let orgId: string;
let outsider: TestAgent;
let estateId: string;
let archivedEstateId: string;
let otherEstateId: string;
let unitId: string;
let otherUnitId: string;

let phoneCounter = 3_000_000;
const nextPhone = () => `0803${String(++phoneCounter).padStart(7, "0")}`;
let nameCounter = 0;
const addBuyer = async (agent: TestAgent, body: Record<string, unknown> = {}) => {
  const res = await agent.post("/api/v1/buyers").send({ name: `Inspection Buyer ${++nameCounter}`, phone: nextPhone(), source: "referral", ...body });
  expect(res.status).toBe(201);
  return res.body.data.buyer as { id: string; stage: string };
};
const inDays = (days: number) => new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString();
const book = (agent: TestAgent, buyerId: string, body: Record<string, unknown> = {}) =>
  agent.post("/api/v1/inspections").send({ buyerId, estateId, type: "physical", scheduledAt: inDays(2), ...body });
const inOrg = <T>(fn: () => PromiseLike<T>) => requestContext.runInOrganization(new Types.ObjectId(orgId), async () => await fn());
const events = async (agent: TestAgent, buyerId: string) => (await agent.get(`/api/v1/buyers/${buyerId}/timeline`)).body.data.events as Record<string, unknown>[];

beforeAll(async () => {
  const account = await signUpVerified();
  owner = account.agent;
  orgId = account.organization.id;
  const first = await inviteSalesRep(owner);
  rep = first.agent;
  repId = first.user.id;
  const second = await inviteSalesRep(owner);
  otherRep = second.agent;
  otherRepId = second.user.id;
  outsider = (await signUpVerified()).agent;
  estateId = (await owner.post("/api/v1/estates").send({ name: "Palm Grove" })).body.data.estate.id;
  otherEstateId = (await owner.post("/api/v1/estates").send({ name: "Cedar Court" })).body.data.estate.id;
  archivedEstateId = (await owner.post("/api/v1/estates").send({ name: "Old Estate" })).body.data.estate.id;
  await owner.patch(`/api/v1/estates/${archivedEstateId}/archive`);
  const unit = { type: "plot", size: { value: 450, unit: "sqm" }, priceMinor: 1_200_000_000 };
  unitId = (await owner.post("/api/v1/units").send({ estateId, label: "A-1", ...unit })).body.data.unit.id;
  otherUnitId = (await owner.post("/api/v1/units").send({ estateId: otherEstateId, label: "B-1", ...unit })).body.data.unit.id;
});

afterEach(() => vi.restoreAllMocks());

describe("booking", () => {
  it("a rep books a site visit for their buyer: the buyer moves to Inspection scheduled, with timeline events and audit entries", async () => {
    const buyer = await addBuyer(rep, { stage: "qualified" });
    const scheduledAt = inDays(3);
    const res = await book(rep, buyer.id, { unitId, scheduledAt });
    expect(res.status).toBe(201);
    expect(res.body.data.inspection).toMatchObject({
      buyer: { id: buyer.id },
      estate: { id: estateId, name: "Palm Grove" },
      unit: { id: unitId, label: "A-1" },
      type: "physical",
      scheduledAt,
      timezone: "Africa/Lagos",
      status: "scheduled",
      handledBy: { id: repId },
    });
    expect(res.body.data.buyer.stage).toBe("inspection_scheduled");

    const timeline = await events(rep, buyer.id);
    expect(timeline.slice(0, 2).map((e) => e.eventType).sort()).toEqual(["inspection_scheduled", "stage_changed"]);
    const stageEvent = timeline.find((e) => e.eventType === "stage_changed");
    expect(stageEvent?.data).toMatchObject({ from: "qualified", to: "inspection_scheduled", via: "inspection" });
    const inspectionId = res.body.data.inspection.id;
    const audits = await inOrg(() => AuditEvent.find({ entity: AuditEntity.Inspection, entityId: new Types.ObjectId(inspectionId) }).lean());
    expect(audits.map((a) => a.action)).toEqual(["inspection.scheduled"]);
  });

  it("booking never moves a buyer back, or out of a sale stage; a lost buyer comes back", async () => {
    const negotiating = await addBuyer(rep, { stage: "negotiation" });
    expect((await book(rep, negotiating.id)).body.data.buyer.stage).toBe("negotiation");

    const lost = await addBuyer(rep);
    await rep.patch(`/api/v1/buyers/${lost.id}/stage`).send({ stage: "lost", lostReason: "price" });
    const back = (await book(rep, lost.id)).body.data.buyer;
    expect(back.stage).toBe("inspection_scheduled");
    expect(back.lostReason).toBeUndefined();

    const sold = await addBuyer(owner);
    await inOrg(() => Buyer.updateOne({ _id: sold.id }, { stage: BuyerStage.Purchased, hasSale: true }));
    expect((await book(owner, sold.id)).body.data.buyer.stage).toBe("purchased");
  });

  it("a rep handles their own inspections; an Owner/Admin may give one to any active member", async () => {
    const buyer = await addBuyer(rep);
    expect((await book(rep, buyer.id, { handledByUserId: otherRepId })).status).toBe(403);
    const byOwner = await book(owner, buyer.id, { handledByUserId: otherRepId });
    expect(byOwner.body.data.inspection.handledBy.id).toBe(otherRepId);
    // Left out: the buyer's rep.
    expect((await book(owner, buyer.id)).body.data.inspection.handledBy.id).toBe(repId);
    expect((await book(owner, buyer.id, { handledByUserId: new Types.ObjectId().toString() })).status).toBe(400);
  });

  it("checks the estate, unit, type and time", async () => {
    const buyer = await addBuyer(rep);
    const bad: Record<string, unknown>[] = [
      { estateId: archivedEstateId },
      { estateId: new Types.ObjectId().toString() },
      { unitId: otherUnitId },
      { type: "drive_by" },
      { scheduledAt: "tomorrow" },
      { scheduledAt: inDays(400) },
      { scheduledAt: inDays(-8) },
      { estateId: undefined },
      { status: "completed" },
    ];
    const failures: string[] = [];
    for (const body of bad) {
      const res = await book(rep, buyer.id, body);
      if (res.status !== 400) failures.push(`${JSON.stringify(body)} → ${res.status}`);
    }
    expect(failures).toEqual([]);
    expect(await inOrg(() => Inspection.countDocuments({ buyerId: buyer.id }))).toBe(0);
  });

  it("a booking, the stage move and their records succeed or fail together", async () => {
    const buyer = await addBuyer(rep);
    vi.spyOn(auditEventService, "record").mockRejectedValueOnce(new Error("audit write failed"));
    expect((await book(rep, buyer.id)).status).toBe(500);
    expect(await inOrg(() => Inspection.countDocuments({ buyerId: buyer.id }))).toBe(0);
    expect((await inOrg(() => Buyer.findById(buyer.id).lean()))?.stage).toBe("enquiry");
  });
});

describe("what happened", () => {
  it("completed with an outcome: Inspection completed, the follow-up becomes the next action", async () => {
    const buyer = await addBuyer(rep);
    const inspectionId = (await book(rep, buyer.id)).body.data.inspection.id;
    const followUp = inDays(5);
    const res = await rep.patch(`/api/v1/inspections/${inspectionId}/status`).send({
      status: "completed",
      outcome: { interestLevel: "high", objections: ["Road access", " Price "], notes: "Loved the corner plot", unitIdsOfInterest: [unitId], nextAction: "Send payment plan", nextActionAt: followUp },
    });
    expect(res.status).toBe(200);
    expect(res.body.data.inspection).toMatchObject({
      status: "completed",
      outcome: { interestLevel: "high", objections: ["Road access", "Price"], notes: "Loved the corner plot", unitIdsOfInterest: [unitId], nextAction: "Send payment plan", nextActionAt: followUp },
    });
    expect(res.body.data.buyer).toMatchObject({ stage: "inspection_completed", nextAction: "Send payment plan", nextActionAt: followUp });
    const timeline = await events(rep, buyer.id);
    expect(timeline.find((e) => e.eventType === "inspection_status_changed")?.data).toMatchObject({ status: "completed", interestLevel: "high" });
  });

  it("no-show and cancelled leave the stage; a cancellation needs a reason; only a completed inspection has an outcome", async () => {
    const buyer = await addBuyer(rep);
    const first = (await book(rep, buyer.id)).body.data.inspection.id;
    const second = (await book(rep, buyer.id)).body.data.inspection.id;
    expect((await rep.patch(`/api/v1/inspections/${first}/status`).send({ status: "cancelled" })).status).toBe(400);
    expect((await rep.patch(`/api/v1/inspections/${first}/status`).send({ status: "no_show", outcome: { notes: "x" } })).status).toBe(400);
    expect((await rep.patch(`/api/v1/inspections/${first}/status`).send({ status: "completed", cancelReason: "x" })).status).toBe(400);
    expect((await rep.patch(`/api/v1/inspections/${first}/status`).send({ status: "scheduled" })).status).toBe(400);
    const noShow = await rep.patch(`/api/v1/inspections/${first}/status`).send({ status: "no_show" });
    expect(noShow.body.data.buyer.stage).toBe("inspection_scheduled");
    const cancelled = await rep.patch(`/api/v1/inspections/${second}/status`).send({ status: "cancelled", cancelReason: "Buyer travelled" });
    expect(cancelled.body.data.inspection).toMatchObject({ status: "cancelled", cancelReason: "Buyer travelled" });
    // Once it has happened, it can't change again.
    expect((await rep.patch(`/api/v1/inspections/${first}/status`).send({ status: "completed" })).status).toBe(409);
    expect((await rep.patch(`/api/v1/inspections/${second}`).send({ estateId, type: "video", scheduledAt: inDays(4) })).status).toBe(409);
  });

  it("checks the outcome", async () => {
    const buyer = await addBuyer(rep);
    const inspectionId = (await book(rep, buyer.id)).body.data.inspection.id;
    const bad = [
      { interestLevel: "huge" },
      { objections: Array.from({ length: 11 }, (_, i) => `Concern ${i}`) },
      { objections: ["x".repeat(121)] },
      { notes: "x".repeat(2001) },
      { unitIdsOfInterest: [new Types.ObjectId().toString()] },
      { unitIdsOfInterest: [unitId, unitId] },
      { nextAction: "Call" },
      { nextActionAt: inDays(1) },
      { aiSuggestionId: new Types.ObjectId().toString() },
    ];
    for (const outcome of bad) {
      const res = await rep.patch(`/api/v1/inspections/${inspectionId}/status`).send({ status: "completed", outcome });
      expect(res.status, JSON.stringify(outcome).slice(0, 60)).toBe(400);
    }
    expect((await inOrg(() => Inspection.findById(inspectionId).lean()))?.status).toBe("scheduled");
  });

  // 5d (13 §8): units of interest must be in the inspection's own estate,
  // not only exist somewhere in the organisation.
  it("refuses a unit of interest from another estate", async () => {
    const buyer = await addBuyer(rep);
    const inspectionId = (await book(rep, buyer.id)).body.data.inspection.id;
    const res = await rep.patch(`/api/v1/inspections/${inspectionId}/status`).send({ status: "completed", outcome: { unitIdsOfInterest: [unitId, otherUnitId] } });
    expect(res.status).toBe(400);
    expect(res.body.description).toBe("Please choose units in this estate.");
    expect((await inOrg(() => Inspection.findById(inspectionId).lean()))?.status).toBe("scheduled");
  });

  it("rescheduling changes the time and type while it's still to come, on the timeline", async () => {
    const buyer = await addBuyer(rep);
    const inspectionId = (await book(rep, buyer.id)).body.data.inspection.id;
    const scheduledAt = inDays(6);
    const res = await rep.patch(`/api/v1/inspections/${inspectionId}`).send({ estateId: otherEstateId, type: "video", scheduledAt });
    expect(res.body.data.inspection).toMatchObject({ type: "video", scheduledAt, estate: { name: "Cedar Court" } });
    const timeline = await events(rep, buyer.id);
    expect(timeline[0]).toMatchObject({ eventType: "inspection_scheduled", data: { rescheduled: true, type: "video" } });
    const actions = (await inOrg(() => AuditEvent.find({ entityId: new Types.ObjectId(inspectionId) }).sort({ createdAt: 1, _id: 1 }).lean())).map((a) => a.action);
    expect(actions).toEqual(["inspection.scheduled", "inspection.rescheduled"]);
  });
});

describe("lists and access", () => {
  it("upcoming soonest first; a rep sees only their buyers' inspections; filters by buyer, status and dates", async () => {
    const mine = await addBuyer(rep);
    const theirs = await addBuyer(otherRep);
    const later = (await book(rep, mine.id, { scheduledAt: inDays(9) })).body.data.inspection.id;
    const sooner = (await book(rep, mine.id, { scheduledAt: inDays(8) })).body.data.inspection.id;
    const other = (await book(otherRep, theirs.id, { scheduledAt: inDays(8) })).body.data.inspection.id;

    const window = `from=${encodeURIComponent(inDays(7.5))}&to=${encodeURIComponent(inDays(9.5))}`;
    const repList = (await rep.get(`/api/v1/inspections?${window}`)).body.data.inspections.map((i: { id: string }) => i.id);
    expect(repList).toEqual([sooner, later]);
    const ownerList = (await owner.get(`/api/v1/inspections?${window}`)).body.data.inspections.map((i: { id: string }) => i.id);
    expect(ownerList).toEqual(expect.arrayContaining([sooner, later, other]));

    const byBuyer = (await rep.get(`/api/v1/inspections?buyerId=${mine.id}`)).body.data.inspections.map((i: { id: string }) => i.id);
    expect(byBuyer.slice(0, 2)).toEqual([later, sooner]);
    expect((await rep.get(`/api/v1/inspections?buyerId=${theirs.id}`)).status).toBe(404);
    expect((await rep.get(`/api/v1/inspections?status=completed&${window}`)).body.data.inspections).toEqual([]);
  });

  it("another rep and another organisation can't read, book, change or close an inspection", async () => {
    const buyer = await addBuyer(rep);
    const inspectionId = (await book(rep, buyer.id)).body.data.inspection.id;
    for (const agent of [otherRep, outsider]) {
      for (const res of [
        await agent.get(`/api/v1/inspections/${inspectionId}`),
        await book(agent, buyer.id),
        await agent.patch(`/api/v1/inspections/${inspectionId}`).send({ estateId, type: "video", scheduledAt: inDays(3) }),
        await agent.patch(`/api/v1/inspections/${inspectionId}/status`).send({ status: "cancelled", cancelReason: "x" }),
      ]) {
        expect(res.status).toBe(404);
      }
    }
    expect((await outsider.get("/api/v1/inspections")).body.data.inspections).toEqual([]);
    expect((await inOrg(() => Inspection.findById(inspectionId).lean()))?.status).toBe("scheduled");
  });

  it("text that looks like script comes back as plain text", async () => {
    const buyer = await addBuyer(rep);
    const inspectionId = (await book(rep, buyer.id)).body.data.inspection.id;
    const notes = "<img src=x onerror=alert(1)>";
    const res = await rep.patch(`/api/v1/inspections/${inspectionId}/status`).send({ status: "completed", outcome: { notes } });
    expect(res.body.data.inspection.outcome.notes).toBe(notes);
    expect(res.headers["content-type"]).toMatch(/application\/json/);
  });

  it("the activity log names the buyer of an inspection", async () => {
    const buyer = await addBuyer(rep, { name: "Named Inspection Buyer" });
    await book(rep, buyer.id);
    const res = await owner.get("/api/v1/audit-events?entity=inspection");
    const event = res.body.data.events.find((e: { details: { buyerId: string } }) => e.details.buyerId === buyer.id);
    expect(event.subjectName).toBe("Named Inspection Buyer");
  });

  it("refuses signed-out requests", async () => {
    expect((await newAgent().get("/api/v1/inspections")).status).toBe(401);
  });
});
