import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import TestAgent from "supertest/lib/agent";
import { Types } from "mongoose";
import { inviteSalesRep, newAgent, signUpVerified } from "../helpers/api";
import { requestContext } from "../../src/utils/requestContext";
import { AuditEvent } from "../../src/auditEvent/entity";
import { AuditAction } from "../../src/auditEvent/enum";
import { Permission } from "../../src/user/enum";
import { BUYER_EXPORT_COLUMNS, EXPORT_LIMITS } from "../../src/export/constants";
import { exportService } from "../../src/export/service";

// P3-S6: CSV export of buyers (spec §7.13), for Owner/Admins and for reps
// given Export data (Q15), who get only their assigned buyers. The file is
// safe to open in a spreadsheet (03 §5: no formula runs) and each export is
// in the audit log without its rows.

let owner: TestAgent;
let orgId: string;
let exporter: TestAgent;
let exporterId: string;
let plainRep: TestAgent;
let plainRepId: string;
let outsider: TestAgent;
let campaignId: string;

let phoneCounter = 3_000_000;
const nextPhone = () => `0803${String(++phoneCounter).padStart(7, "0")}`;
const addBuyer = async (agent: TestAgent, body: Record<string, unknown>) => {
  const res = await agent.post("/api/v1/buyers").send({ source: "referral", phone: nextPhone(), ...body });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body.data.buyer as { id: string; phoneE164: string };
};

// A small RFC 4180 reader, so the tests read the file as a spreadsheet would.
const parseCsv = (text: string) => {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (char === '"') quoted = false;
      else cell += char;
    } else if (char === '"') quoted = true;
    else if (char === ",") {
      row.push(cell);
      cell = "";
    } else if (char === "\r" && text[i + 1] === "\n") {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
      i++;
    } else cell += char;
  }
  if (cell || row.length) rows.push([...row, cell]);
  return rows;
};

const exportCsv = (agent: TestAgent, query = "") =>
  agent
    .get(`/api/v1/exports/buyers${query}`)
    .buffer(true)
    .parse((res, done) => {
      let data = "";
      res.setEncoding("utf8");
      res.on("data", (chunk: string) => (data += chunk));
      res.on("end", () => done(null, data));
    });

const records = (body: string) => {
  const [header, ...rows] = parseCsv(body.replace(/^﻿/, ""));
  return rows.map((row) => Object.fromEntries(header.map((name, i) => [name, row[i]])));
};

const inOrg = <T>(fn: () => PromiseLike<T>) => requestContext.runInOrganization(new Types.ObjectId(orgId), async () => await fn());

beforeAll(async () => {
  const account = await signUpVerified();
  owner = account.agent;
  orgId = account.organization.id;
  const withExport = await inviteSalesRep(owner, [Permission.ExportData]);
  exporter = withExport.agent;
  exporterId = withExport.user.id;
  const without = await inviteSalesRep(owner);
  plainRep = without.agent;
  plainRepId = without.user.id;
  outsider = (await signUpVerified()).agent;

  campaignId = (
    await owner.post("/api/v1/campaigns").send({
      name: "Lekki Billboard",
      platform: "tiktok",
      destinationChannel: "whatsapp",
      destinationPhone: "0803 100 2000",
      leadCaptureMethod: "tracked_link",
      refCode: "LEK-01",
    })
  ).body.data.campaign.id;

  await addBuyer(owner, {
    name: "Adébáyọ̀ Ọlá",
    assignedUserId: exporterId,
    campaignId,
    campaignCapturedVia: "manual",
    city: "Lagos",
    budgetMinMinor: 1_500_000_00,
    budgetMaxMinor: 3_000_000_00,
    nextAction: "Send the payment plan",
    nextActionAt: "2026-12-10T09:30:00.000Z",
    interests: { notes: 'Corner plot, "dry land"\nnear the gate' },
  });
  await addBuyer(owner, { name: "=HYPERLINK(\"http://x.example\",\"Click\")", nextAction: "+2348031234567 call", assignedUserId: plainRepId });
  await addBuyer(owner, { name: "@SUM(A1:A2)", interests: { notes: "-1+2" } });
  await addBuyer(owner, { name: "Negotiating Buyer", stage: "negotiation", assignedUserId: exporterId });
  await addBuyer(outsider, { name: "Other Org Buyer" });
});

afterEach(() => vi.restoreAllMocks());

describe("the buyers file", () => {
  it("is a UTF-8 CSV download with the columns in order and one row per buyer", async () => {
    const res = await exportCsv(owner);
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toBe("text/csv; charset=utf-8");
    expect(res.headers["content-disposition"]).toMatch(/^attachment; filename="buyers-\d{4}-\d{2}-\d{2}\.csv"$/);
    expect(res.headers["cache-control"]).toBe("no-store");
    const body = res.body as string;
    expect(body.startsWith("﻿")).toBe(true);
    expect(body).toContain("\r\n");
    expect(parseCsv(body.slice(1))[0]).toEqual([...BUYER_EXPORT_COLUMNS]);
    const rows = records(body);
    expect(rows).toHaveLength(4);
    expect(rows.map((row) => row["Name"])).not.toContain("Other Org Buyer");

    const ade = rows.find((row) => row["Name"] === "Adébáyọ̀ Ọlá")!;
    expect(ade).toMatchObject({
      Stage: "Enquiry",
      Source: "Referral",
      Campaign: "Lekki Billboard (LEK-01)",
      City: "Lagos",
      Country: "NG",
      "Budget from": "1500000.00",
      "Budget to": "3000000.00",
      Currency: "NGN",
      "Next action": "Send the payment plan",
      // 09:30 UTC is 10:30 in Lagos, the organisation's time zone.
      "Next action date": "2026-12-10 10:30",
      "Looking for": 'Corner plot, "dry land"\nnear the gate',
      "Sales automation": "Off",
      "Payment reminders": "Off",
    });
    expect(ade["Assigned to"]).not.toBe("");
    expect(ade["Enquired"]).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
    // The phone in E.164; its "+" is escaped like any formula start.
    expect(ade["Phone"]).toMatch(/^'\+234\d{10}$/);
  });

  it("never lets a cell run as a formula", async () => {
    const rows = records((await exportCsv(owner)).body);
    const names = rows.map((row) => row["Name"]);
    expect(names).toContain(`'=HYPERLINK("http://x.example","Click")`);
    expect(names).toContain("'@SUM(A1:A2)");
    expect(rows.find((row) => row["Name"] === "'@SUM(A1:A2)")!["Looking for"]).toBe("'-1+2");
    expect(rows.find((row) => row["Name"].startsWith("'=HYPERLINK"))!["Next action"]).toBe("'+2348031234567 call");
    // Every cell of every row: nothing starts with = + - @, a tab or a return.
    for (const row of rows) for (const value of Object.values(row)) expect(value).not.toMatch(/^[=+\-@\t\r]/);
  });

  it("follows the list's filters", async () => {
    const negotiation = records((await exportCsv(owner, "?stage=negotiation")).body);
    expect(negotiation.map((row) => row["Name"])).toEqual(["Negotiating Buyer"]);
    const found = records((await exportCsv(owner, `?search=${encodeURIComponent("adébáyọ̀")}`)).body);
    expect(found.map((row) => row["Name"])).toEqual(["Adébáyọ̀ Ọlá"]);
    const unassigned = records((await exportCsv(owner, "?unassigned=true")).body);
    expect(unassigned.map((row) => row["Name"])).toEqual(["'@SUM(A1:A2)"]);
    const ofRep = records((await exportCsv(owner, `?assignedUserId=${plainRepId}`)).body);
    expect(ofRep).toHaveLength(1);
  });

  it("is in the audit log with its filters and row count, never the rows or the search text", async () => {
    await exportCsv(owner, `?stage=enquiry&search=${encodeURIComponent("Adé")}`);
    const event = await inOrg(() => AuditEvent.findOne({ action: AuditAction.ExportBuyers }).sort({ createdAt: -1, _id: -1 }).lean());
    expect(event).toBeTruthy();
    expect(event!.details).toEqual({ kind: "buyers", rows: 1, stage: "enquiry", searched: true });
    expect(JSON.stringify(event)).not.toContain("Adé");
    // The Activity log shows it.
    const activity = await owner.get("/api/v1/audit-events?limit=5");
    expect(activity.status).toBe(200);
    expect(JSON.stringify(activity.body)).toContain(AuditAction.ExportBuyers);
  });

  it("refuses a file larger than the limit and asks for a filter", async () => {
    vi.spyOn(exportService, "countBuyers").mockResolvedValueOnce(EXPORT_LIMITS.maxRows + 1);
    const res = await owner.get("/api/v1/exports/buyers");
    expect(res.status).toBe(400);
    expect(res.body.description).toMatch(/Choose a stage or a team member/);
  });
});

describe("who may export", () => {
  it("a rep without Export data is refused", async () => {
    const res = await plainRep.get("/api/v1/exports/buyers");
    expect(res.status).toBe(403);
  });

  it("a rep with Export data gets only their assigned buyers, whatever the filters say", async () => {
    const own = records((await exportCsv(exporter)).body);
    expect(own.map((row) => row["Name"]).sort()).toEqual(["Adébáyọ̀ Ọlá", "Negotiating Buyer"]);
    expect(records((await exportCsv(exporter, `?assignedUserId=${plainRepId}`)).body)).toEqual([]);
    expect(records((await exportCsv(exporter, "?unassigned=true")).body)).toEqual([]);
  });

  it("losing Export data stops the next export", async () => {
    const temp = await inviteSalesRep(owner, [Permission.ExportData]);
    expect((await temp.agent.get("/api/v1/exports/buyers")).status).toBe(200);
    expect((await owner.patch(`/api/v1/users/${temp.user.id}/permissions`).send({ permissions: [] })).status).toBe(200);
    expect((await temp.agent.get("/api/v1/exports/buyers")).status).toBe(403);
  });

  it("another organisation's export holds none of these buyers", async () => {
    const rows = records((await exportCsv(outsider)).body);
    expect(rows.map((row) => row["Name"])).toEqual(["Other Org Buyer"]);
    expect(JSON.stringify(rows)).not.toContain("LEK-01");
  });

  it("refuses signed-out requests, unknown keys and operators", async () => {
    expect((await newAgent().get("/api/v1/exports/buyers")).status).toBe(401);
    expect((await owner.get("/api/v1/exports/buyers?format=xlsx")).status).toBe(400);
    expect((await owner.get("/api/v1/exports/buyers?stage[$ne]=lost")).status).toBe(400);
    expect((await owner.get("/api/v1/exports/buyers?assignedUserId[$exists]=true")).status).toBe(400);
    expect((await owner.get(`/api/v1/exports/buyers?assignedUserId=${plainRepId}&unassigned=true`)).status).toBe(400);
  });
});
