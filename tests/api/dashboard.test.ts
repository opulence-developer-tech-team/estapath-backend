import { beforeAll, describe, expect, it } from "vitest";
import TestAgent from "supertest/lib/agent";
import { Types } from "mongoose";
import { inviteSalesRep, newAgent, signUpVerified } from "../helpers/api";
import { requestContext } from "../../src/utils/requestContext";
import { zonedTime } from "../../src/utils/zonedTime";
import { Buyer } from "../../src/buyer/entity";

// P3-UI B5: GET /api/v1/dashboard. One request for the home page's
// figures; a sales rep's cover only their buyers, and another organisation
// sees nothing of this one.

const TIMEZONE = "Africa/Lagos";
let owner: TestAgent;
let rep: TestAgent;
let repId: string;
let orgId: string;
let ownerId: string;
let estateId: string;

let phone = 4_000_000;
const addBuyer = async (agent: TestAgent, name: string, body: Record<string, unknown> = {}) => {
  const res = await agent.post("/api/v1/buyers").send({ name, phone: `0807${++phone}`, source: "referral", confirmSimilar: true, ...body });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body.data.buyer as { id: string };
};
const inOrg = <T>(fn: () => PromiseLike<T>) => requestContext.runInOrganization(new Types.ObjectId(orgId), async () => await fn());
const dashboard = async (agent: TestAgent) => {
  const res = await agent.get("/api/v1/dashboard");
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res.body.data;
};

beforeAll(async () => {
  const account = await signUpVerified();
  owner = account.agent;
  orgId = account.organization.id;
  ownerId = account.user.id;
  const invited = await inviteSalesRep(owner);
  rep = invited.agent;
  repId = invited.user.id;
  estateId = (await owner.post("/api/v1/estates").send({ name: "Palm Grove" })).body.data.estate.id;

  // The owner's: two this month (one moved on), one from three months ago,
  // one overdue, one unassigned. The rep's: two, one overdue with a visit today.
  const mine = { assignedUserId: ownerId };
  await addBuyer(owner, "Owner Fresh", mine);
  const moved = await addBuyer(owner, "Owner Contacted", mine);
  await owner.patch(`/api/v1/buyers/${moved.id}/stage`).send({ stage: "contacted" });
  await addBuyer(owner, "Owner Old", { ...mine, enquiredAt: new Date(Date.now() - 95 * 86_400_000).toISOString() });
  const overdue = await addBuyer(owner, "Owner Overdue", mine);
  await addBuyer(owner, "Nobody's Buyer");
  const repBuyer = await addBuyer(rep, "Rep Overdue");
  await addBuyer(rep, "Rep Fresh");
  // Next actions due yesterday: overdue is by calendar day (the API takes only future ones from a person).
  await inOrg(() => Buyer.updateMany({ _id: { $in: [overdue.id, repBuyer.id].map((id) => new Types.ObjectId(id)) } }, { nextAction: "Call back", nextActionAt: new Date(Date.now() - 86_400_000) }));
  const visit = await rep.post("/api/v1/inspections").send({ buyerId: repBuyer.id, estateId, type: "physical", scheduledAt: new Date(Date.now() - 60_000).toISOString() });
  expect(visit.status, JSON.stringify(visit.body)).toBe(201);
});

describe("the dashboard", () => {
  it("gives the Owner/Admin the whole organisation's figures in one request", async () => {
    const data = await dashboard(owner);
    const now = new Date();
    expect(new Date(data.monthStart).toISOString()).toBe(zonedTime.startOfMonth(now, TIMEZONE).toISOString());
    expect(new Date(data.weekStart).toISOString()).toBe(zonedTime.startOfWeek(now, TIMEZONE).toISOString());
    // Six this month; the one from three months ago doesn't count.
    expect(data.enquiredThisMonth).toBe(6);
    expect(data.stageCounts).toMatchObject({ total: 7, enquiry: 5, contacted: 1, inspection_scheduled: 1, lost: 0 });
    expect(data.inspectionsThisWeek).toBe(1);
    expect(data.attention.overdueNextActions.count).toBe(2);
    expect(data.attention.overdueNextActions.items.map((buyer: { name: string }) => buyer.name).sort()).toEqual(["Owner Overdue", "Rep Overdue"]);
    // Today, unless the minute-old visit fell before midnight in Lagos.
    const todayStart = zonedTime.startOfDay(now, TIMEZONE).getTime();
    expect(data.attention.inspectionsToday.count).toBe(Date.now() - 60_000 >= todayStart ? 1 : 0);
    expect(data.attention.unassigned).toMatchObject({ count: 1, items: [{ name: "Nobody's Buyer" }] });
    expect(data.recentBuyers).toHaveLength(7);
    expect(data.recentBuyers[0].name).toBe("Rep Fresh");
  });

  it("gives a sales rep only their own buyers and their inspections, and no unassigned list", async () => {
    const data = await dashboard(rep);
    expect(data.enquiredThisMonth).toBe(2);
    expect(data.stageCounts.total).toBe(2);
    expect(data.inspectionsThisWeek).toBe(1);
    expect(data.attention.overdueNextActions.items.map((buyer: { name: string }) => buyer.name)).toEqual(["Rep Overdue"]);
    expect(data.attention.unassigned).toBeUndefined();
    expect(data.recentBuyers.map((buyer: { name: string }) => buyer.name).sort()).toEqual(["Rep Fresh", "Rep Overdue"]);
    for (const buyer of data.recentBuyers) expect(buyer.assignedUser.id).toBe(repId);
  });

  it("shows a new organisation nothing of another's: zeros and empty lists", async () => {
    const other = (await signUpVerified()).agent;
    const data = await dashboard(other);
    expect(data).toMatchObject({ enquiredThisMonth: 0, inspectionsThisWeek: 0, stageCounts: { total: 0 }, recentBuyers: [] });
    expect(data.attention.overdueNextActions).toEqual({ count: 0, items: [] });
    expect(data.attention.inspectionsToday).toEqual({ count: 0, items: [] });
    expect(data.attention.unassigned).toEqual({ count: 0, items: [] });
  });

  it("needs a signed-in, verified user", async () => {
    expect((await newAgent().get("/api/v1/dashboard")).status).toBe(401);
  });

  it("refuses unknown query keys and operators", async () => {
    for (const query of ["?extra=1", "?assignedUserId=x", "?scope[$ne]=1", "?__proto__[x]=1"]) {
      expect((await owner.get(`/api/v1/dashboard${query}`)).status, query).toBe(400);
    }
  });

  it("names buyers as text, never as markup", async () => {
    await addBuyer(owner, "<img src=x onerror=alert(1)>");
    const data = await dashboard(owner);
    expect(data.recentBuyers[0].name).toBe("<img src=x onerror=alert(1)>");
  });
});

// 16 §2.4, correction 3.7: the card counts who enquired (Q36: not who was
// imported), a rep's by who first had them, and the list it opens has exactly
// those rows.
describe("the card \"Enquired this month\"", () => {
  it("leaves out imported buyers, keeps a moved buyer with their first rep, and equals its list", async () => {
    const own = await signUpVerified();
    const [first, second] = [await inviteSalesRep(own.agent), await inviteSalesRep(own.agent)];
    const moved = await addBuyer(own.agent, "Moved On", { assignedUserId: first.user.id });
    await addBuyer(own.agent, "Stayed", { assignedUserId: first.user.id });
    const res = await own.agent.patch(`/api/v1/buyers/${moved.id}/assignment`).send({ assignedUserId: second.user.id });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const imported = await addBuyer(own.agent, "From a Sheet", { assignedUserId: first.user.id });
    await requestContext.runInOrganization(new Types.ObjectId(own.organization.id), async () => {
      await Buyer.updateOne({ _id: imported.id }, { source: "import", importBatchId: new Types.ObjectId() });
    });

    for (const [agent, expected] of [[own.agent, 2], [first.agent, 2], [second.agent, 0]] as const) {
      expect((await dashboard(agent)).enquiredThisMonth).toBe(expected);
      const list = await agent.get("/api/v1/metrics/rows").query({ metric: "enquiries" });
      expect(list.status, JSON.stringify(list.body)).toBe(200);
      expect(list.body.data.rows).toHaveLength(expected);
    }
  });
});
