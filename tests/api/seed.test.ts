import { describe, expect, it } from "vitest";
import { seedDemoData } from "../../src/scripts/seedDemo";
import { SEED_ORGANIZATIONS, SEED_PLATFORM_ADMINS } from "../../src/scripts/seedData";
import { Role } from "../../src/user/enum";
import { login, newAgent } from "../helpers/api";

const SEED_PASSWORD = "Seed!Passw0rd";

// P1-S8 seed and acceptance (spec §13): login works for each role.
describe("demo seed", () => {
  it("is idempotent", async () => {
    await seedDemoData(SEED_PASSWORD);
    await seedDemoData(SEED_PASSWORD);
    const owner = newAgent();
    await login(owner, SEED_ORGANIZATIONS[0].users[0].email, SEED_PASSWORD);
    const team = (await owner.get("/api/v1/users")).body.data.users;
    expect(team).toHaveLength(SEED_ORGANIZATIONS[0].users.length);
  });

  it.each(SEED_ORGANIZATIONS.flatMap((org) => org.users))("$email ($role) can sign in", async ({ email, role }) => {
    await seedDemoData(SEED_PASSWORD);
    const agent = newAgent();
    const res = await login(agent, email, SEED_PASSWORD);
    expect(res.status).toBe(200);
    expect(res.body.data.user.role).toBe(role);
    expect((await agent.get("/api/v1/users")).status).toBe(role === Role.OwnerAdmin ? 200 : 403);
  });

  it.each(SEED_PLATFORM_ADMINS)("platform admin $email ($role) can sign in", async ({ email, role }) => {
    await seedDemoData(SEED_PASSWORD);
    const agent = newAgent();
    const res = await agent.post("/api/v1/platform-admin/auth/login").send({ email, password: SEED_PASSWORD });
    expect(res.status).toBe(200);
    expect(res.body.data.admin.role).toBe(role);
    expect((await agent.get("/api/v1/platform-admin/organizations")).status).toBe(200);
  });

  // Phase 2 (spec §11): two estates with units, payment plans and approved
  // information, and one with a draft only; the AI read sees only the two.
  it("adds the demo estates once, with approved information on two of them", async () => {
    await seedDemoData(SEED_PASSWORD);
    await seedDemoData(SEED_PASSWORD);
    const owner = newAgent();
    await login(owner, SEED_ORGANIZATIONS[0].users[0].email, SEED_PASSWORD);
    const estates = (await owner.get("/api/v1/estates")).body.data.estates as {
      name: string;
      summary: { units: { total: number }; paymentPlans: number; propertyInfo: { approvedVersion: number | null; hasDraft: boolean } };
    }[];
    expect(estates.map((estate) => estate.name).sort()).toEqual(["Cedar Court", "Palm Grove Estate", "Riverside Gardens"]);
    const byName = Object.fromEntries(estates.map((estate) => [estate.name, estate.summary]));
    expect(byName["Palm Grove Estate"]).toMatchObject({ units: { total: 12 }, paymentPlans: 3, propertyInfo: { approvedVersion: 1, hasDraft: false } });
    expect(byName["Cedar Court"]).toMatchObject({ units: { total: 6 }, paymentPlans: 1, propertyInfo: { approvedVersion: 1, hasDraft: false } });
    expect(byName["Riverside Gardens"]).toMatchObject({ units: { total: 3 }, propertyInfo: { approvedVersion: null, hasDraft: true } });

    // The second organisation has none.
    const second = newAgent();
    await login(second, SEED_ORGANIZATIONS[1].users[0].email, SEED_PASSWORD);
    expect((await second.get("/api/v1/estates")).body.data.estates).toEqual([]);
  });
});

// Phase 3 (spec §11): campaigns and 20 buyers across the stages, two reps,
// added once; reps see only theirs.
describe("demo buyers and campaigns", () => {
  it("adds three campaigns with a link each and 20 buyers across the stages, once", async () => {
    await seedDemoData(SEED_PASSWORD);
    await seedDemoData(SEED_PASSWORD);
    const owner = newAgent();
    await login(owner, SEED_ORGANIZATIONS[0].users[0].email, SEED_PASSWORD);

    const campaigns = (await owner.get("/api/v1/campaigns")).body.data.campaigns as { refCode: string; id: string; counts?: unknown }[];
    expect(campaigns.map((campaign) => campaign.refCode).sort()).toEqual(["FB-01", "IG-01", "TK-01"]);
    for (const campaign of campaigns) {
      expect((await owner.get(`/api/v1/campaigns/${campaign.id}/links`)).body.data.links).toHaveLength(1);
    }

    const list = (await owner.get("/api/v1/buyers?limit=100")).body.data;
    expect(list.counts.total).toBe(20);
    expect(list.counts).toMatchObject({ enquiry: 4, contacted: 3, qualified: 3, inspection_scheduled: 3, inspection_completed: 2, negotiation: 3, lost: 2 });

    // Each rep sees only their own; both have some.
    for (const email of [SEED_ORGANIZATIONS[0].users[1].email, SEED_ORGANIZATIONS[0].users[2].email]) {
      const rep = newAgent();
      await login(rep, email, SEED_PASSWORD);
      const mine = (await rep.get("/api/v1/buyers?limit=100")).body.data.buyers as { assignedUser?: { id: string } }[];
      expect(mine.length).toBeGreaterThan(4);
      const me = (await rep.get("/api/v1/auth/me")).body.data.user.id;
      expect(mine.every((buyer) => buyer.assignedUser?.id === me)).toBe(true);
    }

    // History: a buyer at Inspection completed has the inspection and its outcome.
    const halima = (list.buyers as { id: string; name: string }[]).find((buyer) => buyer.name === "Halima Musa")!;
    const inspections = (await owner.get(`/api/v1/inspections?buyerId=${halima.id}`)).body.data.inspections;
    expect(inspections).toHaveLength(1);
    expect(inspections[0]).toMatchObject({ status: "completed", outcome: { interestLevel: "high" } });
    const timeline = (await owner.get(`/api/v1/buyers/${halima.id}/timeline`)).body.data.events as { eventType?: string }[];
    expect(timeline.map((event) => event.eventType)).toEqual(expect.arrayContaining(["buyer_created", "inspection_scheduled", "inspection_status_changed", "stage_changed"]));

    // The second organisation has none.
    const second = newAgent();
    await login(second, SEED_ORGANIZATIONS[1].users[0].email, SEED_PASSWORD);
    expect((await second.get("/api/v1/buyers")).body.data.counts.total).toBe(0);
  });
});
