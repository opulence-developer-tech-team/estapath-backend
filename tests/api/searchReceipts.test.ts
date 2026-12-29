import crypto from "crypto";
import { beforeAll, describe, expect, it } from "vitest";
import TestAgent from "supertest/lib/agent";
import { inviteSalesRep, newAgent, signUpVerified } from "../helpers/api";
import { zonedTime } from "../../src/utils/zonedTime";

// 17 §A3: a buyer reads their receipt's number over the phone. The header's
// search finds it, with or without the dashes, and says so when one digit
// was misheard (29 December 2026: it looked at no receipt at all).

const NAIRA = 100;
const today = () => zonedTime.calendarDate(new Date(), "Africa/Lagos");
const key = () => crypto.randomUUID();
let owner: TestAgent;
let rep: TestAgent;
let otherRep: TestAgent;
let repId: string;
let otherRepId: string;
let outsider: TestAgent;
let phone = 6_610_000;
let reference = 0;

const addBuyer = async (name: string, assignedUserId?: string) => {
  const res = await owner.post("/api/v1/buyers").send({ name, phone: `0807${++phone}`, source: "referral", confirmSimilar: true, ...(assignedUserId && { assignedUserId }) });
  expect(res.status, res.body.description).toBe(201);
  return res.body.data.buyer.id as string;
};
const addPayment = async (agent: TestAgent, buyerId: string, amountMinor: number) => {
  const res = await agent.post("/api/v1/payments").set("Idempotency-Key", key()).send({ buyerId, amountMinor, paidAt: today(), method: "bank_transfer", reference: `NUM-${++reference}` });
  expect(res.status, res.body.description).toBe(201);
  return res.body.data.payment.id as string;
};
const confirm = async (id: string) => {
  const res = await owner.post(`/api/v1/payments/${id}/confirm`).set("Idempotency-Key", key()).send({});
  expect(res.status, res.body.description).toBe(200);
};
const makeReceipt = async (id: string) => {
  const res = await owner.post(`/api/v1/payments/${id}/issued-receipts`).set("Idempotency-Key", key()).send({});
  expect([200, 201], res.body.description).toContain(res.status);
  return res.body.data.receipt as { id: string; number: string };
};
const search = async (agent: TestAgent, q: string) => {
  const res = await agent.get("/api/v1/search").query({ q });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res.body.data as { payments: { id: string }[]; receipts: { id: string; number: string; paymentId: string; buyer: { name: string }; amountMinor: number; standing: string }[]; note?: string };
};
const plain = (number: string) => number.replace(/-/g, "");
// The same number with its last digit misheard.
const misheard = (number: string) => `${number.slice(0, -1)}${(Number(number.slice(-1)) + 1) % 10}`;

let buyerId: string;
let paymentId: string;
let receipt: { id: string; number: string };

beforeAll(async () => {
  owner = (await signUpVerified()).agent;
  ({ agent: rep, user: { id: repId } } = await inviteSalesRep(owner));
  ({ agent: otherRep, user: { id: otherRepId } } = await inviteSalesRep(owner));
  outsider = (await signUpVerified()).agent;
  buyerId = await addBuyer("Amaka Number", repId);
  paymentId = await addPayment(owner, buyerId, 1_500_000 * NAIRA);
  await confirm(paymentId);
  receipt = await makeReceipt(paymentId);
});

describe("a receipt found by its number", () => {
  it("with dashes, without, with spaces, and with the dash a phone's keyboard writes", async () => {
    const [a, b, c] = receipt.number.split("-");
    for (const typed of [receipt.number, plain(receipt.number), `${a} ${b} ${c}`, `${a}–${b}–${c}`, ` ${receipt.number} `]) {
      const found = await search(owner, typed);
      expect(found.receipts, typed).toEqual([{ id: receipt.id, number: receipt.number, paymentId, buyer: { id: buyerId, name: "Amaka Number" }, amountMinor: 1_500_000 * NAIRA, currency: "NGN", standing: "valid" }]);
      expect(found.note).toBeUndefined();
    }
  });

  it("a wrong check digit gets a plain sentence, and no receipt", async () => {
    const wrong = misheard(receipt.number);
    for (const typed of [wrong, plain(wrong)]) {
      const found = await search(owner, typed);
      expect(found.receipts).toEqual([]);
      expect(found.note).toBe(`If ${wrong} is a receipt's number, one of its digits is wrong. Ask the buyer to read it again.`);
    }
  });

  it("a good number that is nobody's here says nothing about it", async () => {
    const found = await search(owner, "100-000-009");
    expect(found).toMatchObject({ receipts: [], payments: [] });
    expect(found.note).toBeUndefined();
  });

  it("a phone number half typed, a longer number and an amount with commas aren't taken for one", async () => {
    for (const typed of ["080312345", "0803123456", "150,000,001", "₦150000001"]) expect((await search(owner, typed)).note, typed).toBeUndefined();
  });

  it("nine digits typed as an amount still find the payments of that amount, whether or not they could be a receipt's number", async () => {
    for (const amount of [150_000_001, 100_000_009]) {
      const buyer = await addBuyer(`Nine Digits ${amount}`);
      const payment = await addPayment(owner, buyer, amount * NAIRA);
      expect((await search(owner, String(amount))).payments.map(({ id }) => id)).toEqual([payment]);
    }
  });

  it("says when it is no longer true, and which one has taken its place", async () => {
    const buyer = await addBuyer("Corrected Number");
    const payment = await addPayment(owner, buyer, 900_000 * NAIRA);
    await confirm(payment);
    const first = await makeReceipt(payment);
    const reversed = await owner.post(`/api/v1/payments/${payment}/reverse`).set("Idempotency-Key", key()).send({ amountMinor: 100_000 * NAIRA, reason: "Bank recall" });
    expect(reversed.status, reversed.body.description).toBe(200);
    expect((await search(owner, first.number)).receipts).toMatchObject([{ id: first.id, standing: "not_valid" }]);
    const second = await makeReceipt(payment);
    expect((await search(owner, first.number)).receipts).toMatchObject([{ id: first.id, standing: "not_valid" }]);
    expect((await search(owner, second.number)).receipts).toMatchObject([{ id: second.id, standing: "valid", amountMinor: 800_000 * NAIRA }]);
  });
});

describe("who finds it", () => {
  it("the buyer's own rep, though they have no payment permission; no other rep, no other company, nobody signed out", async () => {
    expect((await search(rep, receipt.number)).receipts).toMatchObject([{ id: receipt.id }]);
    for (const agent of [otherRep, outsider]) {
      const found = await search(agent, receipt.number);
      expect(found.receipts).toEqual([]);
      // Nothing says that it exists.
      expect(found.note).toBeUndefined();
    }
    expect((await newAgent().get("/api/v1/search").query({ q: receipt.number })).status).toBe(401);
  });

  it("whose buyer it is today decides: after a move the new rep finds it and the old one doesn't", async () => {
    const buyer = await addBuyer("Moved Number", repId);
    const payment = await addPayment(owner, buyer, 700_000 * NAIRA);
    await confirm(payment);
    const { id, number } = await makeReceipt(payment);
    expect((await search(rep, number)).receipts).toMatchObject([{ id }]);
    const moved = await owner.patch(`/api/v1/buyers/${buyer}/assignment`).send({ assignedUserId: otherRepId });
    expect(moved.status, moved.body.description).toBe(200);
    expect((await search(rep, number)).receipts).toEqual([]);
    expect((await search(otherRep, number)).receipts).toMatchObject([{ id }]);
  });
});
