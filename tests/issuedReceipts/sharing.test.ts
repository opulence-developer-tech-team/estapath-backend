import crypto from "node:crypto";
import mongoose, { Types } from "mongoose";
import request from "supertest";
import TestAgent from "supertest/lib/agent";
import { beforeAll, describe, expect, it } from "vitest";
import app from "../../src/app";
import { AiRun } from "../../src/aiRun/entity";
import { AuditEvent } from "../../src/auditEvent/entity";
import { AuditAction } from "../../src/auditEvent/enum";
import { Buyer } from "../../src/buyer/entity";
import { MESSAGE_LIMITS } from "../../src/buyerMessage/constants";
import { playbookConfig } from "../../src/config/playbook";
import { IListedReceipt, IPublicIssuedReceipt, IReceiptToTell } from "../../src/issuedReceipt/interface";
import { receiptsToTell } from "../../src/issuedReceipt/telling";
import { PaperBuyer, paperMessage } from "../../src/issuedReceipt/words";
import { IOrganization } from "../../src/organization/interface";
import { maskSensitive } from "../../src/receipt/privacy";
import { PaperPurpose } from "../../src/timeline/enum";
import { IUser } from "../../src/user/interface";
import { requestContext } from "../../src/utils/requestContext";
import { zonedTime } from "../../src/utils/zonedTime";
import { inviteSalesRep, signUpVerified } from "../helpers/api";

// 17 §A2 and §A6: sharing a receipt from the person's own phone, and telling
// the buyer when the one they hold is no longer true.
const M = 1_000_000 * 100;
const inDays = (days: number) => zonedTime.addCalendarDays(zonedTime.calendarDate(new Date(), "Africa/Lagos"), days);
const ok = <T extends { status: number; body: any }>(res: T, status = 200) => {
  expect(res.status, res.body.description).toBe(status);
  return res.body.data;
};

let owner: TestAgent;
let ada: TestAgent;
let adaId: string;
let bayo: TestAgent;
let bayoId: string;
let outsider: TestAgent;
let orgId: string;
let estateId: string;
let phone = 6_200_000;
let plot = 0;

const inOrg = <T>(fn: () => PromiseLike<T>) => requestContext.runInOrganization(new Types.ObjectId(orgId), async () => await fn());
const addBuyer = async (name: string, body: Record<string, unknown> = {}) =>
  ok(await owner.post("/api/v1/buyers").send({ name, phone: `0807${++phone}`, source: "referral", assignedUserId: adaId, ...body }), 201).buyer.id as string;
const sell = async (buyerId: string) => {
  const { unit } = ok(await owner.post("/api/v1/units").send({ estateId, label: `S-${++plot}`, type: "plot", size: { value: 500, unit: "sqm" }, priceMinor: 10 * M }), 201);
  const terms = { depositType: "fixed", depositMinor: 1 * M, instalmentCount: 3, instalmentAmountRule: "equal_split" };
  return ok(await owner.post("/api/v1/sales").send({ buyerId, unitId: unit.id, saleDate: inDays(-10), firstDueDate: inDays(30), terms }), 201).sale.id as string;
};
// A confirmed payment of 500,000 held for the buyer, and its receipt.
const paid = async (buyerId: string, extra: Record<string, unknown> = {}) => {
  const { payment } = ok(await owner.post("/api/v1/payments").send({ buyerId, amountMinor: 0.5 * M, paidAt: inDays(0), method: "bank_transfer", senderName: "Payer", reference: `REF-${++plot}`, confirmDuplicate: true, ...extra }), 201);
  ok(await owner.post(`/api/v1/payments/${payment.id}/confirm`).send({}));
  return payment.id as string;
};
const make = async (paymentId: string, agent = owner) => ok(await agent.post(`/api/v1/payments/${paymentId}/issued-receipts`).send({}), 201).receipt as IPublicIssuedReceipt;
const reverse = async (paymentId: string, amountMinor: number) => ok(await owner.post(`/api/v1/payments/${paymentId}/reverse`).send({ amountMinor, reason: "Bank recall" }));

const paper = (receipt: IPublicIssuedReceipt, extra: Record<string, unknown> = {}) => ({
  purpose: "payment_receipt", channel: "shared", words: `Payment receipt ${receipt.number}.`, source: "template", edited: false, issuedReceiptId: receipt.id, ...extra,
});
const opened = (buyerId: string, key: string, body: Record<string, unknown>, agent = ada) => agent.post(`/api/v1/buyers/${buyerId}/messages/opened`).send({ key, ...body });
const answer = (buyerId: string, key: string, body: Record<string, unknown> = {}, agent = ada) => agent.post(`/api/v1/buyers/${buyerId}/messages/answer`).send({ key, answer: "sent", followUp: { choice: "keep" }, ...body });
const send = async (buyerId: string, body: Record<string, unknown>, agent = ada) => {
  const key = crypto.randomUUID();
  ok(await opened(buyerId, key, body, agent), 201);
  return ok(await answer(buyerId, key, {}, agent), 201).eventId as string;
};

const numbers = (rows: IReceiptToTell[]) => rows.map((row) => row.number);
const onPayment = async (id: string, agent = owner) => numbers(ok(await agent.get(`/api/v1/payments/${id}`)).receiptsToTell);
const onBuyer = async (id: string, agent = owner) => numbers(ok(await agent.get(`/api/v1/buyers/${id}`)).receiptsToTell);
const today = async (agent = ada) => ok(await agent.get("/api/v1/daily-list"));
const onToday = async (buyerId: string, agent = ada) => numbers((await today(agent)).receiptsToTell.filter((row: IReceiptToTell) => row.buyer.id === buyerId));
const everywhere = async (buyerId: string, paymentId: string) => [await onPayment(paymentId), await onBuyer(buyerId), await onToday(buyerId)];
const events = async (id: string, agent = owner) => ok(await agent.get(`/api/v1/buyers/${id}/timeline`)).events as Record<string, any>[];
const listed = async (paymentId: string, agent = owner) => ok(await agent.get(`/api/v1/payments/${paymentId}/issued-receipts`)).receipts as IListedReceipt[];

beforeAll(async () => {
  const account = await signUpVerified({ organizationName: "Palm Homes" });
  owner = account.agent;
  orgId = account.organization.id;
  const first = await inviteSalesRep(owner);
  ada = first.agent;
  adaId = first.user.id;
  const second = await inviteSalesRep(owner);
  bayo = second.agent;
  bayoId = second.user.id;
  outsider = (await signUpVerified({ organizationName: "Other Homes" })).agent;
  estateId = ok(await owner.post("/api/v1/estates").send({ name: "Palm Grove", location: { area: "Lekki", city: "Lagos" } }), 201).estate.id;
}, 60_000);

describe("sharing a receipt (17 §A6)", () => {
  it("nothing is recorded until the person says Yes; Not sent, or no answer, records nothing", async () => {
    const id = await addBuyer("Amaka Obi");
    const receipt = await make(await paid(id), ada);
    const key = crypto.randomUUID();
    ok(await opened(id, key, paper(receipt)), 201);
    const isMessage = (event: Record<string, any>) => event.kind === "conversation_message";
    expect((await events(id)).filter(isMessage)).toEqual([]);
    // Asked again on Today, as any message is.
    expect((await today()).questions).toContainEqual(expect.objectContaining({ key, purpose: "payment_receipt", channel: "shared" }));
    ok(await answer(id, key, { answer: "not_sent", followUp: undefined }), 201);
    expect((await events(id)).filter(isMessage)).toEqual([]);

    // Yes, twice from two devices: one message.
    const again = crypto.randomUUID();
    ok(await opened(id, again, paper(receipt)), 201);
    await Promise.all([answer(id, again), answer(id, again)]);
    const [message, ...more] = (await events(id)).filter(isMessage);
    expect(more).toEqual([]);
    expect(message).toMatchObject({ message: { purpose: "payment_receipt", channel: "shared" }, receipt: { id: receipt.id, number: receipt.number } });
    expect((await inOrg(() => Buyer.findById(id).lean()))!.lastContactAt).toBeTruthy();
    const audit = await inOrg(() => AuditEvent.find({ action: AuditAction.IssuedReceiptShared, entityId: receipt.id }).lean());
    expect(audit).toHaveLength(1);
    expect(audit[0].details).toMatchObject({ number: receipt.number, buyerId: id, channel: "shared" });
    expect(JSON.stringify(audit)).not.toContain("Amaka");
  });

  it("the timeline shows the number from the receipt, even when the person's words lost it", async () => {
    const id = await addBuyer("Edited Words");
    const receipt = await make(await paid(id));
    await send(id, paper(receipt, { channel: "whatsapp", edited: true, words: `See ${receipt.number} 15 June` }));
    const [event] = (await events(id)).filter((row) => row.kind === "conversation_message");
    expect(event.message.body).toContain("[number removed]");
    expect(event.receipt.number).toBe(receipt.number);
  });

  it("leaves the debt's row, the reminders and the next follow-up as they were", async () => {
    const id = await addBuyer("Owing Buyer");
    await sell(id);
    ok(await owner.patch(`/api/v1/buyers/${id}/switches`).send({ paymentReminders: true }));
    const at = new Date(Date.now() + 5 * 86_400_000).toISOString();
    await inOrg(() => Buyer.updateOne({ _id: id }, { $set: { nextAction: "Call about the survey", nextActionAt: new Date(at) } }));
    const receipt = await make(await paid(id));
    const row = async () => {
      const list = await today();
      return [...list.rows, ...list.laterToday].find((item: any) => item.buyer.id === id);
    };
    const before = await row();
    const { buyer: was } = ok(await owner.get(`/api/v1/buyers/${id}`));
    await send(id, paper(receipt));
    expect(await row()).toEqual(before);
    const { buyer: now } = ok(await owner.get(`/api/v1/buyers/${id}`));
    expect([now.nextAction, now.nextActionAt]).toEqual([was.nextAction, was.nextActionAt]);
    const collections = ok(await owner.get("/api/v1/metrics/collections"));
    expect(JSON.stringify(collections)).not.toContain("payment_receipt");

    const key = crypto.randomUUID();
    ok(await opened(id, key, paper(receipt)), 201);
    const moved = await answer(id, key, { followUp: { choice: "set", nextAction: "Ask again", nextActionAt: at } });
    expect(moved.status).toBe(400);
  });

  it("a buyer who asked not to be contacted: only with the tick, each time, and it opens nothing else", async () => {
    const id = await addBuyer("Opted Out");
    const receipt = await make(await paid(id));
    await inOrg(() => Buyer.updateOne({ _id: id }, { $set: { optedOut: true, optedOutAt: new Date(Date.now() - 60_000) } }));
    // Always made and downloaded; the screen is told to ask.
    expect((await listed(receipt.paymentId, ada))[0].message).toMatchObject({ optedOut: true, purpose: "payment_receipt" });
    expect((await ada.get(`/api/v1/issued-receipts/${receipt.id}/file`)).status).toBe(200);

    for (const channel of ["shared", "whatsapp", "sms", "copied"]) expect((await opened(id, crypto.randomUUID(), paper(receipt, { channel }))).status).toBe(409);
    // From the phone, when the server never heard of the opening.
    const typed = { ...paper(receipt), openedAt: new Date().toISOString() };
    expect((await answer(id, crypto.randomUUID(), { message: typed })).status).toBe(409);
    expect((await events(id)).filter((event) => event.kind === "conversation_message")).toEqual([]);

    await send(id, paper(receipt, { channel: "whatsapp", buyerAsked: true }));
    ok(await answer(id, crypto.randomUUID(), { message: { ...typed, buyerAsked: true } }), 201);
    const sent = (await events(id)).filter((event) => event.kind === "conversation_message");
    expect(sent.map((event) => event.message.buyerAsked)).toEqual([true, true]);
    expect(sent.every((event) => event.actorUserId === adaId && event.occurredAt)).toBe(true);
    // Asked again the next time, and no other message goes.
    expect((await opened(id, crypto.randomUUID(), paper(receipt))).status).toBe(409);
    const followUp = { purpose: "follow_up", channel: "whatsapp", words: "Hello", source: "template", edited: false };
    expect((await opened(id, crypto.randomUUID(), followUp)).status).toBe(409);
    expect((await opened(id, crypto.randomUUID(), { ...followUp, buyerAsked: true })).status).toBe(400);
  });

  it("the tick is not kept for a buyer who never asked not to be contacted", async () => {
    const id = await addBuyer("No Tick Needed");
    await send(id, paper(await make(await paid(id)), { buyerAsked: true }));
    expect((await events(id)).find((event) => event.kind === "conversation_message")!.message.buyerAsked).toBeUndefined();
  });

  it("only this buyer's receipt, only a true one, only the newest", async () => {
    const id = await addBuyer("Own Receipt");
    const other = await make(await paid(await addBuyer("Someone Else")));
    expect((await opened(id, crypto.randomUUID(), paper(other))).status).toBe(404);
    expect((await answer(id, crypto.randomUUID(), { message: { ...paper(other), openedAt: new Date().toISOString() } })).status).toBe(404);

    const receipt = await make(await paid(id));
    expect((await opened(id, crypto.randomUUID(), paper(receipt, { purpose: "receipt_not_valid", channel: "whatsapp" }))).status).toBe(409);
    await reverse(receipt.paymentId, 0.1 * M);
    expect((await opened(id, crypto.randomUUID(), paper(receipt))).status).toBe(409);
    const newer = await make(receipt.paymentId);
    ok(await opened(id, crypto.randomUUID(), paper(newer)), 201);
  });

  it("a paper names its receipt, no other message does, and only a file is shared", async () => {
    const id = await addBuyer("Shapes");
    const receipt = await make(await paid(id));
    const plain = { purpose: "follow_up", channel: "whatsapp", words: "Hello", source: "template", edited: false };
    for (const body of [paper(receipt, { issuedReceiptId: undefined }), { ...plain, issuedReceiptId: receipt.id }, { ...plain, channel: "shared" }, paper(receipt, { purpose: "receipt_not_valid" })]) {
      expect((await opened(id, crypto.randomUUID(), body)).status).toBe(400);
    }
    // No AI words one.
    expect((await ada.post(`/api/v1/buyers/${id}/message-drafts`).send({ purpose: "payment_receipt", language: "en" })).status).toBe(400);
  });

  it("a landline gets the file, not a text", async () => {
    const id = await addBuyer("Landline Buyer", { phone: "02012345678" });
    const receipt = await make(await paid(id));
    const [{ message }] = await listed(receipt.paymentId);
    expect(message!.phoneE164).toBeTruthy();
    expect([message!.whatsapp, message!.sms]).toEqual([undefined, undefined]);
    expect((await opened(id, crypto.randomUUID(), paper(receipt, { channel: "whatsapp" }))).status).toBe(409);
    await send(id, paper(receipt));
  });
});

describe("a receipt that is no longer true (17 §A2, correction 4)", () => {
  it("nobody is warned about one that was never shared", async () => {
    const id = await addBuyer("Never Shared");
    const paymentId = await paid(id);
    const receipt = await make(paymentId);
    ok(await opened(id, crypto.randomUUID(), paper(receipt)), 201);
    await reverse(paymentId, 0.1 * M);
    expect(await everywhere(id, paymentId)).toEqual([[], [], []]);
  });

  it("part reversed: said straight away, on the payment, the buyer and Today, until the new receipt is shared", async () => {
    const id = await addBuyer("Part Reversed");
    const paymentId = await paid(id);
    const old = await make(paymentId);
    await send(id, paper(old));
    expect(await everywhere(id, paymentId)).toEqual([[], [], []]);
    const after = await reverse(paymentId, 0.1 * M);
    expect(after.receiptsToTell).toEqual([{ id: old.id, paymentId, number: old.number, buyer: { id, name: "Part Reversed" }, canReplace: true }]);
    expect(await everywhere(id, paymentId)).toEqual([[old.number], [old.number], [old.number]]);

    // Made but not shared: still to be told.
    const newer = await make(paymentId);
    expect(await onToday(id)).toEqual([old.number]);
    expect((await listed(paymentId)).map((receipt) => [receipt.number, receipt.needsTelling, receipt.message?.purpose])).toEqual([[newer.number, false, "payment_receipt"], [old.number, true, "receipt_not_valid"]]);
    await send(id, paper(newer));
    expect(await everywhere(id, paymentId)).toEqual([[], [], []]);

    // The new one stops being true in its turn.
    await reverse(paymentId, 0.1 * M);
    expect(await everywhere(id, paymentId)).toEqual([[newer.number], [newer.number], [newer.number]]);
  });

  it("fully reversed: ended by the \"no longer valid\" message, and back when it wasn't sent", async () => {
    const id = await addBuyer("Fully Reversed");
    const paymentId = await paid(id);
    const receipt = await make(paymentId);
    await send(id, paper(receipt));
    expect((await reverse(paymentId, 0.5 * M)).receiptsToTell[0].canReplace).toBe(false);
    const message = (await listed(paymentId))[0].message!;
    const words = message.texts.find((text) => text.code === "en")!.text;
    expect(words).toContain(`Payment receipt ${receipt.number} is no longer valid. Please contact us.`);
    const eventId = await send(id, paper(receipt, { purpose: "receipt_not_valid", channel: "whatsapp", words }));
    expect(await everywhere(id, paymentId)).toEqual([[], [], []]);
    expect((await events(id)).find((event) => event.id === eventId)).toMatchObject({ actorUserId: adaId, receipt: { number: receipt.number }, message: { purpose: "receipt_not_valid" } });

    ok(await ada.post(`/api/v1/buyers/${id}/messages/${eventId}/not-sent`).send({}), 201);
    expect(await everywhere(id, paymentId)).toEqual([[receipt.number], [receipt.number], [receipt.number]]);

    // "I've told them": on the timeline and in the log, with who and when.
    ok(await ada.post(`/api/v1/issued-receipts/${receipt.id}/told`).send({}), 201);
    expect(await everywhere(id, paymentId)).toEqual([[], [], []]);
    const [told] = (await events(id)).filter((event) => event.eventType === "told_receipt_invalid");
    expect(told).toMatchObject({ actorUserId: adaId, receipt: { number: receipt.number } });
    expect(new Date(told.occurredAt).getTime()).toBeGreaterThan(Date.now() - 60_000);
    // Tapped again: one line.
    ok(await ada.post(`/api/v1/issued-receipts/${receipt.id}/told`).send({}), 201);
    expect((await events(id)).filter((event) => event.eventType === "told_receipt_invalid")).toHaveLength(1);
    expect(await inOrg(() => AuditEvent.countDocuments({ action: AuditAction.IssuedReceiptTold, entityId: receipt.id }))).toBe(2);
  });

  it("the receipt they hold wasn't sent after all: nothing to tell", async () => {
    const id = await addBuyer("Wrong Chat");
    const paymentId = await paid(id);
    const eventId = await send(id, paper(await make(paymentId)));
    await reverse(paymentId, 0.5 * M);
    expect(await onBuyer(id)).toHaveLength(1);
    ok(await ada.post(`/api/v1/buyers/${id}/messages/${eventId}/not-sent`).send({}), 201);
    expect(await everywhere(id, paymentId)).toEqual([[], [], []]);
  });

  it("rejected after it was confirmed", async () => {
    const id = await addBuyer("Rejected Later");
    const paymentId = await paid(id);
    const receipt = await make(paymentId);
    await send(id, paper(receipt));
    const { payment } = ok(await owner.get(`/api/v1/payments/${paymentId}`));
    const after = ok(await owner.post(`/api/v1/payments/${paymentId}/reject`).send({ supersedesEventId: payment.currentVerificationEventId, reason: "Fake receipt" }));
    expect(after.receiptsToTell).toMatchObject([{ number: receipt.number, canReplace: false }]);
    expect(await everywhere(id, paymentId)).toEqual([[receipt.number], [receipt.number], [receipt.number]]);
  });

  it("moved to another rep's buyer: the first buyer's rep and the Owner are told, the new rep learns nothing", async () => {
    const id = await addBuyer("Moved From");
    const newId = await addBuyer("Moved To", { assignedUserId: bayoId });
    const paymentId = await paid(id);
    const receipt = await make(paymentId);
    await send(id, paper(receipt));
    const { payment } = ok(await owner.get(`/api/v1/payments/${paymentId}`));
    const moved = await owner.post(`/api/v1/payments/${paymentId}/match`).send({ buyerId: newId, supersedesEventId: payment.currentMatchEventId, reason: "Matched to the wrong buyer" });
    expect(ok(moved).receiptsToTell).toMatchObject([{ number: receipt.number, buyer: { id }, canReplace: false }]);
    expect(await onBuyer(id, ada)).toEqual([receipt.number]);
    expect(await onToday(id)).toEqual([receipt.number]);
    expect(await onPayment(paymentId, bayo)).toEqual([]);
    expect((await today(bayo)).receiptsToTell).toEqual([]);
    expect((await bayo.post(`/api/v1/issued-receipts/${receipt.id}/told`).send({})).status).toBe(404);
    expect((await outsider.post(`/api/v1/issued-receipts/${receipt.id}/told`).send({})).status).toBe(404);
    expect((await request(app).post(`/api/v1/issued-receipts/${receipt.id}/told`).send({})).status).toBe(401);
    expect(await onToday(id)).toEqual([receipt.number]);

    // The buyer moves to the other rep: it is theirs to tell now.
    ok(await owner.patch(`/api/v1/buyers/${id}/assignment`).send({ assignedUserId: bayoId }));
    expect(await onToday(id)).toEqual([]);
    expect(await onToday(id, bayo)).toEqual([receipt.number]);
    // With no rep, it is the Owner's; and it goes after 60 days.
    ok(await owner.patch(`/api/v1/buyers/${id}/assignment`).send({ assignedUserId: null }));
    expect(await onToday(id, bayo)).toEqual([]);
    expect(await onToday(id, owner)).toEqual([receipt.number]);
    const after = (days: number) => inOrg(async () => numbers(await receiptsToTell.lately(new Date(Date.now() + days * 86_400_000))));
    expect(await after(59)).toContain(receipt.number);
    expect(await after(61)).toEqual([]);
    expect(await onBuyer(id)).toEqual([receipt.number]);
  });

  it("nothing is recorded for one that is still true", async () => {
    const id = await addBuyer("Still True");
    const receipt = await make(await paid(id));
    await send(id, paper(receipt));
    ok(await ada.post(`/api/v1/issued-receipts/${receipt.id}/told`).send({}), 201);
    expect((await events(id)).filter((event) => event.eventType === "told_receipt_invalid")).toEqual([]);
    expect((await request(app).post(`/api/v1/issued-receipts/${receipt.id}/told`)).status).toBe(401);
  });

  it("finding them reads no collection from end to end", async () => {
    const plans: string[] = [];
    mongoose.set("debug", (collection: string, method: string, ...args: any[]) => {
      if (collection === "issuedreceipts" && method === "aggregate") plans.push(JSON.stringify(args[0]));
    });
    await today();
    mongoose.set("debug", false);
    expect(plans).toHaveLength(1);
    const real = await inOrg(() => receiptsToTell.lately(new Date()));
    expect(real.length).toBeGreaterThan(0);
    const { IssuedReceipt } = await import("../../src/issuedReceipt/entity");
    let pipeline: Record<string, unknown>[] = [];
    mongoose.set("debug", (_: string, method: string, stages: Record<string, unknown>[]) => {
      if (method === "aggregate") pipeline = stages;
    });
    await inOrg(() => receiptsToTell.lately(new Date()));
    mongoose.set("debug", false);
    const plan = JSON.stringify(await IssuedReceipt.collection.aggregate(pipeline).explain("executionStats"));
    expect(plan).not.toContain("COLLSCAN");
    const scans = [...plan.matchAll(/"collectionScans":(?:\{"\$numberLong":")?(\d+)/g)].map((match) => Number(match[1]));
    expect(scans.length).toBeGreaterThanOrEqual(4);
    expect(scans.every((count) => count === 0)).toBe(true);
  });
});

describe("the words (17 §A3, §A6, correction 1)", () => {
  it("in both languages the number, every date and every amount survive the filter", async () => {
    const id = await addBuyer("Ṣadé Adéọlá");
    const saleId = await sell(id);
    const amounts = [1 * M, 12_345_678_900, 77_777_777_00, 100, 5 * M];
    const texts: { text: string; number: string }[] = [];
    for (const [index, amountMinor] of amounts.entries()) {
      const paymentId = await paid(id, { amountMinor, paidAt: inDays(-index), ...(index === 0 && { saleId }) });
      const receipt = await make(paymentId);
      texts.push(...(await listed(paymentId))[0].message!.texts.map(({ text }) => ({ text, number: receipt.number })));
      await send(id, paper(receipt));
      await reverse(paymentId, amountMinor > 100 ? 100 : amountMinor);
      const told = (await listed(paymentId)).find((row) => row.id === receipt.id)!.message!;
      expect(told.purpose).toBe("receipt_not_valid");
      texts.push(...told.texts.map(({ text }) => ({ text, number: receipt.number })));
      if (amountMinor > 100) {
        const newer = await make(paymentId);
        texts.push(...(await listed(paymentId))[0].message!.texts.map(({ text }) => ({ text, number: newer.number })));
      }
    }
    expect(texts).toHaveLength(28);
    for (const { text, number } of texts) {
      expect(maskSensitive(text, { keepPhones: true })).toEqual({ text, removed: 0 });
      expect(maskSensitive(text)).toEqual({ text, removed: 0 });
      expect(text).toContain(number);
      expect(text).not.toMatch(/\{\{|undefined/);
      expect(text).toContain("Palm Homes");
    }
  }, 60_000);

  it("the longest names there can be still fit in one message", () => {
    const organization = { name: "C".repeat(120), country: "NG", timezone: "Africa/Lagos" } as IOrganization;
    const buyer = { _id: new Types.ObjectId(), name: "B".repeat(30), phoneE164: "+2348035550142", optedOut: false } as PaperBuyer;
    const row = (label: string, value: string) => ({ label, value });
    const big = "₦90,071,992,547,409.91";
    const longest = {
      forLine: "", title: "Payment receipt", number: "482-930-716", madeOn: "28 September 2026", replaces: "This replaces receipt 482-930-716.", amount: big, amountInWords: "", company: { name: "" },
      rows: [row("Received from", "B".repeat(120)), row("Paid on", "28 September 2026"), row("Paid by", "Bank transfer"), row("Payment reference", "R".repeat(100)), row("For", `${"U".repeat(40)}, ${"E".repeat(120)}`), row("Paid ahead, held for you", big), row("Paid back to you", `${big} on 28 September 2026`), row("Left to pay on 28 September 2026", big), row("Confirmed by", "N".repeat(60))],
      notes: ["This is a receipt for a payment. It is not a tax invoice or a proof of ownership."],
    };
    for (const { text } of paperMessage(PaperPurpose.PaymentReceipt, longest, buyer, { firstName: "F".repeat(30) } as IUser, organization).texts) expect(text.length).toBeLessThanOrEqual(MESSAGE_LIMITS.paperText);
  });

  it("no template tells of anything but this buyer's own paper", () => {
    for (const languages of Object.values(playbookConfig.get("NG")!.papers)) {
      for (const text of Object.values(languages)) expect(text).toMatch(/^\{\{buyer\}\}, /);
    }
  });
});

it("nothing here changes a payment, a sale, a balance or a stage, or asks an AI", async () => {
  const id = await addBuyer("Money Stays");
  await sell(id);
  const paymentId = await paid(id);
  await reverse(paymentId, 0.1 * M);
  const money = async () => {
    const rest = [];
    for (const name of ["payments", "paymentevents", "paymentstates", "ledgerentries", "sales", "saleaccounts", "instalments"]) rest.push(await mongoose.connection.db!.collection(name).find().sort({ _id: 1 }).toArray());
    rest.push(await mongoose.connection.db!.collection("buyers").find().project({ stage: 1, stageChangedAt: 1, hasSale: 1 }).sort({ _id: 1 }).toArray());
    return JSON.stringify(rest);
  };
  const before = await money();
  const receipt = await make(paymentId);
  await send(id, paper(receipt));
  await listed(paymentId);
  ok(await ada.post(`/api/v1/issued-receipts/${receipt.id}/told`).send({}), 201);
  expect(await money()).toBe(before);
  expect(await inOrg(() => AiRun.countDocuments({}))).toBe(0);
});
