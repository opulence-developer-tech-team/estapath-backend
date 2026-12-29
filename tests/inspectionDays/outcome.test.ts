import { Types } from "mongoose";
import TestAgent from "supertest/lib/agent";
import { beforeAll, describe, expect, it } from "vitest";
import { AuditEvent } from "../../src/auditEvent/entity";
import { AuditAction } from "../../src/auditEvent/enum";
import { Buyer } from "../../src/buyer/entity";
import { DailyAction, DailyReason } from "../../src/dailyList/enum";
import { IPublicDailyRow } from "../../src/dailyList/interface";
import { buildDailyList } from "../../src/dailyList/rules";
import { Inspection } from "../../src/inspection/entity";
import { IPublicInspection } from "../../src/inspection/interface";
import { IPublicDayPage } from "../../src/inspectionDay/interface";
import { SystemEvent } from "../../src/timeline/entity";
import { SystemEventType } from "../../src/timeline/enum";
import { words } from "../../src/utils/words";
import { inviteSalesRep, newAgent, signedInPlatformAdmin, signUpVerified } from "../helpers/api";
import { asOrganization } from "../helpers/context";
import { at, id as fixtureId, ZONE } from "../dailyList/dataset";

// 17 §B4 and correction 15: "How did it go?" after a group day, written once,
// asked on Today for 7 days, and on the buyer's and the day's page after that.
const DAY_MS = 86_400_000;
let owner: TestAgent;
let ada: TestAgent;
let bayo: TestAgent;
let outsider: TestAgent;
let organizationId: Types.ObjectId;
let dayId: string;
let bayoId: string;
let phone = 6_000_000;

const inOrg = <T>(fn: () => PromiseLike<T>) => asOrganization(organizationId, fn);
const ok = (res: { status: number; body: any }, status = 201) => {
  expect(res.status, res.body.description).toBe(status);
  return res.body.data;
};
const page = async (agent = ada) => ok(await agent.get(`/api/v1/inspection-days/${dayId}`), 200) as IPublicDayPage;
const came = async (name: string, agent = ada) => {
  const id = ok(await agent.post("/api/v1/buyers").send({ name, phone: `0803${++phone}`, source: "referral" })).buyer.id as string;
  ok(await agent.post(`/api/v1/inspection-days/${dayId}/buyers`).send({ buyers: [{ buyerId: id }] }));
  ok(await agent.post(`/api/v1/inspection-days/${dayId}/marks`).send({ buyerId: id, mark: "came", seen: "scheduled", tappedAgoMs: 0 }));
  const [visit] = ok(await agent.get(`/api/v1/inspections?buyerId=${id}`), 200).inspections as IPublicInspection[];
  return { id, visit };
};
const rowFor = async (buyerId: string, agent = ada) => (ok(await agent.get("/api/v1/daily-list"), 200).rows as IPublicDailyRow[]).find((row) => row.buyer.id === buyerId);
const write = (visitId: string, outcome: Record<string, unknown>, agent = ada) => agent.patch(`/api/v1/inspections/${visitId}/outcome`).send({ outcome });
const visitOf = async (buyerId: string) => (ok(await ada.get(`/api/v1/inspections?buyerId=${buyerId}`), 200).inspections as IPublicInspection[])[0];
const missing = async () => (await page()).figures.withoutOutcome;

beforeAll(async () => {
  const account = await signUpVerified();
  owner = account.agent;
  organizationId = new Types.ObjectId(account.organization.id);
  const [a, b] = [await inviteSalesRep(owner), await inviteSalesRep(owner)];
  [ada, bayo, bayoId] = [a.agent, b.agent, b.user.id];
  outsider = (await signUpVerified()).agent;
  const estateId = ok(await owner.post("/api/v1/estates").send({ name: "Palm Grove", location: { city: "Lagos" } })).estate.id;
  dayId = ok(await owner.post("/api/v1/inspection-days").send({ estateId, startsAt: new Date().toISOString(), meetingPoint: "Main gate", inChargeUserId: a.user.id })).day.id;
}, 60_000);

describe("how it went, written after the mark (§B4)", () => {
  it("is asked on Today, the buyer's page and the day's page, and leaves all three once written", async () => {
    const { id, visit } = await came("Amaka Obi");
    expect(await rowFor(id)).toMatchObject({ reason: DailyReason.InspectionOutcome, action: DailyAction.RecordOutcome, hasCame: true, inspectionId: visit.id, line: expect.stringMatching(/^Came on .+\. How did it go\?$/) });
    expect(visit).toMatchObject({ status: "completed", needsOutcome: true });
    expect(await missing()).toBe(1);
    const before = await page();
    const stage = (await inOrg(() => Buyer.findById(id).lean()))!.stage;

    const nextActionAt = new Date(Date.now() + 3 * DAY_MS).toISOString();
    const saved = ok(await write(visit.id, { interestLevel: "high", notes: "Liked plot 4", nextAction: "Send the plan", nextActionAt }), 200);
    expect(saved.inspection).toMatchObject({ status: "completed", needsOutcome: false, statusChangedAt: visit.statusChangedAt, outcome: { interestLevel: "high", notes: "Liked plot 4" } });
    expect(saved.buyer).toMatchObject({ stage, nextAction: "Send the plan", nextActionAt });
    expect(await rowFor(id)).toBeUndefined();
    const after = await page();
    expect(after.figures).toEqual({ ...before.figures, withoutOutcome: 0 });
    expect(after.buyers.find((row) => row.buyer.id === id)).toMatchObject({ status: "completed", isWrittenDown: true, needsOutcome: false });
    expect(await inOrg(() => SystemEvent.countDocuments({ buyerId: id, eventType: SystemEventType.InspectionOutcomeAdded }))).toBe(1);
    expect(await inOrg(() => AuditEvent.countDocuments({ action: AuditAction.InspectionOutcomeAdded, entityId: visit.id }))).toBe(1);
  });

  it("once: not twice, not empty, not two at the same moment, not for a visit nobody came to", async () => {
    const { id, visit } = await came("Bisi Ade");
    const empty = await write(visit.id, { notes: "  ", objections: [] });
    expect([empty.status, empty.body.description]).toEqual([400, "Please write how it went, or choose how interested they are."]);
    expect((await visitOf(id)).needsOutcome).toBe(true);
    const both = await Promise.all([write(visit.id, { notes: "First" }), write(visit.id, { notes: "Second" }, owner)]);
    expect(both.map(({ status }) => status).sort()).toEqual([200, 409]);
    const third = await write(visit.id, { notes: "Third" });
    expect([third.status, third.body.description]).toEqual([409, "How it went is written down already."]);
    // Nor can the mark be taken back now.
    expect((await ada.post(`/api/v1/inspection-days/${dayId}/buyers/${id}/undo`).send({ seen: "completed" })).status).toBe(409);

    const noShow = await came("Chidi Eze");
    ok(await ada.post(`/api/v1/inspection-days/${dayId}/buyers/${noShow.id}/undo`).send({ seen: "completed" }));
    expect((await write(noShow.visit.id, { notes: "x" })).status).toBe(409);
    expect((await visitOf(noShow.id)).needsOutcome).toBe(false);
  });

  it("a form saved empty on the buyer's own page was an answer: not asked again", async () => {
    const id = ok(await ada.post("/api/v1/buyers").send({ name: "Femi Alao", phone: `0803${++phone}`, source: "referral" })).buyer.id as string;
    ok(await ada.post(`/api/v1/inspection-days/${dayId}/buyers`).send({ buyers: [{ buyerId: id }] }));
    const before = await missing();
    ok(await ada.patch(`/api/v1/inspections/${(await visitOf(id)).id}/status`).send({ status: "completed", outcome: {} }), 200);
    expect([await missing(), (await visitOf(id)).needsOutcome, await rowFor(id)]).toEqual([before, false, undefined]);
  });

  it("is for the buyer's rep and an Owner/Admin: not the gate list, another rep, another company, support or nobody", async () => {
    const { visit } = await came("Dayo Ojo");
    ok(await owner.patch(`/api/v1/inspection-days/${dayId}/gate`).send({ userId: bayoId }), 200);
    const support = await signedInPlatformAdmin();
    const statuses = [];
    for (const agent of [bayo, outsider, support.agent, newAgent()]) statuses.push((await write(visit.id, { notes: "x" }, agent)).status);
    expect(statuses).toEqual([404, 404, 401, 401]);
    ok(await write(visit.id, { notes: "By the Owner" }, owner), 200);
  });

  it("off Today on the 8th day; still on the buyer's page and the day's page, with the count", async () => {
    const { id, visit } = await came("Efe Uko");
    const before = await missing();
    const days = async (ago: number) => {
      await inOrg(() => Inspection.updateOne({ _id: visit.id }, { $set: { scheduledAt: new Date(Date.now() - ago * DAY_MS) } }));
      return Boolean(await rowFor(id));
    };
    expect([await days(0), await days(6), await days(7), await days(20)]).toEqual([true, true, false, false]);
    expect((await visitOf(id)).needsOutcome).toBe(true);
    expect(await missing()).toBe(before);
    ok(await write(visit.id, { notes: "Three weeks later" }), 200);
    expect(await missing()).toBe(before - 1);
  });
});

// 29 December 2026: the row said "Enquired today, not contacted yet" about a
// buyer who had just been to the estate.
describe("No next step names the visit they came to", () => {
  const plannedFor = async (buyerId: string) => (ok(await ada.get("/api/v1/daily-list"), 200).noNextStep.rows as IPublicDailyRow[]).find((row) => row.buyer.id === buyerId)?.line;
  const opened = async (buyerId: string) => ok(await ada.get(`/api/v1/daily-list/buyers/${buyerId}`), 200).row.line as string;
  const day = (when: Date) => words.dayOf(when, new Date(), "Africa/Lagos");
  const move = (visitId: string, ago: number) => {
    const when = new Date(Date.now() - ago * DAY_MS);
    return inOrg(() => Inspection.updateOne({ _id: visitId }, { $set: { scheduledAt: when, statusChangedAt: when } })).then(() => when);
  };

  it("on the list and in the opened row, today and long after; a later contact is named instead", async () => {
    const { id, visit } = await came("Gozie Ani");
    ok(await write(visit.id, { interestLevel: "medium" }), 200);
    const today = `No next step. Came on ${day(new Date())}`;
    expect([await plannedFor(id), await opened(id)]).toEqual([today, today]);
    // Order, first contact and every figure are as they were: nothing is saved.
    expect((await inOrg(() => Buyer.findById(id).lean()))!.lastContactAt).toBeUndefined();

    const old = `No next step. Came on ${day(await move(visit.id, 40))} (40 days ago)`;
    expect([await plannedFor(id), await opened(id)]).toEqual([old, old]);
    ok(await ada.post(`/api/v1/buyers/${id}/calls`).send({ direction: "outbound", outcome: "answered", startedAt: new Date().toISOString() }));
    expect([await plannedFor(id), await opened(id)]).toEqual(["No next step. Last contact today", "No next step. Last contact today"]);
  });

  it("not a visit they missed, nor one that was cancelled", async () => {
    const { id } = await came("Hauwa Bello");
    ok(await ada.post(`/api/v1/inspection-days/${dayId}/buyers/${id}/undo`).send({ seen: "completed" }));
    ok(await ada.post(`/api/v1/inspection-days/${dayId}/marks`).send({ buyerId: id, mark: "did_not_come", seen: "scheduled", tappedAgoMs: 0 }));
    // Past the 14 days in which a buyer is new.
    await inOrg(() => Buyer.updateOne({ _id: id }, { $set: { enquiredAt: new Date(Date.now() - 20 * DAY_MS) } }));
    expect(await plannedFor(id)).toMatch(/^No next step\. Enquired .+, not contacted yet$/);
  });
});

describe("the rule itself, by the estate's own days", () => {
  it("the day itself is the first of 7, whatever the hour; a more urgent reason comes first", () => {
    const { buyer } = { buyer: { _id: fixtureId(99), assignedUserId: fixtureId(0xa1), stage: "inspection_completed", enquiredAt: at(1), lastContactAt: at(9), optedOut: false, preferredChannel: "whatsapp", phoneE164: "+2348030000099" } };
    const visit = { _id: fixtureId(98), buyerId: buyer._id, estateId: fixtureId(0xf1), scheduledAt: at(10, "23:30") };
    const listed = (now: Date, extra: Record<string, unknown> = {}) => buildDailyList([{ buyer: { ...buyer, ...extra } as never, inspections: [], came: [visit], debts: [], contacts: [] }], now, ZONE).rows.map((row) => row.reasons.map(({ reason }) => reason));
    expect(listed(at(10, "23:45"))).toEqual([[DailyReason.InspectionOutcome]]);
    expect(listed(at(16, "23:59"))).toEqual([[DailyReason.InspectionOutcome]]);
    expect(listed(at(17, "00:00"))).toEqual([]);
    expect(listed(at(12), { nextAction: "Call", nextActionAt: at(11) })).toEqual([[DailyReason.FollowUpOverdue, DailyReason.InspectionOutcome]]);
  });
});
