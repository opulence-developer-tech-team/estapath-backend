import crypto from "crypto";
import { beforeAll, describe, expect, it } from "vitest";
import TestAgent from "supertest/lib/agent";
import { inviteSalesRep, signUpVerified } from "../helpers/api";
import { zonedTime } from "../../src/utils/zonedTime";
import { scheduleGenerator } from "../../src/ledger/schedule";
import { Permission } from "../../src/user/enum";

// UI-M F: GET /api/v1/search, the header's one search box. Buyers (name,
// phone), sales (unit label, buyer) and payments (reference, amount, sender
// name), at most five of each, scoped exactly like each list: a rep finds
// only their own buyers' records, and payments only with a payment
// permission; another organisation finds nothing.

const NAIRA = 100;
const SCRIPT = "<img src=x onerror=alert(1)>";
let owner: TestAgent;
let rep: TestAgent;
let repId: string;
let payingRep: TestAgent;
let payingRepId: string;
let outsider: TestAgent;
let estateId: string;
let phone = 5_600_000;
let unit = 0;
const today = () => zonedTime.calendarDate(new Date(), "Africa/Lagos");
const key = () => crypto.randomUUID();

const addBuyer = async (name: string, assignedUserId?: string) => {
  const res = await owner.post("/api/v1/buyers").send({ name, phone: `0807${++phone}`, source: "referral", confirmSimilar: true, ...(assignedUserId && { assignedUserId }) });
  expect(res.status, res.body.description).toBe(201);
  return { id: res.body.data.buyer.id as string, phone: `0807${phone}` };
};
const addSale = async (buyerId: string, label: string) => {
  const unitRes = await owner.post("/api/v1/units").send({ estateId, label, type: "plot", size: { value: 500, unit: "sqm" }, priceMinor: 10_000_000 * NAIRA });
  expect(unitRes.status, unitRes.body.description).toBe(201);
  const res = await owner
    .post("/api/v1/sales")
    .set("Idempotency-Key", key())
    .send({
      buyerId,
      unitId: unitRes.body.data.unit.id,
      saleDate: today(),
      firstDueDate: scheduleGenerator.addMonths(today(), 1),
      terms: { depositType: "fixed", depositMinor: 2_000_000 * NAIRA, instalmentCount: 4, instalmentAmountRule: "equal_split" },
    });
  expect(res.status, res.body.description).toBe(201);
  return res.body.data.sale.id as string;
};
const addPayment = async (agent: TestAgent, body: Record<string, unknown>) => {
  const res = await agent
    .post("/api/v1/payments")
    .set("Idempotency-Key", key())
    .send({ amountMinor: 500_000 * NAIRA, paidAt: today(), method: "bank_transfer", ...body });
  expect(res.status, res.body.description).toBe(201);
  return res.body.data.payment.id as string;
};
const search = async (agent: TestAgent, q: string) => {
  const res = await agent.get("/api/v1/search").query({ q });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res.body.data as {
    buyers: { id: string; name: string }[];
    sales: { id: string; unitLabel: string; buyer: { id: string; name: string } }[];
    payments: { id: string; reference?: string; amountMinor: number; senderName?: string }[];
  };
};
const ids = (rows: { id: string }[]) => rows.map((row) => row.id).sort();

let ownersBuyer: { id: string; phone: string };
let repsBuyer: { id: string; phone: string };
let otherRepsBuyer: { id: string; phone: string };
let repsSale: string;
let ownersSale: string;
let repsPayment: string;
let ownersPayment: string;
let unmatchedByPayingRep: string;
let unmatchedByOwner: string;

beforeAll(async () => {
  const account = await signUpVerified();
  owner = account.agent;
  const invited = await inviteSalesRep(owner);
  rep = invited.agent;
  repId = invited.user.id;
  const paying = await inviteSalesRep(owner, [Permission.RecordPayments]);
  payingRep = paying.agent;
  payingRepId = paying.user.id;
  outsider = (await signUpVerified()).agent;
  estateId = (await owner.post("/api/v1/estates").send({ name: "Search Gardens" })).body.data.estate.id;

  ownersBuyer = await addBuyer("Zainab Searchowner");
  repsBuyer = await addBuyer("Zainab Searchrep", repId);
  otherRepsBuyer = await addBuyer("Zainab Searchpaying", payingRepId);
  ownersSale = await addSale(ownersBuyer.id, `SRCH-${++unit}`);
  repsSale = await addSale(repsBuyer.id, `SRCH-${++unit}`);
  await addSale(otherRepsBuyer.id, `SRCH-${++unit}`);
  ownersPayment = await addPayment(owner, { buyerId: ownersBuyer.id, saleId: ownersSale, reference: "SRCHREF-OWNER", senderName: "Obinna Sender", amountMinor: 123_456 * NAIRA });
  repsPayment = await addPayment(owner, { buyerId: repsBuyer.id, saleId: repsSale, reference: "SRCHREF-REP", senderName: "Obinna Sender" });
  await addPayment(owner, { buyerId: otherRepsBuyer.id, reference: "SRCHREF-PAYING", senderName: "Obinna Sender" });
  unmatchedByPayingRep = await addPayment(payingRep, { reference: "SRCHREF-UNMATCHED-MINE", senderName: "Obinna Sender" });
  unmatchedByOwner = await addPayment(owner, { reference: "SRCHREF-UNMATCHED-OWNER", senderName: "Obinna Sender" });
});

describe("what search finds", () => {
  it("buyers by any word of the name, and by phone in local or international form", async () => {
    const byName = await search(owner, "searchrep");
    expect(ids(byName.buyers)).toEqual([repsBuyer.id]);
    expect(byName.buyers[0]).toMatchObject({ name: "Zainab Searchrep" });
    expect(ids((await search(owner, repsBuyer.phone)).buyers)).toEqual([repsBuyer.id]);
    expect(ids((await search(owner, `+234${repsBuyer.phone.slice(1)}`)).buyers)).toEqual([repsBuyer.id]);
  });

  it("sales by unit label and by the buyer's name", async () => {
    const byLabel = await search(owner, "srch-1");
    expect(byLabel.sales.map((sale) => sale.id)).toEqual([ownersSale]);
    expect(byLabel.sales[0]).toMatchObject({ unitLabel: "SRCH-1", buyer: { id: ownersBuyer.id, name: "Zainab Searchowner" } });
    expect(ids((await search(owner, "Searchrep")).sales)).toEqual([repsSale]);
  });

  it("payments by reference, by amount as people type it, and by sender name", async () => {
    expect(ids((await search(owner, "srchref-owner")).payments)).toEqual([ownersPayment]);
    expect(ids((await search(owner, "123456")).payments)).toEqual([ownersPayment]);
    expect(ids((await search(owner, "123,456.00")).payments)).toEqual([ownersPayment]);
    const bySender = await search(owner, "obinna");
    expect(bySender.payments).toHaveLength(5);
    expect(bySender.payments.every((payment) => payment.senderName === "Obinna Sender")).toBe(true);
  });

  it("at most five of each kind", async () => {
    const result = await search(owner, "zainab");
    expect(result.buyers.length).toBeLessThanOrEqual(5);
    for (let index = 0; index < 4; index++) await addBuyer(`Zainab Many ${index}`);
    expect((await search(owner, "zainab")).buyers).toHaveLength(5);
  });

  it("nothing found is an empty answer, not an error", async () => {
    expect(await search(owner, "qqqqnothing")).toEqual({ buyers: [], sales: [], payments: [], receipts: [] });
  });
});

describe("role scoping: the same as each list", () => {
  it("a rep finds only their own buyers and those buyers' sales", async () => {
    const result = await search(rep, "zainab");
    expect(ids(result.buyers)).toEqual([repsBuyer.id]);
    expect(ids(result.sales)).toEqual([repsSale]);
    // Another rep's buyer, by name and by phone: nothing.
    expect((await search(rep, "searchpaying")).buyers).toEqual([]);
    expect((await search(rep, otherRepsBuyer.phone)).buyers).toEqual([]);
    expect((await search(rep, "srch-3")).sales).toEqual([]);
  });

  it("a rep without a payment permission finds no payments, even for their own buyers", async () => {
    expect((await search(rep, "srchref-rep")).payments).toEqual([]);
    expect((await search(rep, "obinna")).payments).toEqual([]);
  });

  it("a rep with a payment permission finds their buyers' payments and the unmatched ones they recorded", async () => {
    const result = await search(payingRep, "srchref");
    expect(result.payments.map((payment) => payment.reference).sort()).toEqual(["SRCHREF-PAYING", "SRCHREF-UNMATCHED-MINE"]);
    expect(ids(result.payments)).toContain(unmatchedByPayingRep);
    expect(ids(result.payments)).not.toContain(unmatchedByOwner);
    expect(ids(result.payments)).not.toContain(repsPayment);
  });

  it("an Owner/Admin finds everything in the organisation", async () => {
    const result = await search(owner, "srchref");
    expect(result.payments).toHaveLength(5);
    expect(ids((await search(owner, "zainab")).sales)).toHaveLength(3);
  });

  it("another organisation finds nothing of this one", async () => {
    for (const q of ["zainab", "srch-1", "srchref", "obinna", "123456", repsBuyer.phone]) {
      expect(await search(outsider, q)).toEqual({ buyers: [], sales: [], payments: [], receipts: [] });
    }
  });
});

describe("input", () => {
  it("signed out is refused", async () => {
    const { newAgent } = await import("../helpers/api");
    expect((await newAgent().get("/api/v1/search").query({ q: "zainab" })).status).toBe(401);
  });

  it("unknown keys, a missing, short or long query are refused", async () => {
    expect((await owner.get("/api/v1/search").query({ q: "zainab", role: "owner_admin" })).status).toBe(400);
    expect((await owner.get("/api/v1/search")).status).toBe(400);
    expect((await owner.get("/api/v1/search").query({ q: "z" })).status).toBe(400);
    expect((await owner.get("/api/v1/search").query({ q: "z".repeat(101) })).status).toBe(400);
  });

  it("operators are refused, and regex characters are searched for literally", async () => {
    expect((await owner.get("/api/v1/search?q[$ne]=x")).status).toBe(400);
    expect((await owner.get("/api/v1/search?q[$regex]=.*")).status).toBe(400);
    expect((await owner.get("/api/v1/search?q=a&q=b")).status).toBe(400);
    expect(await search(owner, ".*")).toEqual({ buyers: [], sales: [], payments: [], receipts: [] });
    expect(await search(owner, "(a+)+$")).toEqual({ buyers: [], sales: [], payments: [], receipts: [] });
  });

  it("script in a query or a record comes back as plain text in JSON, never run", async () => {
    const res = await owner.get("/api/v1/search").query({ q: SCRIPT });
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toContain("application/json");
    const buyer = await owner.post("/api/v1/buyers").send({ name: `Xss ${SCRIPT}`, phone: `0807${++phone}`, source: "referral" });
    expect(buyer.status, buyer.body.description).toBe(201);
    const found = await search(owner, "xss");
    expect(found.buyers[0].name).toBe(`Xss ${SCRIPT}`);
    expect(res.headers["content-type"]).not.toContain("text/html");
  });
});
