import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import TestAgent from "supertest/lib/agent";
import { latestEmail, signUpVerified, signedInPlatformAdmin } from "../helpers/api";
import { activeEstate, questionsAnswer, suggest } from "../helpers/ai";
import { fakeProvider } from "../../src/llm/provider";

// The platform-wide cap (owner's decision: USD 20 a month for now): every
// organisation together. Alert at 80% (email to platform admins, warning on
// Platform health), every AI call refused at 100%. Its own file: the cap
// counts every organisation in this test database.

let first: TestAgent;
let second: TestAgent;
let admin: Awaited<ReturnType<typeof signedInPlatformAdmin>>;

// Haiku 5.5 output costs USD 0.50 per million tokens: 2 tokens = 1 micro-dollar.
const spend = (microUsd: number) => ({ text: questionsAnswer("Is there a playground for children?"), usage: { inputTokens: 0, outputTokens: microUsd * 2, cacheReadTokens: 0, cacheWriteTokens: 0 } });

beforeAll(async () => {
  admin = await signedInPlatformAdmin();
  first = (await signUpVerified({ organizationName: "First Org" })).agent;
  second = (await signUpVerified({ organizationName: "Second Org" })).agent;
  // Each organisation's own allowance is well above the platform cap.
  const rows = (await admin.agent.get("/api/v1/platform-admin/organizations")).body.data.organizations as { id: string }[];
  for (const row of rows) await admin.agent.patch(`/api/v1/platform-admin/organizations/${row.id}/ai-allowance`).send({ monthlyAllowanceUsd: 100 });
});

beforeEach(() => fakeProvider.reset());

describe("the platform cap", () => {
  it("adds up every organisation, alerts platform admins at 80%, and stops all AI at 100%", async () => {
    const a = await activeEstate(first, "First Estate");
    const b = await activeEstate(second, "Second Estate");

    let health = (await admin.agent.get("/api/v1/platform-admin/health")).body.data.ai;
    expect(health).toMatchObject({ capMicroUsd: 20_000_000, spentMicroUsd: 0, level: "ok", provider: "fake", warnAtPercent: 80 });

    // USD 10 + USD 6 = 80% of USD 20, from two organisations.
    fakeProvider.script(spend(10_000_000));
    expect((await suggest(first, a.estateId)).status).toBe(201);
    fakeProvider.script(spend(6_000_000));
    expect((await suggest(second, b.estateId)).status).toBe(201);

    health = (await admin.agent.get("/api/v1/platform-admin/health")).body.data.ai;
    expect(health).toMatchObject({ spentMicroUsd: 16_000_000, percent: 80, level: "warning" });
    const warning = await latestEmail(admin.email);
    expect(warning?.subject).toBe("Estapath AI has used 80% of the platform's monthly cap");
    const platformLog = (await admin.agent.get("/api/v1/platform-admin/audit-events")).body.data.events as { action: string }[];
    expect(platformLog.filter((event) => event.action === "ai_usage.warning")).toHaveLength(1);

    // To 100%: every organisation's AI stops; the provider isn't called.
    fakeProvider.script(spend(4_000_000));
    expect((await suggest(first, a.estateId)).status).toBe(201);
    expect((await latestEmail(admin.email))?.subject).toBe("Estapath AI is stopped: the platform's monthly cap is reached");
    const calls = fakeProvider.calls.length;
    for (const [agent, estateId] of [
      [first, a.estateId],
      [second, b.estateId],
    ] as const) {
      const res = await suggest(agent, estateId);
      expect(res.status).toBe(503);
      expect(res.body.description).toBe("Estapath AI has reached its monthly limit for everyone and is paused until next month. Everything else in Estapath works as usual.");
    }
    expect(fakeProvider.calls.length).toBe(calls);
    expect((await admin.agent.get("/api/v1/platform-admin/health")).body.data.ai.level).toBe("reached");

    // The rest of the app is unaffected.
    expect((await first.get("/api/v1/estates")).status).toBe(200);
    expect((await second.get(`/api/v1/ai/estates/${b.estateId}`)).body.data.ai.state).toBe("active");

    // Each alert once a month, however many runs cross the line.
    const log = (await admin.agent.get("/api/v1/platform-admin/audit-events")).body.data.events as { action: string }[];
    expect(log.filter((event) => event.action === "ai_usage.limit_reached")).toHaveLength(1);
    expect(log.filter((event) => event.action === "ai_usage.warning")).toHaveLength(1);
  });
});
