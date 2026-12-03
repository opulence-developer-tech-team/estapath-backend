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
});
