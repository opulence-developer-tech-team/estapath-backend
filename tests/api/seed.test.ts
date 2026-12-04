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
