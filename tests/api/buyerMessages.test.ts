import { beforeAll, describe, expect, it } from "vitest";
import TestAgent from "supertest/lib/agent";
import crypto from "crypto";
import mongoose, { Types } from "mongoose";
import { inviteSalesRep, signUpVerified } from "../helpers/api";
import { requestContext } from "../../src/utils/requestContext";
import { zonedTime } from "../../src/utils/zonedTime";
import { Buyer } from "../../src/buyer/entity";

// Phase 6 slice 3 (15 §6 to §8): the plain message, sent from the person's
// own phone, and logged only when they say so.
const M = 1_000_000 * 100;
const ZONE = "Africa/Lagos";
const inDays = (days: number) => zonedTime.addCalendarDays(zonedTime.calendarDate(new Date(), ZONE), days);
const midday = (days: number) => new Date(zonedTime.startOfDate(inDays(days), ZONE).getTime() + 12 * 3_600_000).toISOString();

let owner: TestAgent;
let orgId: string;
let ada: TestAgent;
let adaId: string;
let bola: TestAgent;
let outsider: TestAgent;
let estateId: string;
let phone = 5_100_000;
let plot = 0;

const inOrg = <T>(fn: () => PromiseLike<T>) => requestContext.runInOrganization(new Types.ObjectId(orgId), async () => await fn());
const ok = <T extends { status: number; body: any }>(res: T, status = 200) => {
  expect(res.status, res.body.description).toBe(status);
  return res.body.data;
};
const addBuyer = async (name: string, body: Record<string, unknown> = {}) =>
  ok(await owner.post("/api/v1/buyers").send({ name, phone: `0807${++phone}`, source: "referral", assignedUserId: adaId, ...body }), 201).buyer.id as string;
const open = async (id: string, query = "", agent = ada) => ok(await agent.get(`/api/v1/daily-list/buyers/${id}${query}`));
const list = async (agent = ada) => ok(await agent.get("/api/v1/daily-list"));
const words = { purpose: "follow_up", channel: "whatsapp", words: "Good day, any questions?", source: "template", edited: false };
const opened = (id: string, body: Record<string, unknown> = {}, agent = ada) => agent.post(`/api/v1/buyers/${id}/messages/opened`).send({ key: crypto.randomUUID(), ...words, ...body });
const answer = (id: string, key: string, body: Record<string, unknown> = {}, agent = ada) =>
  agent.post(`/api/v1/buyers/${id}/messages/answer`).send({ key, answer: "sent", followUp: { choice: "keep" }, ...body });
const raw = async (id: string) => (await inOrg(() => Buyer.findById(id).lean()))!;
const messages = async (id: string, agent = ada) =>
  (ok(await agent.get(`/api/v1/buyers/${id}/timeline`)).events as { id: string; kind: string; message: Record<string, any> }[]).filter((event) => event.kind === "conversation_message");
const optOut = (id: string) => inOrg(() => Buyer.updateOne({ _id: id }, { $set: { optedOut: true, optedOutAt: new Date() } }));

// A buyer owing a deposit, 10 days late, with reminders as asked.
const owing = async (name: string, reminders = true) => {
  const id = await addBuyer(name);
  const { unit } = ok(await owner.post("/api/v1/units").send({ estateId, label: `M-${++plot}`, type: "plot", size: { value: 500, unit: "sqm" }, priceMinor: 10 * M }), 201);
  const terms = { depositType: "fixed", depositMinor: 1 * M, instalmentCount: 3, instalmentAmountRule: "equal_split" };
  const { sale } = ok(await owner.post("/api/v1/sales").send({ buyerId: id, unitId: unit.id, saleDate: inDays(-10), firstDueDate: inDays(30), terms }), 201);
  ok(await owner.patch(`/api/v1/buyers/${id}/switches`).send({ paymentReminders: reminders }));
  return { id, saleId: sale.id as string };
};

const MONEY = ["payments", "paymentevents", "paymentstates", "ledgerentries", "sales", "saleaccounts", "instalments"];
// Everything about money, and every buyer's stage.
const moneyDigest = async () => {
  const db = mongoose.connection.db!;
  const hash = crypto.createHash("sha256");
  const names = (await db.listCollections().toArray()).map(({ name }) => name).filter((name) => MONEY.includes(name)).sort();
  for (const name of names) hash.update(JSON.stringify(await db.collection(name).find().sort({ _id: 1 }).toArray()));
  hash.update(JSON.stringify(await db.collection("buyers").find().project({ stage: 1, stageChangedAt: 1, hasSale: 1 }).sort({ _id: 1 }).toArray()));
  return { names, digest: hash.digest("hex") };
};

beforeAll(async () => {
  const account = await signUpVerified({ organizationName: "Message Co" });
  owner = account.agent;
  orgId = account.organization.id;
  const first = await inviteSalesRep(owner);
  ada = first.agent;
  adaId = first.user.id;
  bola = (await inviteSalesRep(owner)).agent;
  outsider = (await signUpVerified({ organizationName: "Other Co" })).agent;
  estateId = ok(await owner.post("/api/v1/estates").send({ name: "Message Estate", location: { area: "Lekki", city: "Lagos" } }), 201).estate.id;
});

describe("the message with the row (15 §6.4, §7.3)", () => {
  it("is ready at once, with links to the buyer's number and nothing written", async () => {
    const id = await addBuyer("Chidi Okafor", { interests: { estateIds: [estateId] } });
    const before = await raw(id);
    const { message } = await open(id);
    expect(message).toMatchObject({ purpose: "first_contact", kinds: ["first_contact", "follow_up"], language: "en", followUp: { chosen: "set", suggested: { nextAction: "Check if they replied" } } });
    expect(message.text).toMatch(/^Good day Chidi, this is \S+ from Message Co\. Thank you for asking about Message Estate\./);
    expect(message.whatsapp).toBe(`https://wa.me/${before.phoneE164!.slice(1)}`);
    expect(message.sms).toBe(`sms:${before.phoneE164}`);
    const pidgin = (await open(id, "?purpose=follow_up&language=pcm")).message;
    expect(pidgin).toMatchObject({ purpose: "follow_up", language: "pcm" });
    expect(pidgin.text).toContain("I dey follow up on Message Estate");
    expect(await raw(id)).toEqual(before);
    expect((await ada.get(`/api/v1/daily-list/buyers/${id}?purpose=nonsense`)).status).toBe(400);
  });

  it("the sender is whoever is signed in, not the buyer's rep", async () => {
    const id = await addBuyer("Sender Buyer");
    const [mine, theirs] = [(await open(id)).message.text, (await open(id, "", owner)).message.text];
    expect(mine).not.toBe(theirs);
  });

  it("the overdue figure is the sale page's, to the kobo; reminders off, paused or being checked: no such message", async () => {
    const { id, saleId } = await owing("Owing Buyer", false);
    expect((await open(id)).message.kinds).not.toContain("instalment_overdue");
    ok(await ada.patch(`/api/v1/buyers/${id}/switches`).send({ paymentReminders: true }));
    const { message } = await open(id);
    expect(message.purpose).toBe("instalment_overdue");
    const sale = ok(await owner.get(`/api/v1/sales/${saleId}`));
    expect(JSON.stringify(sale)).toContain('"overdueMinor":100000000');
    expect(message.text).toContain("₦1,000,000 for ");

    expect((await ada.patch(`/api/v1/buyers/${id}/switches`).send({ paymentRemindersPausedUntil: midday(3) })).status).toBe(400);
    const { buyer } = ok(await ada.patch(`/api/v1/buyers/${id}/switches`).send({ paymentRemindersPausedUntil: midday(3), pauseReason: "Travelling" }));
    expect(buyer).toMatchObject({ paymentRemindersPausedUntil: midday(3), pauseReason: "Travelling" });
    const paused = await open(id);
    expect(paused.message.kinds).not.toContain("instalment_overdue");
    expect(paused.row).toMatchObject({ action: "choose_date", note: expect.stringMatching(/^Paused until .+: Travelling$/) });
    ok(await ada.patch(`/api/v1/buyers/${id}/switches`).send({ paymentRemindersPausedUntil: null }));
    expect((await open(id)).message.purpose).toBe("instalment_overdue");
  });

  it("a landline has the words and no link", async () => {
    const id = await addBuyer("Landline", { phone: "0201 270 0001" });
    const { message } = await open(id);
    expect(message.text).toBeTruthy();
    expect([message.whatsapp, message.sms, message.channel]).toEqual([undefined, undefined, "copied"]);
    const channelOf = async (preferredChannel: string) => (await open(await addBuyer(`Prefers ${preferredChannel}`, { preferredChannel }))).message.channel;
    expect([await channelOf("whatsapp"), await channelOf("sms"), await channelOf("messenger"), await channelOf("call")]).toEqual(["whatsapp", "sms", "messenger", "whatsapp"]);
    expect((await opened(id)).status).toBe(409);
    ok(await opened(id, { channel: "copied" }), 201);
  });
});

describe("Did you send it? (15 §8)", () => {
  it("opening asks the question and logs nothing; Not sent leaves the row as it was", async () => {
    const id = await addBuyer("Not Sent", { nextAction: "Call", nextActionAt: midday(-1) });
    const before = await raw(id);
    const key = crypto.randomUUID();
    ok(await opened(id, { key }), 201);
    const { questions, rows } = await list();
    expect(questions.find((question: { key: string }) => question.key === key)).toMatchObject({ buyer: { id, name: "Not Sent" }, channel: "whatsapp", followUp: { chosen: "set" } });
    expect(rows.some((row: { buyer: { id: string } }) => row.buyer.id === id)).toBe(true);
    expect((await open(id)).question.key).toBe(key);
    // The Owner sees that somebody is on it, and isn't asked.
    const asOwner = await open(id, "", owner);
    expect([asOwner.question, asOwner.openedByOther.name]).toEqual([undefined, expect.any(String)]);
    expect(await messages(id)).toEqual([]);
    expect((await raw(id)).updatedAt).toEqual(before.updatedAt);

    ok(await answer(id, key, { answer: "not_sent", followUp: undefined }), 201);
    // Mongoose's own version counter aside.
    const { openMessages: _, ...after } = await raw(id);
    expect(after).toEqual({ ...before, __v: after.__v });
    expect((await list()).questions.some((question: { key: string }) => question.key === key)).toBe(false);
    expect(await messages(id)).toEqual([]);
  });

  it("Yes: the message, the contact and the next follow-up in one save, and the row goes", async () => {
    const id = await addBuyer("Sent Buyer", { nextAction: "Call", nextActionAt: midday(-1) });
    const { message } = await open(id);
    const key = crypto.randomUUID();
    ok(await opened(id, { key, words: message.text }), 201);
    const { suggested, current } = message.followUp;
    ok(await answer(id, key, { followUp: { choice: "set", nextAction: suggested.nextAction, nextActionAt: suggested.at, seen: current } }), 201);
    const [logged] = await messages(id);
    expect(logged.message).toEqual({ channel: "whatsapp", purpose: "follow_up", body: message.text, status: "logged_by_rep", draftSource: "template", edited: false });
    const buyer = await raw(id);
    expect([buyer.nextAction, buyer.nextActionAt!.toISOString(), buyer.stage]).toEqual([suggested.nextAction, suggested.at, "enquiry"]);
    expect(buyer.lastContactAt).toBeTruthy();
    const { rows } = await list();
    expect(rows.some((row: { buyer: { id: string } }) => row.buyer.id === id)).toBe(false);
    expect((await open(id)).happened).toMatch(/ sent a message at /);
  });

  it("two taps, and two at once, make one record", async () => {
    const id = await addBuyer("Twice Buyer");
    const key = crypto.randomUUID();
    ok(await opened(id, { key }), 201);
    const both = await Promise.all([answer(id, key), answer(id, key)]);
    const third = await answer(id, key);
    const ids = [...both, third].map((res) => ok(res, 201).eventId);
    expect(new Set(ids).size).toBe(1);
    expect(await messages(id)).toHaveLength(1);
    // The phone's own late "opened" doesn't ask again.
    ok(await opened(id, { key }), 201);
    expect((await open(id)).question).toBeUndefined();
  });

  it("when the network failed as the link opened, the phone's own copy is logged", async () => {
    const id = await addBuyer("Offline Buyer");
    const key = crypto.randomUUID();
    const missing = await answer(id, key);
    expect(missing.status).toBe(409);
    const openedAt = new Date(Date.now() - 60_000).toISOString();
    const message = { ...words, purpose: "first_contact", openedAt };
    expect((await answer(id, key, { message: { ...message, openedAt: midday(-9) } })).status).toBe(400);
    ok(await answer(id, key, { message }), 201);
    expect((await raw(id)).lastContactAt!.toISOString()).toBe(openedAt);
  });

  it("a later follow-up is kept unless the person replaces the one they saw (3.4)", async () => {
    const id = await addBuyer("Planned Buyer", { nextAction: "Send the plan", nextActionAt: midday(9) });
    expect((await open(id)).message.followUp.chosen).toBe("keep");
    const key = crypto.randomUUID();
    ok(await opened(id, { key }), 201);
    const refused = await answer(id, key, { followUp: { choice: "none" } });
    expect([refused.status, refused.body.message]).toEqual([409, "follow_up_changed"]);
    expect(await messages(id)).toEqual([]);
    expect((await open(id)).question.key).toBe(key);
    ok(await answer(id, key), 201);
    const buyer = await raw(id);
    expect([buyer.nextAction, buyer.nextActionAt!.toISOString()]).toEqual(["Send the plan", midday(9)]);
  });

  it("an account number the person chose to send isn't kept; a phone number is", async () => {
    const id = await addBuyer("Numbers Buyer");
    const key = crypto.randomUUID();
    ok(await opened(id, { key, words: "Pay to account number 0123456789 GTBank or call 0803 555 0100", edited: true }), 201);
    expect(JSON.stringify((await raw(id)).openMessages)).not.toContain("0123456789");
    ok(await answer(id, key), 201);
    const [{ message }] = await messages(id);
    expect(message.body).not.toContain("0123456789");
    expect(message.body).toContain("0803 555 0100");
  });

  it("an instalment reminder is kept with its sale and instalments, and rests the row", async () => {
    const { id, saleId } = await owing("Reminded Buyer");
    const key = crypto.randomUUID();
    ok(await opened(id, { key, purpose: "instalment_overdue" }), 201);
    expect(String((await raw(id)).openMessages![0].saleId)).toBe(saleId);
    ok(await answer(id, key), 201);
    expect((await list()).rows.some((row: { buyer: { id: string } }) => row.buyer.id === id)).toBe(false);
    const { overdue } = ok(await ada.get("/api/v1/collections"));
    expect(overdue.items.some((item: { buyer: { id: string } }) => item.buyer.id === id)).toBe(true);
  });
});

describe("I didn't send this (15 §8.3)", () => {
  it("keeps the message, marks it once, and puts back the contact and follow-up", async () => {
    const id = await addBuyer("Undo Buyer", { nextAction: "Call", nextActionAt: midday(-1) });
    const { current, suggested } = (await open(id)).message.followUp;
    const key = crypto.randomUUID();
    ok(await opened(id, { key }), 201);
    const { eventId } = ok(await answer(id, key, { followUp: { choice: "set", nextAction: suggested.nextAction, nextActionAt: suggested.at, seen: current } }), 201);
    const undo = (agent = ada) => agent.post(`/api/v1/buyers/${id}/messages/${eventId}/not-sent`).send();
    expect((await undo(bola)).status).toBe(404);
    expect(ok(await undo(), 201)).toEqual({ restored: true });
    expect(ok(await undo(), 201)).toEqual({ restored: false });
    const buyer = await raw(id);
    expect([buyer.lastContactAt, buyer.nextAction, buyer.nextActionAt!.toISOString()]).toEqual([undefined, "Call", midday(-1)]);
    const [{ message }] = await messages(id);
    expect(message.notSent).toEqual({ at: expect.any(String), by: expect.any(String) });
    // It counts for nothing: the row is back.
    expect((await list()).rows.some((row: { buyer: { id: string } }) => row.buyer.id === id)).toBe(true);
    expect((await open(id)).happened).toBeUndefined();
  });

  it("changes nothing that somebody has changed since", async () => {
    const id = await addBuyer("Changed Since", { nextAction: "Call", nextActionAt: midday(-1) });
    const key = crypto.randomUUID();
    ok(await opened(id, { key }), 201);
    const { eventId } = ok(await answer(id, key, { followUp: { choice: "none" } }), 201);
    ok(await owner.patch(`/api/v1/buyers/${id}/next-action`).send({ nextAction: "Owner's plan", nextActionAt: midday(4) }));
    ok(await owner.post(`/api/v1/buyers/${id}/calls`).send({ direction: "outbound", outcome: "answered", startedAt: new Date().toISOString() }), 201);
    const before = await raw(id);
    ok(await ada.post(`/api/v1/buyers/${id}/messages/${eventId}/not-sent`).send(), 201);
    const after = await raw(id);
    expect([after.lastContactAt, after.nextAction, after.nextActionAt]).toEqual([before.lastContactAt, before.nextAction, before.nextActionAt]);
  });

  it("two messages, both taken back: the last contact goes back past both", async () => {
    const id = await addBuyer("Both Back");
    const events: string[] = [];
    for (let n = 0; n < 2; n++) {
      const key = crypto.randomUUID();
      ok(await opened(id, { key }), 201);
      events.push(ok(await answer(id, key), 201).eventId);
    }
    for (const eventId of events) ok(await ada.post(`/api/v1/buyers/${id}/messages/${eventId}/not-sent`).send(), 201);
    expect((await raw(id)).lastContactAt).toBeUndefined();
  });
});

describe("a buyer who asked not to be contacted (15 §5)", () => {
  it("no number, link or draft in any answer, even asked directly, and an open question can still be answered", async () => {
    const id = await addBuyer("Opted Out", { nextAction: "Call", nextActionAt: midday(-1) });
    const key = crypto.randomUUID();
    ok(await opened(id, { key, words: "The drafted words" }), 201);
    const number = (await raw(id)).phoneE164!;
    await optOut(id);
    const answers = [
      await ada.get(`/api/v1/daily-list/buyers/${id}`),
      await ada.get(`/api/v1/daily-list/buyers/${id}?purpose=follow_up&language=en`),
      await ada.get("/api/v1/daily-list"),
      await opened(id),
      await opened(id, { channel: "copied" }),
      await answer(id, key),
    ];
    expect(answers.map((res) => res.status)).toEqual([200, 200, 200, 409, 409, 201]);
    expect(answers[3].body.description).toBe("This buyer has just been marked not to be contacted. Please don't send it.");
    for (const res of answers) {
      const text = JSON.stringify(res.body);
      expect(text).not.toContain(number.slice(1));
      expect(text).not.toContain("The drafted words");
      if (res !== answers[2]) expect(text).not.toMatch(/wa\.me|sms:|Good day/);
    }
    expect(answers[0].body.data.message).toBeUndefined();
  });
});

describe("who may, and what never changes", () => {
  it("another rep and another company get 404 on every route", async () => {
    const id = await addBuyer("Private Buyer");
    const key = crypto.randomUUID();
    ok(await opened(id, { key }), 201);
    const { eventId } = ok(await answer(id, key), 201);
    for (const agent of [bola, outsider]) {
      expect((await opened(id, {}, agent)).status).toBe(404);
      expect((await answer(id, crypto.randomUUID(), { message: { ...words, openedAt: new Date().toISOString() } }, agent)).status).toBe(404);
      expect((await agent.post(`/api/v1/buyers/${id}/messages/${eventId}/not-sent`).send()).status).toBe(404);
    }
    expect(await messages(id)).toHaveLength(1);
  });

  it("no payment, ledger entry, sale, balance or stage changes on any of these routes", async () => {
    const { id } = await owing("Digest Buyer");
    const before = await moneyDigest();
    expect(before.names).toEqual(expect.arrayContaining(["ledgerentries", "saleaccounts", "sales"]));
    const { message } = await open(id);
    await list();
    const keys = [crypto.randomUUID(), crypto.randomUUID()];
    ok(await opened(id, { key: keys[0], purpose: message.purpose, words: message.text }), 201);
    ok(await answer(id, keys[0], { answer: "not_sent", followUp: undefined }), 201);
    ok(await opened(id, { key: keys[1], purpose: message.purpose, words: message.text }), 201);
    const { eventId } = ok(await answer(id, keys[1], { followUp: { choice: "none" } }), 201);
    ok(await ada.post(`/api/v1/buyers/${id}/messages/${eventId}/not-sent`).send(), 201);
    ok(await ada.patch(`/api/v1/buyers/${id}/switches`).send({ paymentRemindersPausedUntil: midday(2), pauseReason: "Travelling" }));
    ok(await ada.patch(`/api/v1/buyers/${id}/next-action`).send({ nextAction: "Call", nextActionAt: midday(2) }));
    ok(await ada.post(`/api/v1/buyers/${id}/calls`).send({ direction: "outbound", outcome: "answered", startedAt: new Date().toISOString() }), 201);
    expect(await moneyDigest()).toEqual(before);
  });
});
