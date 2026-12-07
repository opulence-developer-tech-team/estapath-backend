import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import TestAgent from "supertest/lib/agent";
import { inviteSalesRep, signUpVerified } from "../helpers/api";
import { activeEstate, approveContent, estateWithInfo, readyContent, suggest, switchAi } from "../helpers/ai";
import { fakeProvider } from "../../src/llm/provider";
import { AiRun } from "../../src/aiRun/entity";
import { asOrganization } from "../helpers/context";
import { Types } from "mongoose";

// Spec §15 item 13, tested through the API: the AI can't be switched on
// while the estate's approved information is incomplete, and every AI
// action checks again when it runs.

let owner: TestAgent;
let rep: TestAgent;
let other: TestAgent;
let orgId: Types.ObjectId;

interface IMissing {
  item: string;
  details: string[];
}

const status = async (estateId: string, agent = owner) => (await agent.get(`/api/v1/ai/estates/${estateId}`)).body.data.ai;
const missingOf = (body: { data: { readiness: { missing: IMissing[] } } }) => body.data.readiness.missing.map((item) => item.item);
const runs = () => asOrganization(orgId, () => AiRun.find().sort({ createdAt: 1 }).lean());

beforeAll(async () => {
  const account = await signUpVerified();
  owner = account.agent;
  orgId = new Types.ObjectId(account.organization.id);
  rep = (await inviteSalesRep(owner)).agent;
  other = (await signUpVerified({ organizationName: "Other Estates" })).agent;
});

beforeEach(() => fakeProvider.reset());

describe("switching the AI on", () => {
  it("is refused for an estate with no approved information, listing all six items", async () => {
    const estateId = (await owner.post("/api/v1/estates").send({ name: "Bare Estate" })).body.data.estate.id;
    const res = await switchAi(owner, estateId, true);
    expect(res.status).toBe(409);
    expect(res.body.description).toMatch(/can't be switched on for Bare Estate yet/);
    expect(missingOf(res.body)).toEqual([
      "prices_and_plans",
      "location_and_directions",
      "title_documents",
      "included_and_fees",
      "inspection_times",
      "buyer_questions",
    ]);
    expect((await status(estateId)).enabled).toBe(false);
  });

  it("says exactly what is missing: the fees choice and each unanswered required question", async () => {
    const { estateId } = await estateWithInfo(owner, "Partial Estate", (content) => ({
      ...content,
      extraFees: [],
      noExtraFees: false,
      faqs: content.faqs.filter((faq) => faq.key !== "survey" && faq.key !== "allocation"),
    }));
    const res = await switchAi(owner, estateId, true);
    expect(res.status).toBe(409);
    const missing: IMissing[] = res.body.data.readiness.missing;
    expect(missing.map((item) => item.item)).toEqual(["included_and_fees", "buyer_questions"]);
    expect(missing[0].details).toEqual(['Add the extra fees, or tick "No extra fees".']);
    expect(missing[1].details).toEqual([
      "Answer: When and how will my plot be allocated?",
      "Answer: Will I get a survey plan, and is it included in the price?",
    ]);
    expect(res.body.data.readiness.missingCount).toBe(3);
  });

  it('"No extra fees" ticked counts; extra fees and the tick together are refused', async () => {
    const { estateId, planId } = await estateWithInfo(owner, "No Fees Estate", (content) => ({ ...content, extraFees: [], noExtraFees: true }));
    expect((await switchAi(owner, estateId, true)).status).toBe(200);
    const draft = (await owner.post("/api/v1/property-info").send({ estateId })).body.data.version.id;
    const both = await owner.patch(`/api/v1/property-info/${draft}`).send({ content: { ...readyContent(planId), noExtraFees: true } });
    expect(both.status).toBe(400);
    expect(both.body.description).toMatch(/No extra fees/);
  });

  it("an estate with everything approved is switched on, shows active, and can be switched off", async () => {
    const { estateId } = await estateWithInfo(owner, "Ready Estate");
    const on = await switchAi(owner, estateId, true);
    expect(on.status).toBe(200);
    expect(on.body.data.ai).toMatchObject({ enabled: true, state: "active", readiness: { ready: true, missingCount: 0, missing: [] } });
    const estate = (await owner.get(`/api/v1/estates/${estateId}`)).body.data.estate;
    expect(estate.summary.ai).toEqual({ enabled: true, state: "active", ready: true, missingCount: 0 });

    const off = await switchAi(owner, estateId, false);
    expect(off.status).toBe(200);
    expect(off.body.data.ai.state).toBe("off");
    const actions = (await owner.get(`/api/v1/audit-events`)).body.data.events.map((event: { action: string }) => event.action);
    expect(actions).toEqual(expect.arrayContaining(["estate.ai_enabled", "estate.ai_disabled"]));
  });

  it("one incomplete estate of several: only that one is refused; the others work", async () => {
    const a = await estateWithInfo(owner, "Several A");
    const b = await estateWithInfo(owner, "Several B", (content) => ({ ...content, titleDocuments: [] }));
    const c = await estateWithInfo(owner, "Several C");
    expect((await switchAi(owner, a.estateId, true)).status).toBe(200);
    const refused = await switchAi(owner, b.estateId, true);
    expect(refused.status).toBe(409);
    expect(missingOf(refused.body)).toEqual(["title_documents"]);
    expect((await switchAi(owner, c.estateId, true)).status).toBe(200);

    const estates = (await owner.get("/api/v1/estates")).body.data.estates as { name: string; summary: { ai: { state: string; missingCount: number } } }[];
    const byName = new Map(estates.map((estate) => [estate.name, estate.summary.ai]));
    expect(byName.get("Several A")).toMatchObject({ state: "active" });
    expect(byName.get("Several B")).toMatchObject({ state: "off", missingCount: 1 });
    expect(byName.get("Several C")).toMatchObject({ state: "active" });

    expect((await suggest(owner, a.estateId)).status).toBe(201);
    const blocked = await suggest(owner, b.estateId);
    expect(blocked.status).toBe(409);
    expect(blocked.body.description).toMatch(/off for Several B/);
    expect(fakeProvider.calls).toHaveLength(1);
  });

  it("unapproved edits don't count: a complete draft doesn't let the AI on", async () => {
    const { estateId, planId } = await estateWithInfo(owner, "Draft Only Estate", (content) => ({ ...content, inspection: { days: [], videoAvailable: false } }));
    const draft = (await owner.post("/api/v1/property-info").send({ estateId })).body.data.version.id;
    expect((await owner.patch(`/api/v1/property-info/${draft}`).send({ content: readyContent(planId) })).status).toBe(200);
    const res = await switchAi(owner, estateId, true);
    expect(res.status).toBe(409);
    expect(missingOf(res.body)).toEqual(["inspection_times"]);
  });

  it("is refused for an archived estate", async () => {
    const { estateId } = await estateWithInfo(owner, "Archived Estate");
    await owner.patch(`/api/v1/estates/${estateId}/archive`);
    const res = await switchAi(owner, estateId, true);
    expect(res.status).toBe(409);
    expect(res.body.description).toMatch(/archived/);
  });
});

describe("every AI action checks again when it runs", () => {
  it("information removed after switching on: the AI stops, the estate is handed to a person", async () => {
    const { estateId, planId } = await activeEstate(owner, "Removed Estate");
    expect((await suggest(owner, estateId)).status).toBe(201);

    // A new approved version without the inspection times.
    const content = readyContent(planId);
    await approveContent(owner, estateId, { ...content, inspection: { ...content.inspection, times: "" } });

    const now = await status(estateId);
    expect(now).toMatchObject({ enabled: true, state: "inactive", readiness: { ready: false, missingCount: 1 } });
    const res = await suggest(owner, estateId);
    expect(res.status).toBe(409);
    expect(res.body.description).toMatch(/isn't active for Removed Estate: 1 item missing/);
    expect(missingOf(res.body)).toEqual(["inspection_times"]);
    expect(fakeProvider.calls).toHaveLength(1);

    const last = (await runs()).at(-1)!;
    expect(last).toMatchObject({ outcome: "blocked", errorCode: "estate_not_ready", costMicroUsd: 0, inputTokens: 0 });
    const events = (await owner.get(`/api/v1/audit-events`)).body.data.events as { action: string; details: { name?: string } }[];
    expect(events.find((event) => event.action === "estate.ai_handed_over")?.details.name).toBe("Removed Estate");
  });

  it("a plan taken off offer makes the estate incomplete; the impact check warns first", async () => {
    const { estateId, planId } = await activeEstate(owner, "Plan Off Estate");
    const impact = await owner.get(`/api/v1/ai/estates/${estateId}/impact?change=deactivate_plan&targetId=${planId}`);
    expect(impact.status).toBe(200);
    expect(impact.body.data.impact).toMatchObject({ enabled: true, readyNow: true, readyAfter: false, wouldDeactivate: true });
    expect(impact.body.data.impact.missingAfter[0].details[0]).toMatch(/"12 months" is no longer on offer/);
    // Asking changed nothing.
    expect((await status(estateId)).state).toBe("active");

    await owner.patch(`/api/v1/payment-plans/${planId}/active`).send({ isActive: false });
    expect((await status(estateId)).state).toBe("inactive");
    expect((await suggest(owner, estateId)).status).toBe(409);
    expect(fakeProvider.calls).toHaveLength(0);
  });

  it("the impact check before approving a draft lists what the draft would leave missing", async () => {
    const { estateId, planId } = await activeEstate(owner, "Impact Draft Estate");
    const draft = (await owner.post("/api/v1/property-info").send({ estateId })).body.data.version.id;
    await owner.patch(`/api/v1/property-info/${draft}`).send({ content: { ...readyContent(planId), locationDescription: "" } });
    const impact = (await owner.get(`/api/v1/ai/estates/${estateId}/impact?change=approve_version&targetId=${draft}`)).body.data.impact;
    expect(impact).toMatchObject({ readyNow: true, readyAfter: false, wouldDeactivate: true });
    expect(impact.missingAfter.map((item: IMissing) => item.item)).toEqual(["location_and_directions"]);

    const archive = (await owner.get(`/api/v1/ai/estates/${estateId}/impact?change=archive_estate`)).body.data.impact;
    expect(archive).toMatchObject({ readyAfter: false, wouldDeactivate: true });
  });

  it("an archived estate's AI stops even though it was on", async () => {
    const { estateId } = await activeEstate(owner, "Archive Later Estate");
    await owner.patch(`/api/v1/estates/${estateId}/archive`);
    expect((await status(estateId)).state).toBe("inactive");
    const res = await suggest(owner, estateId);
    expect(res.status).toBe(409);
    expect(res.body.description).toMatch(/archived/);
  });
});

describe("another company's estate", () => {
  it("can't be read, switched, checked or used: 404, and nothing runs", async () => {
    const { estateId } = await activeEstate(owner, "Private Estate");
    for (const res of [
      await other.get(`/api/v1/ai/estates/${estateId}`),
      await switchAi(other, estateId, false),
      await other.get(`/api/v1/ai/estates/${estateId}/impact?change=archive_estate`),
      await suggest(other, estateId),
      await other.get(`/api/v1/ai/suggestions?estateId=${estateId}`),
    ]) {
      expect(res.status).toBe(404);
    }
    expect((await status(estateId)).enabled).toBe(true);
    expect(fakeProvider.calls).toHaveLength(0);
  });
});

describe("roles and input", () => {
  it("a sales rep sees the AI state but can't change settings, run the AI or see usage", async () => {
    const { estateId } = await estateWithInfo(owner, "Rep Estate");
    expect((await rep.get(`/api/v1/ai/estates/${estateId}`)).status).toBe(200);
    for (const res of [
      await switchAi(rep, estateId, true),
      await rep.get(`/api/v1/ai/estates/${estateId}/impact?change=archive_estate`),
      await suggest(rep, estateId),
      await rep.get(`/api/v1/ai/suggestions?estateId=${estateId}`),
      await rep.patch(`/api/v1/ai/suggestions/${new Types.ObjectId()}/accept`).send({}),
      await rep.patch(`/api/v1/ai/suggestions/${new Types.ObjectId()}/reject`),
      await rep.get(`/api/v1/ai/usage`),
    ]) {
      expect(res.status).toBe(403);
    }
    expect((await status(estateId)).enabled).toBe(false);
  });

  it("refuses unknown keys, operators, strings for booleans and bad ids", async () => {
    const { estateId } = await estateWithInfo(owner, "Input Estate");
    for (const body of [{ enabled: true, force: true }, { enabled: { $ne: false } }, { enabled: "true" }, {}, { enabled: true, organizationId: String(new Types.ObjectId()) }]) {
      expect((await owner.patch(`/api/v1/ai/estates/${estateId}`).send(body)).status).toBe(400);
    }
    expect((await owner.get(`/api/v1/ai/estates/not-an-id`)).status).toBe(400);
    expect((await owner.get(`/api/v1/ai/suggestions?estateId[$ne]=x`)).status).toBe(400);
    expect((await owner.get(`/api/v1/ai/estates/${estateId}/impact?change=raise_prices&targetId=${estateId}`)).status).toBe(400);
    expect((await owner.get(`/api/v1/ai/estates/${estateId}/impact?change=archive_estate&targetId=${estateId}`)).status).toBe(400);
    expect((await owner.get(`/api/v1/ai/usage?month=2026-13`)).status).toBe(400);
    expect((await owner.get(`/api/v1/ai/usage?month[$gt]=`)).status).toBe(400);
    expect((await status(estateId)).enabled).toBe(false);
  });

  it("property information refuses a required-question key that isn't the market's, or the same key twice", async () => {
    const { estateId, planId } = await estateWithInfo(owner, "Keys Estate");
    const draft = (await owner.post("/api/v1/property-info").send({ estateId })).body.data.version.id;
    const content = readyContent(planId);
    const unknown = await owner.patch(`/api/v1/property-info/${draft}`).send({ content: { ...content, faqs: [{ key: "pool_size", question: "How big is the pool?", answer: "Big." }] } });
    expect(unknown.status).toBe(400);
    const twice = await owner.patch(`/api/v1/property-info/${draft}`).send({ content: { ...content, faqs: [...content.faqs, content.faqs[0]] } });
    expect(twice.status).toBe(400);
    const xss = await owner.patch(`/api/v1/property-info/${draft}`).send({ content: { ...content, included: ['<img src=x onerror="alert(1)">'] } });
    expect(xss.status).toBe(200);
    expect(xss.body.data.version.content.included).toEqual(['<img src=x onerror="alert(1)">']);
    expect(xss.headers["content-type"]).toMatch(/application\/json/);
  });
});
