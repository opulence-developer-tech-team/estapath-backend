import { beforeAll, describe, expect, it } from "vitest";
import TestAgent from "supertest/lib/agent";
import { Types } from "mongoose";
import { inviteSalesRep, newAgent, signUpVerified } from "../helpers/api";
import { asOrganization } from "../helpers/context";
import { AuditEvent } from "../../src/auditEvent/entity";
import { AuditAction } from "../../src/auditEvent/enum";
import { BaselineField } from "../../src/metricBaseline/enum";
import { MetricBaseline } from "../../src/metricBaseline/entity";

// 16 §9: who may type an earlier month, one company at a time, once per key.
type Account = Awaited<ReturnType<typeof signUpVerified>>;
let a: Account;
let b: Account;
let rep: Awaited<ReturnType<typeof inviteSalesRep>>;
const PATH = "/api/v1/metrics/baselines";
// Both companies signed up now, so last month was never measured.
let month: string;

const put = (agent: TestAgent, body: Record<string, unknown>, at = month, key: string = crypto.randomUUID()) => agent.put(`${PATH}/${at}`).set("Idempotency-Key", key).send(body);
const inA = <T>(fn: () => PromiseLike<T>) => asOrganization(new Types.ObjectId(a.organization.id), fn);

beforeAll(async () => {
  [a, b] = [await signUpVerified(), await signUpVerified()];
  rep = await inviteSalesRep(a.agent);
  month = (await a.agent.get(PATH)).body.data.lastMonth;
});

describe("who may", () => {
  it("an Owner/Admin only", async () => {
    expect((await newAgent().get(PATH)).status).toBe(401);
    expect((await put(newAgent(), { version: 0, metrics: {} })).status).toBe(401);
    expect((await rep.agent.get(PATH)).status).toBe(403);
    expect((await put(rep.agent, { version: 0, metrics: { enquiries: 9 } })).status).toBe(403);
    expect(await inA(() => MetricBaseline.countDocuments())).toBe(0);
  });

  it("not about somebody in another company", async () => {
    expect((await a.agent.get(PATH).query({ userId: b.user.id })).status).toBe(404);
    expect((await put(a.agent, { userId: b.user.id, version: 0, metrics: { enquiries: 1 } })).status).toBe(404);
    expect((await put(a.agent, { userId: rep.user.id, version: 0, metrics: { enquiries: 1 } })).status).toBe(200);
  });

  it("each company has its own, for the same month", async () => {
    expect((await put(a.agent, { version: 0, metrics: { enquiries: 11 } })).status).toBe(200);
    expect((await put(b.agent, { version: 0, metrics: { enquiries: 22 } })).status).toBe(200);
    const read = async (agent: TestAgent) => (await agent.get(PATH)).body.data.baselines.map((row: { metrics: object }) => row.metrics);
    expect(await read(a.agent)).toEqual([{ enquiries: 11 }]);
    expect(await read(b.agent)).toEqual([{ enquiries: 22 }]);
  });
});

it("the activity log names the person they were typed for", async () => {
  const { events } = (await a.agent.get("/api/v1/audit-events").query({ entity: "metric_baseline" })).body.data as { events: { subjectName?: string; details: { userId?: string } }[] };
  expect(events).toHaveLength(2);
  const about = events.find((event) => event.details.userId)!;
  expect(about.subjectName).toBe(`${rep.user.firstName} ${rep.user.lastName}`);
  expect(events.find((event) => !event.details.userId)!.subjectName).toBeUndefined();
});

it("the same key twice saves once and answers the same", async () => {
  const key = crypto.randomUUID();
  const body = { version: 1, metrics: { enquiries: 12 } };
  const [first, second] = [await put(a.agent, body, month, key), await put(a.agent, body, month, key)];
  expect([first.status, second.status]).toEqual([200, 200]);
  expect(second.body).toEqual(first.body);
  expect(second.headers["idempotent-replayed"]).toBe("true");
  expect(first.body.data.baseline).toMatchObject({ month, version: 2, metrics: { enquiries: 12 } });
  const saves = await inA(() => AuditEvent.find({ action: AuditAction.MetricBaselineSaved, "details.to.enquiries": 12 }).lean());
  expect(saves).toHaveLength(1);
  expect(saves[0].details).toMatchObject({ from: { enquiries: 11 }, to: { enquiries: 12 } });
  expect((await put(a.agent, body, month, "")).status).toBe(400);
});

it("an old version is refused and changes nothing", async () => {
  const res = await put(a.agent, { version: 1, metrics: { enquiries: 99 } });
  expect(res.status).toBe(409);
  expect(res.body.description).toContain("Someone else changed these figures");
  expect((await a.agent.get(PATH)).body.data.baselines[0].metrics).toEqual({ enquiries: 12 });
});

it("refuses anything that isn't a whole number, and keys it doesn't know", async () => {
  const good = { version: 2, metrics: { enquiries: 1 } };
  for (const metrics of [{ enquiries: -1 }, { enquiries: 1.5 }, { enquiries: "5" }, { enquiries: 1_000_001 }, { avgFirstContactMinutes: 527_041 }, { collectionsMinor: -5 }, { collectionsMinor: 0.5 }, { enquiries: { $gt: 0 } }, { rank: 1 }]) {
    expect((await put(a.agent, { ...good, metrics })).status, JSON.stringify(metrics)).toBe(400);
  }
  expect((await put(a.agent, { metrics: {} })).status).toBe(400);
  expect((await put(a.agent, { ...good, currency: "USD" })).status).toBe(400);
  for (const wrong of ["2026-13", "2026-5", "may"]) expect((await put(a.agent, good, wrong)).status, wrong).toBe(400);
  expect((await a.agent.get(PATH)).body.data.baselines[0].version).toBe(2);
});

it("takes every figure, the largest amount included, and gives them back", async () => {
  const metrics = Object.fromEntries(Object.values(BaselineField).map((field) => [field, field.endsWith("Minor") ? 1_234_567_890_000 : 24]));
  expect((await put(a.agent, { version: 2, metrics })).body.data.baseline.metrics).toEqual(metrics);
});
