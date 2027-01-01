import crypto from "crypto";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import TestAgent from "supertest/lib/agent";
import { Types } from "mongoose";
import { inviteSalesRep, newAgent, signUpVerified } from "../helpers/api";
import { csvRecords, downloadCsv, parseCsv } from "../helpers/csv";
import { requestContext } from "../../src/utils/requestContext";
import { zonedTime } from "../../src/utils/zonedTime";
import { scheduleGenerator } from "../../src/ledger/schedule";
import { Permission } from "../../src/user/enum";
import { AuditEvent } from "../../src/auditEvent/entity";
import { AuditAction } from "../../src/auditEvent/enum";
import { EXPORT_LIMITS, PAYMENT_EXPORT_COLUMNS, SALE_EXPORT_COLUMNS } from "../../src/export/constants";
import { exportService } from "../../src/export/service";

// P4-S4: collections. One hand-calculated organisation (Africa/Lagos):
//
//   Sale A, Rep's buyer: deposit ₦1m 3 months ago, 3 × ₦3m from 2 months
//     ago (the last due today). ₦1.5m confirmed today: the deposit is paid
//     and ₦0.5m of the first instalment, so ₦5.5m is overdue since 2 months
//     ago and ₦3m is due today.
//   Sale B: deposit ₦2m a month ago, 4 × ₦2m from 3 days ahead. ₦2m waits
//     to be verified on it, so its ₦2m overdue is covered (Q39).
//   Sale C, "-Minus Buyer": deposit ₦1m 3 months ago, 3 × ₦3m from 20 days
//     ahead. ₦0.5m waits on it: less than the ₦1m overdue, so not covered.
//   Sale D: overdue, then cancelled: in no figure.
//   Sale E: ₦10m confirmed today, fully paid.
//   Held money: ₦1m confirmed today on a buyer, ₦0.4m of it reversed; ₦0.7m
//     confirmed 40 days ago; ₦1m rejected today.
//
// Collected this month: 1.5 + 10 + (1 − 0.4) = ₦12.1m (3 payments); pending
// 2 + 0.5 = ₦2.5m (2). Overdue: 5.5 + 1 = ₦6.5m on 2 sales of 2 buyers;
// covered ₦2m (1 sale). Due in 7 days: A ₦3m + B ₦2m = ₦5m (2); in 30
// days also C ₦3m: ₦8m (3). Most overdue first: C (3 months), then A.

const NAIRA = 100;
const M = 1_000_000 * NAIRA;
const PRICE = 10 * M;
const SCRIPT = "<img src=x onerror=alert(1)>";
const ZONE = "Africa/Lagos";

let owner: TestAgent;
let orgId: string;
let rep: TestAgent;
let repId: string;
let plainRep: TestAgent;
let outsider: TestAgent;
let estateId: string;
let unitCounter = 0;
let phoneCounter = 6_100_000;
const sales: Record<string, string> = {};

const today = () => zonedTime.calendarDate(new Date(), ZONE);
const months = (count: number) => scheduleGenerator.addMonths(today(), count);
const inDays = (days: number) => zonedTime.addCalendarDays(today(), days);
const key = (): string => crypto.randomUUID();
const inOrg = <T>(fn: () => PromiseLike<T>) => requestContext.runInOrganization(new Types.ObjectId(orgId), async () => await fn());
const post = (agent: TestAgent, url: string, body: Record<string, unknown>) => agent.post(url).set("Idempotency-Key", key()).send(body);

const addBuyer = async (body: Record<string, unknown> = {}) => {
  const res = await owner.post("/api/v1/buyers").send({ name: `Collect Buyer ${++phoneCounter}`, phone: `0808${phoneCounter}`, source: "referral", ...body });
  expect(res.status, res.body.description).toBe(201);
  return res.body.data.buyer.id as string;
};
const newSale = async (buyerId: string, saleDate: string, firstDueDate: string, depositMinor: number, instalmentCount: number) => {
  const unit = await owner.post("/api/v1/units").send({ estateId, label: `C-${++unitCounter}`, type: "plot", size: { value: 500, unit: "sqm" }, priceMinor: PRICE });
  expect(unit.status, unit.body.description).toBe(201);
  const res = await post(owner, "/api/v1/sales", {
    buyerId,
    unitId: unit.body.data.unit.id,
    saleDate,
    firstDueDate,
    terms: { depositType: "fixed", depositMinor, instalmentCount, instalmentAmountRule: "equal_split" },
  });
  expect(res.status, res.body.description).toBe(201);
  return res.body.data.sale.id as string;
};
const record = async (body: Record<string, unknown>) => {
  // Several payments of the same amount on the same day, on purpose: past
  // the possible-duplicate warning (A1).
  const res = await post(owner, "/api/v1/payments", { paidAt: today(), method: "bank_transfer", senderName: "Payer", confirmDuplicate: true, ...body });
  expect(res.status, res.body.description).toBe(201);
  return res.body.data.payment.id as string;
};
const confirmed = async (body: Record<string, unknown>) => {
  const id = await record(body);
  const res = await post(owner, `/api/v1/payments/${id}/confirm`, {});
  expect(res.status, res.body.description).toBe(200);
  return id;
};
const collections = async (agent: TestAgent) => {
  const res = await agent.get("/api/v1/collections");
  expect(res.status, res.body.description).toBe(200);
  return res.body.data as { totals: Record<string, any>; overdue: { count: number; items: Record<string, any>[] } };
};

beforeAll(async () => {
  const account = await signUpVerified();
  owner = account.agent;
  orgId = account.organization.id;
  const invited = await inviteSalesRep(owner, [Permission.ExportData]);
  rep = invited.agent;
  repId = invited.user.id;
  plainRep = (await inviteSalesRep(owner)).agent;
  outsider = (await signUpVerified()).agent;
  estateId = (await owner.post("/api/v1/estates").send({ name: "Ajah Meadows" })).body.data.estate.id;

  const buyerA = await addBuyer({ assignedUserId: repId });
  sales.a = await newSale(buyerA, months(-3), months(-2), 1 * M, 3);
  await confirmed({ buyerId: buyerA, saleId: sales.a, amountMinor: 1.5 * M, reference: "=HYPERLINK(\"http://x.example\")" });

  const buyerB = await addBuyer();
  sales.b = await newSale(buyerB, months(-1), inDays(3), 2 * M, 4);
  await record({ buyerId: buyerB, saleId: sales.b, amountMinor: 2 * M });

  const buyerC = await addBuyer({ name: "-Minus Buyer" });
  sales.c = await newSale(buyerC, months(-3), inDays(20), 1 * M, 3);
  await record({ buyerId: buyerC, saleId: sales.c, amountMinor: 0.5 * M });

  const buyerD = await addBuyer();
  sales.d = await newSale(buyerD, months(-2), months(-1), 2 * M, 4);
  const cancelled = await post(owner, `/api/v1/sales/${sales.d}/cancel`, { reason: "Buyer withdrew", buyerStage: "negotiation" });
  expect(cancelled.status, cancelled.body.description).toBe(200);

  const buyerE = await addBuyer();
  sales.e = await newSale(buyerE, today(), months(1), 2 * M, 4);
  await confirmed({ buyerId: buyerE, saleId: sales.e, amountMinor: PRICE });

  const held = await addBuyer();
  const reversed = await confirmed({ buyerId: held, amountMinor: 1 * M });
  const reverse = await post(owner, `/api/v1/payments/${reversed}/reverse`, { amountMinor: 0.4 * M, reason: "Part of the transfer bounced" });
  expect(reverse.status, reverse.body.description).toBe(200);
  await confirmed({ buyerId: held, amountMinor: 0.7 * M, paidAt: zonedTime.calendarDate(new Date(Date.now() - 40 * 86_400_000), ZONE) });
  const rejected = await record({ buyerId: held, amountMinor: 1 * M });
  expect((await post(owner, `/api/v1/payments/${rejected}/reject`, { reason: "Not in the bank statement" })).status).toBe(200);
});

afterEach(() => vi.restoreAllMocks());

describe("collections", () => {
  it("a payment still waiting from an earlier month is shown on Collections and on the dashboard; one confirmed then isn't collected this month", async () => {
    const other = (await signUpVerified()).agent;
    const buyer = await other.post("/api/v1/buyers").send({ name: "Earlier Month", phone: "08031230001", source: "referral" });
    const lastMonth = zonedTime.calendarDate(new Date(Date.now() - 40 * 86_400_000), ZONE);
    for (const [amountMinor, confirm] of [[3 * M, false], [4 * M, true]] as const) {
      const res = await post(other, "/api/v1/payments", { paidAt: lastMonth, method: "bank_transfer", senderName: "Payer", buyerId: buyer.body.data.buyer.id, amountMinor });
      expect(res.status, res.body.description).toBe(201);
      if (confirm) expect((await post(other, `/api/v1/payments/${res.body.data.payment.id}/confirm`, {})).status).toBe(200);
    }
    expect((await collections(other)).totals).toMatchObject({ pendingMinor: 3 * M, pendingCount: 1, collectedMinor: 0, collectedCount: 0 });
    expect((await other.get("/api/v1/dashboard")).body.data.collections).toMatchObject({ pendingMinor: 3 * M, collectedMinor: 0 });
  });

  it("adds up the hand-calculated organisation for the Owner/Admin", async () => {
    const { totals } = await collections(owner);
    expect(totals).toMatchObject({
      currency: "NGN",
      today: today(),
      collectedMinor: 12.1 * M,
      collectedCount: 3,
      pendingMinor: 2.5 * M,
      pendingCount: 2,
      overdueMinor: 6.5 * M,
      overdueSales: 2,
      overdueBuyers: 2,
      coveredMinor: 2 * M,
      coveredSales: 1,
      dueNext7Minor: 5 * M,
      dueNext7Count: 2,
      dueNext30Minor: 8 * M,
      dueNext30Count: 3,
    });
  });

  it("lists overdue sales most overdue first, with amount, days overdue and rep, leaving out covered and cancelled ones", async () => {
    const { overdue } = await collections(owner);
    expect(overdue.count).toBe(2);
    expect(overdue.items.map((item) => item.saleId)).toEqual([sales.c, sales.a]);
    const [c, a] = overdue.items;
    expect(c).toMatchObject({ buyer: { name: "-Minus Buyer" }, overdueMinor: 1 * M, overdueCount: 1, overdueSince: months(-3), pendingMinor: 0.5 * M, estate: { name: "Ajah Meadows" } });
    expect(c.daysOverdue).toBe(zonedTime.daysBetween(months(-3), today()));
    expect(c.rep).toBeUndefined();
    expect(a).toMatchObject({ overdueMinor: 5.5 * M, overdueCount: 2, overdueSince: months(-2), pendingMinor: 0, rep: { id: repId, name: expect.any(String) } });
    expect(a.daysOverdue).toBeGreaterThanOrEqual(28);
  });

  it("gives a sales rep only their assigned buyers' sales and payments", async () => {
    const { totals, overdue } = await collections(rep);
    expect(totals).toMatchObject({
      collectedMinor: 1.5 * M,
      collectedCount: 1,
      pendingMinor: 0,
      overdueMinor: 5.5 * M,
      overdueSales: 1,
      overdueBuyers: 1,
      coveredMinor: 0,
      dueNext7Minor: 3 * M,
      dueNext30Minor: 3 * M,
    });
    expect(overdue.items.map((item) => item.saleId)).toEqual([sales.a]);
    const none = await collections(plainRep);
    expect(none.totals).toMatchObject({ collectedMinor: 0, pendingMinor: 0, overdueMinor: 0, dueNext30Minor: 0 });
    expect(none.overdue).toEqual({ count: 0, items: [] });
  });

  it("shows another organisation nothing of this one's", async () => {
    const { totals, overdue } = await collections(outsider);
    expect(totals).toMatchObject({ collectedMinor: 0, pendingMinor: 0, overdueMinor: 0, overdueBuyers: 0, coveredMinor: 0, dueNext7Minor: 0, dueNext30Minor: 0 });
    expect(overdue.count).toBe(0);
  });

  it("a confirmed payment that clears what is overdue takes the sale off the list", async () => {
    // Moves C's pending ₦0.5m up to cover it: still pending, so covered.
    const extra = await record({ buyerId: (await collections(owner)).overdue.items[0].buyer.id, saleId: sales.c, amountMinor: 0.5 * M });
    const covered = await collections(owner);
    expect(covered.overdue.items.map((item) => item.saleId)).toEqual([sales.a]);
    expect(covered.totals).toMatchObject({ overdueMinor: 5.5 * M, overdueBuyers: 1, coveredMinor: 3 * M, coveredSales: 2, pendingMinor: 3 * M });
    // Rejected, it no longer covers anything: C is back.
    expect((await post(owner, `/api/v1/payments/${extra}/reject`, { reason: "Wrong amount" })).status).toBe(200);
    expect((await collections(owner)).overdue.items.map((item) => item.saleId)).toEqual([sales.c, sales.a]);
  });

  it("needs a signed-in user and refuses unknown keys and operators", async () => {
    expect((await newAgent().get("/api/v1/collections")).status).toBe(401);
    expect((await owner.get("/api/v1/collections?repId=x")).status).toBe(400);
    expect((await owner.get("/api/v1/collections?today[$gt]=")).status).toBe(400);
  });

  it("names buyers as text, never as markup", async () => {
    const buyerId = await addBuyer({ name: SCRIPT });
    const saleId = await newSale(buyerId, months(-4), months(-3), 1 * M, 2);
    const item = (await collections(owner)).overdue.items.find((row) => row.saleId === saleId);
    expect(item?.buyer.name).toBe(SCRIPT);
    expect(item?.overdueSince).toBe(months(-4));
    const cancel = await post(owner, `/api/v1/sales/${saleId}/cancel`, { reason: "Test sale", buyerStage: "negotiation" });
    expect(cancel.status, cancel.body.description).toBe(200);
  });
});

describe("the dashboard's collections", () => {
  it("has the Collections key number and Overdue instalments in Needs attention", async () => {
    const res = await owner.get("/api/v1/dashboard");
    expect(res.status).toBe(200);
    expect(res.body.data.collections).toEqual({ currency: "NGN", collectedMinor: 12.1 * M, pendingMinor: 2.5 * M });
    expect(res.body.data.attention.overdueInstalments.count).toBe(2);
    expect(res.body.data.attention.overdueInstalments.items.map((item: { saleId: string }) => item.saleId)).toEqual([sales.c, sales.a]);
  });

  it("a rep's covers only their buyers", async () => {
    const res = await rep.get("/api/v1/dashboard");
    expect(res.body.data.collections).toMatchObject({ collectedMinor: 1.5 * M, pendingMinor: 0 });
    expect(res.body.data.attention.overdueInstalments.items.map((item: { saleId: string }) => item.saleId)).toEqual([sales.a]);
  });
});

describe("the payments file", () => {
  const url = (query = "") => `/api/v1/exports/payments${query}`;

  it("is a UTF-8 CSV with the columns in order, newest first, figures as plain decimals", async () => {
    const res = await downloadCsv(owner, url());
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toBe("text/csv; charset=utf-8");
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(res.headers["content-disposition"]).toMatch(/^attachment; filename="payments-\d{4}-\d{2}-\d{2}\.csv"$/);
    const body = res.body as string;
    expect(body.startsWith("﻿")).toBe(true);
    expect(parseCsv(body.slice(1))[0]).toEqual([...PAYMENT_EXPORT_COLUMNS]);
    const rows = csvRecords(body);
    expect(rows.at(-1)).toMatchObject({ Amount: "700000.00", Status: "Confirmed", Currency: "NGN" });
    const reversed = rows.find((row) => row.Reversed === "400000.00");
    expect(reversed).toMatchObject({ Amount: "1000000.00", Status: "Partly reversed", "Held on buyer": "600000.00" });
    const fullyPaid = rows.find((row) => row.Amount === "10000000.00");
    expect(fullyPaid).toMatchObject({ "On instalments": "10000000.00", Method: "Bank transfer", "Sender name": "Payer" });
    expect(rows.filter((row) => row.Status === "Rejected").length).toBeGreaterThanOrEqual(1);
  });

  it("never lets a cell run as a formula", async () => {
    const rows = csvRecords((await downloadCsv(owner, url())).body);
    expect(rows.find((row) => row.Reference?.includes("HYPERLINK"))?.Reference).toBe("'=HYPERLINK(\"http://x.example\")");
    expect(rows.some((row) => row.Buyer === "'-Minus Buyer")).toBe(true);
  });

  it("follows a date range by the day paid", async () => {
    const day = today();
    const rows = csvRecords((await downloadCsv(owner, url(`?from=${day}&to=${day}`))).body);
    expect(rows.some((row) => row.Amount === "700000.00")).toBe(false);
    expect(rows.every((row) => row["Paid on"] === day)).toBe(true);
    expect((await owner.get(url(`?from=${day}&to=${inDays(-1)}`))).status).toBe(400);
    expect((await owner.get(url("?from=yesterday"))).status).toBe(400);
  });

  it("is in the audit log with its row count, never the rows", async () => {
    const before = new Date();
    await downloadCsv(owner, url(`?from=${today()}`));
    const [event] = await inOrg(() => AuditEvent.find({ action: AuditAction.ExportPayments, createdAt: { $gte: before } }).lean());
    expect(event.details).toMatchObject({ kind: "payments", from: today() });
    expect(event.details?.rows).toBeGreaterThan(0);
    expect(JSON.stringify(event.details)).not.toContain("Payer");
  });

  it("refuses a file larger than the limit", async () => {
    vi.spyOn(exportService, "countPayments").mockResolvedValue(EXPORT_LIMITS.maxRows + 1);
    const res = await owner.get(url());
    expect(res.status).toBe(400);
    expect(res.body.description).toMatch(/shorter date range/);
  });

  it("a rep with Export data gets only their buyers' payments; without it, refused; another organisation's has none", async () => {
    const mine = csvRecords((await downloadCsv(rep, url())).body);
    expect(mine.map((row) => row.Amount)).toEqual(["1500000.00"]);
    expect((await plainRep.get(url())).status).toBe(403);
    expect(csvRecords((await downloadCsv(outsider, url())).body)).toEqual([]);
  });

  it("refuses signed-out requests, unknown keys and operators", async () => {
    expect((await newAgent().get(url())).status).toBe(401);
    expect((await owner.get(url("?buyerId=1"))).status).toBe(400);
    expect((await owner.get(url("?from[$gt]=2026-01-01"))).status).toBe(400);
  });
});

describe("the sales file", () => {
  const url = (query = "") => `/api/v1/exports/sales${query}`;

  it("lists every sale with its balance on today's date, cancelled ones included", async () => {
    const res = await downloadCsv(owner, url());
    expect(res.status).toBe(200);
    expect(res.headers["content-disposition"]).toMatch(/^attachment; filename="sales-\d{4}-\d{2}-\d{2}\.csv"$/);
    const body = res.body as string;
    expect(parseCsv(body.slice(1))[0]).toEqual([...SALE_EXPORT_COLUMNS]);
    const rows = csvRecords(body);
    const c = rows.find((row) => row.Buyer === "'-Minus Buyer");
    expect(c).toMatchObject({
      Status: "Overdue",
      Price: "10000000.00",
      Paid: "0.00",
      Balance: "10000000.00",
      Overdue: "1000000.00",
      "Overdue since": months(-3),
      "Days overdue": String(zonedTime.daysBetween(months(-3), today())),
      "Next due date": inDays(20),
      "Next due amount": "3000000.00",
      Currency: "NGN",
    });
    const statuses = rows.map((row) => row.Status);
    expect(statuses).toEqual(expect.arrayContaining(["Overdue", "Fully paid", "Cancelled"]));
    const cancelled = rows.find((row) => row["Cancel reason"] === "Buyer withdrew");
    expect(cancelled).toMatchObject({ Status: "Cancelled", Overdue: "", "Next due date": "", "Cancelled on": today() });
    // Active sales come first.
    expect(statuses.indexOf("Cancelled")).toBeGreaterThan(statuses.lastIndexOf("Overdue"));
  });

  it("is in the audit log; a rep with Export data gets only their buyers' sales", async () => {
    const before = new Date();
    const mine = csvRecords((await downloadCsv(rep, url())).body);
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ Paid: "1500000.00", Overdue: "5500000.00" });
    expect(mine[0]["Assigned to"]).not.toBe("");
    const [event] = await inOrg(() => AuditEvent.find({ action: AuditAction.ExportSales, createdAt: { $gte: before } }).lean());
    expect(event.details).toEqual({ kind: "sales", rows: 1 });
  });

  it("refuses reps without Export data, a file over the limit, signed-out requests and any query", async () => {
    expect((await plainRep.get(url())).status).toBe(403);
    expect((await newAgent().get(url())).status).toBe(401);
    expect((await owner.get(url("?status=overdue"))).status).toBe(400);
    expect(csvRecords((await downloadCsv(outsider, url())).body)).toEqual([]);
    vi.spyOn(exportService, "countSales").mockResolvedValue(EXPORT_LIMITS.maxRows + 1);
    expect((await owner.get(url())).status).toBe(400);
  });
});

// 11 December: a house's details are in the sale and in its export row.
describe("house details in the sales file", () => {
  it("shows the unit's bedrooms, bathrooms and type next to its number", async () => {
    const buyerId = await addBuyer({ name: "House Export Buyer" });
    const unit = await owner.post("/api/v1/units").send({
      estateId,
      label: "HX-1",
      type: "house",
      size: { value: 1, unit: "plot" },
      priceMinor: PRICE,
      house: { bedrooms: 3, bathrooms: 4, houseType: "duplex", finishing: "semi_finished" },
    });
    expect(unit.status, unit.body.description).toBe(201);
    const sale = await post(owner, "/api/v1/sales", {
      buyerId,
      unitId: unit.body.data.unit.id,
      saleDate: today(),
      firstDueDate: inDays(30),
      terms: { depositType: "fixed", depositMinor: 0, instalmentCount: 2, instalmentAmountRule: "equal_split" },
    });
    expect(sale.status, sale.body.description).toBe(201);
    expect(sale.body.data.sale.unit).toMatchObject({ label: "HX-1", details: "3 bed · 4 bath · duplex · semi-finished" });

    const row = csvRecords((await downloadCsv(owner, "/api/v1/exports/sales")).body).find((line) => line.Buyer === "House Export Buyer");
    expect(row).toMatchObject({ Unit: "HX-1", "Unit details": "3 bed · 4 bath · duplex · semi-finished" });
  });
});
