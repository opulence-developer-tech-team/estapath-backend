import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import TestAgent from "supertest/lib/agent";
import { Types } from "mongoose";
import { inviteSalesRep, newAgent, signUpVerified } from "../helpers/api";
import { requestContext } from "../../src/utils/requestContext";
import { Buyer } from "../../src/buyer/entity";
import { InternalNote, TimelineEvent } from "../../src/timeline/entity";
import { AuditEvent } from "../../src/auditEvent/entity";
import { auditEventService } from "../../src/auditEvent/service";
import { AuditAction } from "../../src/auditEvent/enum";
import { TimelineKind } from "../../src/timeline/enum";

// P3-S2: staff-only notes and calls logged by hand on a buyer's timeline.
// Each kind stays separate; nothing on the timeline is ever changed or
// deleted (hiding a note adds an event).

let owner: TestAgent;
let rep: TestAgent;
let otherRep: TestAgent;
let repId: string;
let orgId: string;
let outsider: TestAgent;

let phoneCounter = 2_000_000;
const nextPhone = () => `0803${String(++phoneCounter).padStart(7, "0")}`;
let nameCounter = 0;
const addBuyer = async (agent: TestAgent, body: Record<string, unknown> = {}) => {
  const res = await agent.post("/api/v1/buyers").send({ name: `Timeline Buyer ${++nameCounter}`, phone: nextPhone(), source: "referral", ...body });
  expect(res.status).toBe(201);
  return res.body.data.buyer as { id: string; phoneE164: string };
};

const inOrg = <T>(fn: () => PromiseLike<T>) => requestContext.runInOrganization(new Types.ObjectId(orgId), async () => await fn());
const page = async (agent: TestAgent, buyerId: string) => (await agent.get(`/api/v1/buyers/${buyerId}/timeline`)).body.data.events as Record<string, unknown>[];
const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
const CALL = { direction: "outbound", outcome: "answered", durationSeconds: 240, notes: "Wants a corner plot" };

beforeAll(async () => {
  const account = await signUpVerified();
  owner = account.agent;
  orgId = account.organization.id;
  const first = await inviteSalesRep(owner);
  rep = first.agent;
  repId = first.user.id;
  otherRep = (await inviteSalesRep(owner)).agent;
  outsider = (await signUpVerified()).agent;
});

afterEach(() => vi.restoreAllMocks());

describe("notes", () => {
  it("a rep adds a staff-only note: on the timeline as a note, in the audit log without its text", async () => {
    const buyer = await addBuyer(rep);
    const res = await rep.post(`/api/v1/buyers/${buyer.id}/notes`).send({ body: "  Prefers calls after 5pm  " });
    expect(res.status).toBe(201);
    expect(res.body.data.event).toMatchObject({ kind: "internal_note", body: "Prefers calls after 5pm", actorUserId: repId });
    expect(res.body.data.event.actorName).toBeTruthy();

    const events = await page(rep, buyer.id);
    expect(events[0]).toMatchObject({ kind: "internal_note", body: "Prefers calls after 5pm" });
    const audits = await inOrg(() => AuditEvent.find({ entityId: new Types.ObjectId(buyer.id), action: AuditAction.BuyerNoteAdded }).lean());
    expect(audits).toHaveLength(1);
    expect(JSON.stringify(audits[0].details)).not.toMatch(/5pm/);
  });

  it("checks the note", async () => {
    const buyer = await addBuyer(rep);
    for (const body of [{}, { body: "" }, { body: "   " }, { body: "x".repeat(5001) }, { body: 5 }, { body: "ok", extra: 1 }]) {
      expect((await rep.post(`/api/v1/buyers/${buyer.id}/notes`).send(body)).status, JSON.stringify(body).slice(0, 40)).toBe(400);
    }
    expect((await rep.post(`/api/v1/buyers/${buyer.id}/notes`).send({ body: "x".repeat(5000) })).status).toBe(201);
  });

  it("only the author hides a note; the note is kept and a 'hidden' event is added", async () => {
    const buyer = await addBuyer(rep);
    const noteId = (await rep.post(`/api/v1/buyers/${buyer.id}/notes`).send({ body: "Wrong buyer, sorry" })).body.data.event.id;

    expect((await owner.post(`/api/v1/buyers/${buyer.id}/notes/${noteId}/hide`)).status).toBe(403);
    const hidden = await rep.post(`/api/v1/buyers/${buyer.id}/notes/${noteId}/hide`);
    expect(hidden.status).toBe(200);
    expect((await rep.post(`/api/v1/buyers/${buyer.id}/notes/${noteId}/hide`)).status).toBe(409);

    const events = await page(owner, buyer.id);
    expect(events.find((event) => event.id === noteId)).toBeUndefined();
    expect(events[0]).toMatchObject({ kind: "system_event", eventType: "note_hidden", relatedEntityId: noteId });
    // Still in the database, unchanged.
    const note = await inOrg(() => InternalNote.findById(noteId).lean());
    expect(note?.body).toBe("Wrong buyer, sorry");
    const actions = (await inOrg(() => AuditEvent.find({ entityId: new Types.ObjectId(buyer.id) }).lean())).map((a) => a.action);
    expect(actions).toContain("buyer.note_hidden");
  });

  it("a note id from another buyer, a missing note or a non-note is 404", async () => {
    const first = await addBuyer(rep);
    const second = await addBuyer(rep);
    const noteId = (await rep.post(`/api/v1/buyers/${first.id}/notes`).send({ body: "On the first" })).body.data.event.id;
    const systemEventId = (await page(rep, second.id))[0].id;
    expect((await rep.post(`/api/v1/buyers/${second.id}/notes/${noteId}/hide`)).status).toBe(404);
    expect((await rep.post(`/api/v1/buyers/${second.id}/notes/${new Types.ObjectId()}/hide`)).status).toBe(404);
    expect((await rep.post(`/api/v1/buyers/${second.id}/notes/${systemEventId}/hide`)).status).toBe(404);
    expect((await rep.post(`/api/v1/buyers/${second.id}/notes/not-an-id/hide`)).status).toBe(400);
  });

  it("notes can't be changed or deleted, even by code", async () => {
    const buyer = await addBuyer(rep);
    const noteId = (await rep.post(`/api/v1/buyers/${buyer.id}/notes`).send({ body: "Kept" })).body.data.event.id;
    await expect(inOrg(() => InternalNote.updateOne({ _id: noteId }, { body: "Changed" }))).rejects.toThrow();
    await expect(inOrg(() => TimelineEvent.deleteOne({ _id: noteId }))).rejects.toThrow();
  });

  it("a note and its audit entry are written together or not at all", async () => {
    const buyer = await addBuyer(rep);
    vi.spyOn(auditEventService, "record").mockRejectedValueOnce(new Error("audit write failed"));
    expect((await rep.post(`/api/v1/buyers/${buyer.id}/notes`).send({ body: "Lost note" })).status).toBe(500);
    expect(await inOrg(() => InternalNote.countDocuments({ buyerId: buyer.id }))).toBe(0);
  });
});

describe("calls logged by hand", () => {
  it("records the call with the buyer's number on the right side; an answered call moves last contact forward", async () => {
    const buyer = await addBuyer(rep);
    const startedAt = minutesAgo(30);
    const res = await rep.post(`/api/v1/buyers/${buyer.id}/calls`).send({ ...CALL, startedAt });
    expect(res.status).toBe(201);
    expect(res.body.data.event).toMatchObject({
      kind: "call",
      occurredAt: startedAt,
      call: { direction: "outbound", outcome: "answered", startedAt, durationSeconds: 240, notes: "Wants a corner plot" },
    });
    expect(res.body.data.buyer.lastContactAt).toBe(startedAt);

    const stored = await inOrg(() => TimelineEvent.findById(res.body.data.event.id).lean());
    expect(stored).toMatchObject({ kind: "call", toE164: buyer.phoneE164, source: "manual_log" });
    expect((stored as { fromE164?: string }).fromE164).toBeUndefined();

    const inbound = await rep.post(`/api/v1/buyers/${buyer.id}/calls`).send({ direction: "inbound", outcome: "answered", startedAt: minutesAgo(5) });
    const inboundStored = await inOrg(() => TimelineEvent.findById(inbound.body.data.event.id).lean());
    expect(inboundStored).toMatchObject({ fromE164: buyer.phoneE164 });
    expect(inbound.body.data.buyer.lastContactAt).toBe(inbound.body.data.event.occurredAt);
  });

  it("an unanswered call, or one older than the last contact, leaves last contact alone", async () => {
    const buyer = await addBuyer(rep);
    const recent = minutesAgo(10);
    await rep.post(`/api/v1/buyers/${buyer.id}/calls`).send({ ...CALL, startedAt: recent });
    const noAnswer = await rep.post(`/api/v1/buyers/${buyer.id}/calls`).send({ ...CALL, outcome: "no_answer", startedAt: minutesAgo(1) });
    expect(noAnswer.body.data.buyer.lastContactAt).toBe(recent);
    const older = await rep.post(`/api/v1/buyers/${buyer.id}/calls`).send({ ...CALL, startedAt: minutesAgo(60 * 24) });
    expect(older.body.data.buyer.lastContactAt).toBe(recent);
    // The timeline is in call time order: the day-old call is last.
    const events = await page(rep, buyer.id);
    expect(events.filter((event) => event.kind === "call")).toHaveLength(3);
  });

  it("checks the call", async () => {
    const buyer = await addBuyer(rep);
    const good = { ...CALL, startedAt: minutesAgo(1) };
    const bad = [
      { ...good, direction: "sideways" },
      { ...good, outcome: "great" },
      { ...good, direction: undefined },
      { ...good, startedAt: undefined },
      { ...good, startedAt: "yesterday" },
      { ...good, startedAt: new Date(Date.now() + 60 * 60_000).toISOString() },
      { ...good, startedAt: new Date(Date.now() - 400 * 24 * 60 * 60_000).toISOString() },
      { ...good, durationSeconds: -1 },
      { ...good, durationSeconds: 1.5 },
      { ...good, durationSeconds: "60" },
      { ...good, durationSeconds: 86_401 },
      { ...good, notes: "x".repeat(2001) },
      { ...good, source: "telephony" },
      { ...good, actorUserId: repId },
    ];
    for (const body of bad) {
      expect((await rep.post(`/api/v1/buyers/${buyer.id}/calls`).send(body)).status, JSON.stringify(body).slice(0, 80)).toBe(400);
    }
    expect(await inOrg(() => TimelineEvent.countDocuments({ buyerId: buyer.id, kind: TimelineKind.Call }))).toBe(0);
  });

  it("a call, last contact and the audit entry are written together or not at all", async () => {
    const buyer = await addBuyer(rep);
    vi.spyOn(auditEventService, "record").mockRejectedValueOnce(new Error("audit write failed"));
    expect((await rep.post(`/api/v1/buyers/${buyer.id}/calls`).send({ ...CALL, startedAt: minutesAgo(1) })).status).toBe(500);
    expect(await inOrg(() => TimelineEvent.countDocuments({ buyerId: buyer.id, kind: TimelineKind.Call }))).toBe(0);
    expect((await inOrg(() => Buyer.findById(buyer.id).lean()))?.lastContactAt).toBeUndefined();
  });
});

describe("who may write on a buyer's timeline", () => {
  it("another rep and another organisation get 404 for notes, hiding and calls", async () => {
    const buyer = await addBuyer(rep);
    const noteId = (await rep.post(`/api/v1/buyers/${buyer.id}/notes`).send({ body: "Mine" })).body.data.event.id;
    for (const agent of [otherRep, outsider]) {
      for (const res of [
        await agent.post(`/api/v1/buyers/${buyer.id}/notes`).send({ body: "Not mine" }),
        await agent.post(`/api/v1/buyers/${buyer.id}/notes/${noteId}/hide`),
        await agent.post(`/api/v1/buyers/${buyer.id}/calls`).send({ ...CALL, startedAt: minutesAgo(1) }),
      ]) {
        expect(res.status).toBe(404);
      }
    }
    expect(await inOrg(() => TimelineEvent.countDocuments({ buyerId: buyer.id, kind: { $in: [TimelineKind.InternalNote, TimelineKind.Call] } }))).toBe(1);
  });

  it("the Owner/Admin writes notes and logs calls on any buyer", async () => {
    const buyer = await addBuyer(rep);
    expect((await owner.post(`/api/v1/buyers/${buyer.id}/notes`).send({ body: "From the owner" })).status).toBe(201);
    expect((await owner.post(`/api/v1/buyers/${buyer.id}/calls`).send({ ...CALL, startedAt: minutesAgo(1) })).status).toBe(201);
  });

  it("a note that looks like a script comes back as plain text", async () => {
    const buyer = await addBuyer(rep);
    const body = "<script>alert(1)</script><img src=x onerror=alert(1)>";
    const res = await rep.post(`/api/v1/buyers/${buyer.id}/notes`).send({ body });
    expect(res.body.data.event.body).toBe(body);
    expect(res.headers["content-type"]).toMatch(/application\/json/);
  });

  it("refuses signed-out requests", async () => {
    const buyer = await addBuyer(rep);
    expect((await newAgent().post(`/api/v1/buyers/${buyer.id}/notes`).send({ body: "x" })).status).toBe(401);
    expect((await newAgent().post(`/api/v1/buyers/${buyer.id}/calls`).send({ ...CALL, startedAt: minutesAgo(1) })).status).toBe(401);
  });
});
