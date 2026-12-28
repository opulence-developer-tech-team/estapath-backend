import crypto from "node:crypto";
import { Types } from "mongoose";
import TestAgent from "supertest/lib/agent";
import { beforeAll, describe, expect, it } from "vitest";
import { AuditEvent } from "../../src/auditEvent/entity";
import { AuditAction } from "../../src/auditEvent/enum";
import { Buyer } from "../../src/buyer/entity";
import { Inspection } from "../../src/inspection/entity";
import { IPublicDayMessage, IPublicDayPage, IPublicInspectionDay } from "../../src/inspectionDay/interface";
import { ConversationMessage, SystemEvent } from "../../src/timeline/entity";
import { SystemEventType } from "../../src/timeline/enum";
import { inviteSalesRep, newAgent, signedInPlatformAdmin, signUpVerified } from "../helpers/api";
import { asOrganization } from "../helpers/context";

// 17 §B2, §B5, §B6 and correction 13: who was asked, and who must be told
// again when a day changes or is called off.
const DAY_MS = 86_400_000;
let owner: TestAgent;
let ada: TestAgent;
let bayo: TestAgent;
let outsider: TestAgent;
let organizationId: Types.ObjectId;
const people = {} as Record<"owner" | "ada" | "bayo", string>;
let estateId: string;
let phone = 5_000_000;

const inOrg = <T>(fn: () => PromiseLike<T>) => asOrganization(organizationId, fn);
const inDays = (days: number) => new Date(Math.round(Date.now() / 1000) * 1000 + days * DAY_MS).toISOString();
const ok = (res: { status: number; body: any }, status = 201) => {
  expect(res.status, res.body.description).toBe(status);
  return res.body.data;
};
const addBuyer = async (name: string, agent = ada, extra: Record<string, unknown> = {}) => ok(await agent.post("/api/v1/buyers").send({ name, phone: `0803${++phone}`, source: "referral", ...extra })).buyer.id as string;
const fields = (extra: Record<string, unknown> = {}) => ({ startsAt: inDays(5), meetingPoint: "Main gate", inChargeUserId: people.ada, seats: 20, ...extra });
const makeDay = async (extra: Record<string, unknown> = {}) => ok(await owner.post("/api/v1/inspection-days").send({ estateId, ...fields(extra) })).day as IPublicInspectionDay;
const url = (day: string, rest = "") => `/api/v1/inspection-days/${day}${rest}`;
const page = async (day: string, agent = owner) => ok(await agent.get(url(day)), 200) as IPublicDayPage;
const add = async (day: string, ids: string[], agent = owner) => ok(await agent.post(url(day, "/buyers")).send({ buyers: ids.map((buyerId) => ({ buyerId })) })).answers.map((row: { result: string }) => row.result);
const change = async (day: IPublicInspectionDay, extra: Record<string, unknown>) => {
  const now = (await page(day.id)).day;
  return ok(await owner.patch(url(day.id)).send({ startsAt: now.startsAt, meetingPoint: now.meetingPoint, inChargeUserId: now.inCharge.id, seats: now.seats, note: now.note ?? "", ...extra, version: now.version }), 200).day as IPublicInspectionDay;
};
const cancel = (day: string) => owner.post(url(day, "/cancel")).send({ reason: "Rain" });
const ready = async (day: string, buyerId: string, agent = owner) => ok(await agent.get(url(day, `/buyers/${buyerId}/message`)), 200) as IPublicDayMessage;
const words = (sent: IPublicDayMessage, inspectionDayId: string) => ({ purpose: sent.message.purpose, channel: "whatsapp", words: sent.message.texts[0].text, source: "template", edited: false, inspectionDayId, dayVersion: sent.dayVersion });
const opened = (buyerId: string, body: Record<string, unknown>, agent = owner) => agent.post(`/api/v1/buyers/${buyerId}/messages/opened`).send(body);
const answer = (buyerId: string, body: Record<string, unknown>, agent = owner) => agent.post(`/api/v1/buyers/${buyerId}/messages/answer`).send({ answer: "sent", followUp: { choice: "keep" }, ...body });
// "Yes, I sent it", with the message the page had ready.
const send = async (day: string, buyerId: string, agent = owner) => {
  const sent = await ready(day, buyerId, agent);
  const key = crypto.randomUUID();
  ok(await opened(buyerId, { key, ...words(sent, day) }, agent));
  return ok(await answer(buyerId, { key }, agent)).eventId as string;
};
const told = (day: string, buyerId: string, version: number, agent = owner) => agent.post(url(day, `/buyers/${buyerId}/told`)).send({ version });
const toTell = async (day: string, agent = owner) => (await page(day, agent)).toTell.map((row) => row.buyer.name).sort();
const asked = async (day: string, agent = owner) => (await page(day, agent)).asked.map((row) => row.buyer.name).sort();
const tolds = (buyerId: string) => inOrg(() => SystemEvent.countDocuments({ buyerId, eventType: SystemEventType.ToldDayChanged }));

beforeAll(async () => {
  const account = await signUpVerified({ organizationName: "Palm Homes" });
  owner = account.agent;
  organizationId = new Types.ObjectId(account.organization.id);
  people.owner = account.user.id;
  const [a, b] = [await inviteSalesRep(owner), await inviteSalesRep(owner)];
  [ada, bayo] = [a.agent, b.agent];
  [people.ada, people.bayo] = [a.user.id, b.user.id];
  outsider = (await signUpVerified()).agent;
  estateId = ok(await owner.post("/api/v1/estates").send({ name: "Palm Grove", location: { city: "Lagos" } })).estate.id;
}, 60_000);

describe("asked is not booked (§B2)", () => {
  it("an invitation takes no seat, books no visit and moves no stage; Said yes does", async () => {
    const day = await makeDay();
    const id = await addBuyer("Amaka Obi");
    const sent = await ready(day.id, id, ada);
    expect(sent).toMatchObject({ dayVersion: 1, isToTell: false, message: { purpose: "day_invitation", optedOut: false } });
    const key = crypto.randomUUID();
    ok(await opened(id, { key, ...words(sent, day.id) }, ada));
    // Nothing is asked until somebody says it was sent.
    expect(await asked(day.id)).toEqual([]);
    ok(await answer(id, { key }, ada));
    const after = await page(day.id, ada);
    expect(after.asked).toEqual([{ buyer: { id, name: "Amaka Obi" }, assignedTo: expect.any(String), askedAt: expect.any(String) }]);
    expect([after.buyers, after.day.seatsTaken, after.figures.bookedBefore, after.toTell]).toEqual([[], 0, 0, []]);
    const buyer = await inOrg(() => Buyer.findById(id).lean());
    expect([buyer!.stage, Boolean(buyer!.lastContactAt)]).toEqual(["enquiry", true]);
    expect(await inOrg(() => Inspection.countDocuments({ buyerId: id }))).toBe(0);
    expect(await inOrg(() => AuditEvent.findOne({ action: AuditAction.BuyerMessageLogged, entityId: id }).lean())).toMatchObject({ details: { purpose: "day_invitation", groupDayId: day.id } });

    expect(await add(day.id, [id], ada)).toEqual(["added"]);
    const booked = await page(day.id, ada);
    expect([booked.asked, booked.day.seatsTaken, booked.buyers.length]).toEqual([[], 1, 1]);
    // Taken off: they said no since, so they aren't Asked either.
    ok(await ada.post(url(day.id, `/buyers/${id}/take-off`)).send({}));
    expect(await asked(day.id)).toEqual([]);
    await send(day.id, id, ada);
    expect(await asked(day.id)).toEqual(["Amaka Obi"]);
  });

  it("a message marked \"not sent\" asked nobody", async () => {
    const day = await makeDay();
    const id = await addBuyer("Bisi Ade");
    const eventId = await send(day.id, id);
    expect(await asked(day.id)).toEqual(["Bisi Ade"]);
    ok(await owner.post(`/api/v1/buyers/${id}/messages/${eventId}/not-sent`).send({}));
    expect(await asked(day.id)).toEqual([]);
  });

  it("says where, when and what in each language, and never who else or how many", async () => {
    const day = await makeDay({ meetingPoint: "Shoprite car park, Lekki" });
    const others = [await addBuyer("Zainab Musa"), await addBuyer("Yemi Cole")];
    await add(day.id, others);
    const id = await addBuyer("Chief Okon Bassey");
    const { texts } = (await ready(day.id, id)).message;
    expect(texts.map(({ code }) => code)).toEqual(["en", "pcm"]);
    for (const { text } of texts) {
      expect(text).toMatch(/Palm Grove/);
      expect(text).toMatch(/Meet at: Shoprite car park, Lekki$/);
      expect(text).toMatch(/^\S.*Okon|Bassey/);
      expect(text).not.toMatch(/\{\{|Zainab|Yemi|seat|others?\b|buyers|people/i);
    }
  });

  it("a buyer who asked not to be contacted, or has a landline: no words, no links", async () => {
    const day = await makeDay();
    const [no, landline] = [await addBuyer("Opted Out"), await addBuyer("Land Line")];
    const before = await ready(day.id, no);
    await inOrg(() => Buyer.updateOne({ _id: no }, { $set: { optedOut: true, optedOutAt: new Date() } }));
    await inOrg(() => Buyer.updateOne({ _id: landline }, { $set: { phoneE164: "+2342012345678" } }));
    const stopped = (await ready(day.id, no)).message;
    expect(stopped).toMatchObject({ optedOut: true, texts: [] });
    expect([stopped.whatsapp, stopped.phoneE164]).toEqual([undefined, undefined]);
    expect((await ready(day.id, landline)).message.whatsapp).toBeUndefined();
    // Refused on the server too, and "The buyer asked me for this" isn't for these.
    const body = { key: crypto.randomUUID(), ...words(before, day.id) };
    expect((await opened(no, body)).status).toBe(409);
    expect((await opened(no, { ...body, buyerAsked: true })).status).toBe(400);
  });

  it("is refused without the day, with another purpose, with a new follow-up, on a day that started or is closed", async () => {
    const day = await makeDay();
    const id = await addBuyer("Dayo Ojo");
    const body = { key: crypto.randomUUID(), ...words(await ready(day.id, id), day.id) };
    expect((await opened(id, { ...body, inspectionDayId: undefined })).status).toBe(400);
    expect((await opened(id, { ...body, purpose: "follow_up" })).status).toBe(400);
    expect((await opened(id, { ...body, purpose: "day_cancelled" })).body.description).toBe("This group day isn't cancelled.");
    ok(await opened(id, body));
    const moved = await answer(id, { key: body.key, followUp: { choice: "none" } });
    expect([moved.status, moved.body.description]).toEqual([400, "A message about a group day doesn't change the next follow-up."]);
    const started = await makeDay({ startsAt: inDays(-1) });
    expect((await owner.get(url(started.id, `/buyers/${id}/message`))).body.description).toBe("This group day has started already.");
    ok(await owner.post(url(started.id, "/close")).send({ markRest: false }));
    expect((await owner.get(url(started.id, `/buyers/${id}/message`))).body.description).toBe("This group day is closed.");
  });
});

describe("to be told again (correction 13)", () => {
  it("everyone Coming or Asked at the change, with those who can't be messaged marked; nobody put on since", async () => {
    const day = await makeDay();
    // Said yes on the phone: no message was ever logged.
    const phoned = await addBuyer("Phoned");
    const invited = await addBuyer("Invited");
    const optedOut = await addBuyer("Opted");
    const noNumber = await addBuyer("Numberless");
    const landline = await addBuyer("Landline");
    const offBefore = await addBuyer("Off Before");
    const bayos = await addBuyer("Bayos Own", bayo);
    await add(day.id, [phoned, optedOut, noNumber, landline, offBefore, bayos]);
    await send(day.id, invited);
    await inOrg(() => Buyer.updateOne({ _id: optedOut }, { $set: { optedOut: true, optedOutAt: new Date() } }));
    await inOrg(() => Buyer.updateOne({ _id: noNumber }, { $unset: { phoneE164: 1 } }));
    await inOrg(() => Buyer.updateOne({ _id: landline }, { $set: { phoneE164: "+2342012345679" } }));
    ok(await owner.post(url(day.id, `/buyers/${offBefore}/take-off`)).send({}));

    // Seats, the note and the person in charge put nobody on it.
    await change(day, { seats: 30, note: "Bring water", inChargeUserId: people.bayo });
    expect(await toTell(day.id)).toEqual([]);

    await change(day, { meetingPoint: "Second gate" });
    const after = await addBuyer("After");
    await add(day.id, [after]);
    const everyone = ["Bayos Own", "Invited", "Landline", "Numberless", "Opted", "Phoned"];
    expect(await toTell(day.id)).toEqual(everyone);
    const rows = Object.fromEntries((await page(day.id)).toTell.map((row) => [row.buyer.name, [row.isComing, row.stop]]));
    expect(rows).toEqual({ "Bayos Own": [true, undefined], Invited: [false, undefined], Landline: [true, "no_phone"], Numberless: [true, "no_phone"], Opted: [true, "opted_out"], Phoned: [true, undefined] });
    // Each rep's own, the gate list or not.
    ok(await owner.patch(url(day.id, "/gate")).send({ userId: people.bayo }), 200);
    expect(await toTell(day.id, bayo)).toEqual(["Bayos Own"]);
    expect(await toTell(day.id, ada)).toEqual(everyone.filter((name) => name !== "Bayos Own"));

    // Each way off it.
    const message = await ready(day.id, phoned);
    expect(message).toMatchObject({ isToTell: true, message: { purpose: "day_changed" } });
    expect(message.message.texts[0].text).toMatch(/has changed.*Meet at: Second gate$/s);
    const eventId = await send(day.id, phoned);
    await send(day.id, invited);
    const { version } = (await page(day.id)).day;
    ok(await told(day.id, optedOut, version, ada));
    expect(await toTell(day.id)).toEqual(["Bayos Own", "Landline", "Numberless"]);
    const line = await inOrg(() => SystemEvent.findOne({ buyerId: optedOut, eventType: SystemEventType.ToldDayChanged }).lean());
    expect([String(line!.actorUserId), String(line!.inspectionDayId)]).toEqual([people.ada, day.id]);
    expect(await inOrg(() => AuditEvent.countDocuments({ action: AuditAction.InspectionDayTold, entityId: day.id }))).toBe(1);
    // Said not to have been sent: back on it.
    ok(await owner.post(`/api/v1/buyers/${phoned}/messages/${eventId}/not-sent`).send({}));
    expect(await toTell(day.id)).toContain("Phoned");
    // A new change: everyone again, the one put on since too.
    await change(day, { startsAt: inDays(6) });
    expect(await toTell(day.id)).toEqual([...everyone, "After"].sort());
    // Changed by mistake and taken off: gone.
    ok(await owner.post(url(day.id, `/buyers/${after}/take-off`)).send({}));
    expect(await toTell(day.id)).toEqual(everyone);
  });

  it("the day is off: everyone still coming, and those asked, are told that", async () => {
    const day = await makeDay();
    const [coming, invited] = [await addBuyer("Still Coming"), await addBuyer("Asked Only")];
    await add(day.id, [coming]);
    await send(day.id, invited);
    ok(await cancel(day.id));
    expect(await toTell(day.id)).toEqual(["Asked Only", "Still Coming"]);
    const sent = await ready(day.id, coming);
    expect([sent.message.purpose, sent.isToTell]).toEqual(["day_cancelled", true]);
    expect(sent.message.texts[0].text).toMatch(/is cancelled/);
    await send(day.id, coming);
    ok(await told(day.id, invited, sent.dayVersion));
    expect(await toTell(day.id)).toEqual([]);
    expect((await owner.get(url(day.id, `/buyers/${coming}/message`))).status).toBe(409);
  });

  it("the old details never clear anybody: refused on opening, and kept as what was said when it went anyway", async () => {
    const day = await makeDay();
    const id = await addBuyer("Old News");
    await add(day.id, [id]);
    await change(day, { meetingPoint: "Second gate" });
    const old = await ready(day.id, id);
    await change(day, { meetingPoint: "Third gate" });
    const body = words(old, day.id);
    const refused = await opened(id, { key: crypto.randomUUID(), ...body });
    expect([refused.status, refused.body.description]).toEqual([409, "This group day was changed a moment ago. Look at it again before you tell anyone."]);
    expect((await told(day.id, id, old.dayVersion)).status).toBe(409);
    // The phone had no network: the message went, with the second gate in it.
    ok(await answer(id, { key: crypto.randomUUID(), message: { ...body, openedAt: new Date().toISOString() } }));
    expect(await inOrg(() => ConversationMessage.countDocuments({ buyerId: id, inspectionDayId: day.id }))).toBe(1);
    expect(await toTell(day.id)).toEqual(["Old News"]);
    // A version nobody has seen yet counts as the one there is.
    await change(day, { note: "x" });
    ok(await answer(id, { key: crypto.randomUUID(), message: { ...body, dayVersion: 99, openedAt: new Date().toISOString() } }));
    await change(day, { meetingPoint: "Fourth gate" });
    expect(await toTell(day.id)).toEqual(["Old News"]);
  });

  it("two people tap \"I've told them\" at once: one line; again later: nothing more", async () => {
    const day = await makeDay();
    const id = await addBuyer("Twice Told");
    await add(day.id, [id]);
    const { version } = await change(day, { meetingPoint: "Second gate" });
    const both = await Promise.all([told(day.id, id, version), told(day.id, id, version, ada)]);
    expect(both.map(({ status }) => status)).toEqual([201, 201]);
    ok(await told(day.id, id, version));
    expect(await tolds(id)).toBe(1);
  });

  it("the reminder the day before says where to meet, and counts as telling them", async () => {
    const day = await makeDay({ startsAt: inDays(1) });
    const id = await addBuyer("Reminded");
    await add(day.id, [id]);
    await change(day, { meetingPoint: "Blue gate" });
    expect(await toTell(day.id)).toEqual(["Reminded"]);
    const row = ok(await owner.get(`/api/v1/daily-list/buyers/${id}?purpose=inspection_reminder`), 200);
    expect(row.message.purpose).toBe("inspection_reminder");
    expect(row.message.text).toMatch(/\n\nMeet at: Blue gate$/);
    const key = crypto.randomUUID();
    ok(await opened(id, { key, purpose: "inspection_reminder", channel: "whatsapp", words: row.message.text, source: "template", edited: false }));
    ok(await answer(id, { key, followUp: { choice: "none" } }));
    expect(await toTell(day.id)).toEqual([]);

    // One that left the phone before the change, and is answered after it.
    const openedAt = new Date().toISOString();
    await change(day, { meetingPoint: "Red gate" });
    ok(await answer(id, { key: crypto.randomUUID(), followUp: { choice: "none" }, message: { purpose: "inspection_reminder", channel: "whatsapp", words: row.message.text, source: "template", edited: false, openedAt } }));
    expect(await toTell(day.id)).toEqual(["Reminded"]);
  });

  it("a visit that isn't on a group day says nothing of a meeting point", async () => {
    const id = await addBuyer("Ordinary");
    ok(await owner.post("/api/v1/inspections").send({ buyerId: id, estateId, type: "physical", scheduledAt: inDays(1) }));
    expect(ok(await owner.get(`/api/v1/daily-list/buyers/${id}?purpose=inspection_reminder`), 200).message.text).not.toMatch(/Meet at/);
  });
});

describe("who may (§B3)", () => {
  it("each route: the buyer's rep and an Owner/Admin; not another rep, the gate list or not, another company, support or nobody", async () => {
    const day = await makeDay();
    const id = await addBuyer("Private Buyer");
    await add(day.id, [id]);
    const { version } = await change(day, { meetingPoint: "Second gate" });
    ok(await owner.patch(url(day.id, "/gate")).send({ userId: people.bayo }), 200);
    const support = await signedInPlatformAdmin();
    const agents = [bayo, outsider, support.agent, newAgent()];
    const statuses = async (ask: (agent: TestAgent) => PromiseLike<{ status: number }>) => {
      const found = [];
      for (const agent of agents) found.push((await ask(agent)).status);
      return found;
    };
    expect(await statuses((agent) => agent.get(url(day.id, `/buyers/${id}/message`)))).toEqual([404, 404, 401, 401]);
    expect(await statuses((agent) => told(day.id, id, version, agent))).toEqual([404, 404, 401, 401]);
    // Nor can another company's day be named in a message to one's own buyer.
    const theirs = ok(await outsider.post("/api/v1/buyers").send({ name: "Their Buyer", phone: `0803${++phone}`, source: "referral" })).buyer.id;
    expect((await opened(theirs, { key: crypto.randomUUID(), ...words(await ready(day.id, id), day.id) }, outsider)).status).toBe(404);
    expect(await tolds(id)).toBe(0);
    ok(await told(day.id, id, version, ada));
    expect((await owner.post(url(day.id, `/buyers/${id}/told`)).set("Idempotency-Key", "").send({ version })).status).toBe(400);
  });
});
