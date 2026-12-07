import { beforeAll, describe, expect, it } from "vitest";
import TestAgent from "supertest/lib/agent";
import { inviteSalesRep, signUpVerified } from "../helpers/api";

// P2-S4: property information versions. Owner/Admins start a draft, edit
// it, approve or discard it; an approved version never changes; sales reps
// see approved versions only.

const CONTENT = {
  prices: [{ unitType: "plot", sizeLabel: "500 sqm", priceMinor: 1_500_000_000, note: "Dry land" }],
  paymentPlans: [] as { paymentPlanId: string; summary: string }[],
  titleDocuments: [{ type: "c_of_o", status: "obtained", note: "" }],
  infrastructure: [{ item: "Perimeter fence", status: "done" }],
  inspection: { days: ["saturday"], times: "10am to 2pm", meetingPoint: "Estate gate", videoAvailable: true },
  approvedOffers: [{ code: "DEC10", description: "10% off outright payment", validUntil: "2026-12-31" }],
  faqs: [{ question: "Is the land dry?", answer: "Yes, all of it." }],
  locationDescription: "Five minutes from the expressway.",
};

interface IVersionBody {
  id: string;
  version: number;
  status: string;
  basedOnVersion?: number;
  content: typeof CONTENT & { prices: { currency: string }[] };
  contentHash: string;
}

let owner: TestAgent;
let rep: TestAgent;

const newEstate = async (name: string, agent = owner) => (await agent.post("/api/v1/estates").send({ name })).body.data.estate.id as string;
const startDraft = (estateId: string, agent = owner) => agent.post("/api/v1/property-info").send({ estateId });
const save = (id: string, content: unknown, agent = owner) => agent.patch(`/api/v1/property-info/${id}`).send({ content });
const versionOf = (res: { body: { data: { version: IVersionBody } } }) => res.body.data.version;

beforeAll(async () => {
  owner = (await signUpVerified()).agent;
  rep = (await inviteSalesRep(owner)).agent;
});

describe("property information", () => {
  // 5a QA: the web app sends every section, empty ones as []; an empty
  // "What's included" list was refused, so no first draft could be saved.
  it("a draft with every section sent, the new ones empty, is saved", async () => {
    const draft = versionOf(await startDraft(await newEstate("Empty Sections Estate")));
    const saved = await save(draft.id, { ...CONTENT, included: [], extraFees: [], noExtraFees: false });
    expect(saved.status, saved.body.description).toBe(200);
    expect(versionOf(saved).content).toMatchObject({ included: [], extraFees: [], noExtraFees: false });
  });

  it("an owner starts a draft, saves it and approves it; the estate shows the approved version", async () => {
    const estateId = await newEstate("Info Estate");
    const started = await startDraft(estateId);
    expect(started.status).toBe(201);
    const draft = versionOf(started);
    expect(draft).toMatchObject({ version: 1, status: "draft" });
    expect(draft.basedOnVersion).toBeUndefined();
    expect(draft.content.prices).toEqual([]);

    const saved = await save(draft.id, CONTENT);
    expect(saved.status).toBe(200);
    expect(versionOf(saved).content.prices[0]).toMatchObject({ priceMinor: 1_500_000_000, currency: "NGN" });
    expect(versionOf(saved).contentHash).toMatch(/^[a-f0-9]{64}$/);

    let estate = (await owner.get(`/api/v1/estates/${estateId}`)).body.data.estate;
    expect(estate.summary.propertyInfo).toEqual({ approvedVersion: null, hasDraft: true });

    const approved = await owner.patch(`/api/v1/property-info/${draft.id}/approve`);
    expect(approved.status).toBe(200);
    expect(versionOf(approved)).toMatchObject({ version: 1, status: "approved" });
    estate = (await owner.get(`/api/v1/estates/${estateId}`)).body.data.estate;
    expect(estate.summary.propertyInfo).toEqual({ approvedVersion: 1, hasDraft: false });
  });

  it("an approved version can never change; editing starts a new draft from it", async () => {
    const estateId = await newEstate("Immutable Estate");
    const v1 = versionOf(await startDraft(estateId));
    await save(v1.id, CONTENT);
    const approved = versionOf(await owner.patch(`/api/v1/property-info/${v1.id}/approve`));

    for (const res of [
      await save(v1.id, { ...CONTENT, faqs: [] }),
      await owner.patch(`/api/v1/property-info/${v1.id}/approve`),
      await owner.patch(`/api/v1/property-info/${v1.id}/discard`),
    ]) {
      expect(res.status).toBe(409);
    }
    const still = versionOf(await owner.get(`/api/v1/property-info/${v1.id}`));
    expect(still.contentHash).toBe(approved.contentHash);
    expect(still.content.faqs).toHaveLength(1);

    const v2 = versionOf(await startDraft(estateId));
    expect(v2).toMatchObject({ version: 2, status: "draft", basedOnVersion: 1 });
    expect(v2.content.faqs).toEqual(CONTENT.faqs);
    expect(v2.contentHash).toBe(approved.contentHash);
  });

  it("one open draft per estate, enforced by the database", async () => {
    const estateId = await newEstate("One Draft Estate");
    expect((await startDraft(estateId)).status).toBe(201);
    const again = await startDraft(estateId);
    expect(again.status).toBe(409);
    expect(again.body.description).toBe("This estate already has a draft. Open it to keep editing.");

    for (let round = 0; round < 5; round++) {
      const raced = await newEstate(`Draft Race ${round}`);
      const results = await Promise.all([startDraft(raced), startDraft(raced)]);
      expect(results.map((res) => res.status).sort()).toEqual([201, 409]);
    }
  });

  it("a discarded draft is kept and a new one can start", async () => {
    const estateId = await newEstate("Discard Estate");
    const v1 = versionOf(await startDraft(estateId));
    const discarded = await owner.patch(`/api/v1/property-info/${v1.id}/discard`);
    expect(versionOf(discarded).status).toBe("discarded");
    expect((await save(v1.id, CONTENT)).status).toBe(409);
    expect(versionOf(await startDraft(estateId)).version).toBe(2);

    const versions = (await owner.get(`/api/v1/property-info?estateId=${estateId}`)).body.data.versions as { version: number; status: string }[];
    expect(versions.map((version) => [version.version, version.status])).toEqual([
      [2, "draft"],
      [1, "discarded"],
    ]);
  });

  it("checks plans, title documents, limits and unknown keys in the content", async () => {
    const estateId = await newEstate("Checked Estate");
    const other = await newEstate("Other Plans Estate");
    const plan = (body: string) => ({ name: `Plan ${body}`, depositType: "percent", depositBasisPoints: 3000, instalmentCount: 12, instalmentAmountRule: "equal_split" });
    const mine = (await owner.post("/api/v1/payment-plans").send({ estateId, ...plan("mine") })).body.data.paymentPlan.id;
    const theirs = (await owner.post("/api/v1/payment-plans").send({ estateId: other, ...plan("theirs") })).body.data.paymentPlan.id;
    const draft = versionOf(await startDraft(estateId));

    expect((await save(draft.id, { ...CONTENT, paymentPlans: [{ paymentPlanId: mine, summary: "30% then 12 months" }] })).status).toBe(200);
    const bad: [string, unknown][] = [
      ["another estate's plan", { ...CONTENT, paymentPlans: [{ paymentPlanId: theirs, summary: "x" }] }],
      ["the same plan twice", { ...CONTENT, paymentPlans: [{ paymentPlanId: mine, summary: "a" }, { paymentPlanId: mine, summary: "b" }] }],
      ["a title document not in the market", { ...CONTENT, titleDocuments: [{ type: "moon_deed", status: "obtained" }] }],
      ["51 prices", { ...CONTENT, prices: Array.from({ length: 51 }, () => CONTENT.prices[0]) }],
      ["a currency on a price", { ...CONTENT, prices: [{ ...CONTENT.prices[0], currency: "USD" }] }],
      ["a price as text", { ...CONTENT, prices: [{ ...CONTENT.prices[0], priceMinor: "15000" }] }],
      ["an unknown key", { ...CONTENT, secret: "x" }],
      ["an unknown key in a line", { ...CONTENT, faqs: [{ question: "q", answer: "a", isDeleted: true }] }],
      ["an operator in a line", { ...CONTENT, faqs: [{ question: { $gt: "" }, answer: "a" }] }],
      ["an operator as a plan id", { ...CONTENT, paymentPlans: [{ paymentPlanId: { $ne: null }, summary: "x" }] }],
      ["a weekday twice", { ...CONTENT, inspection: { ...CONTENT.inspection, days: ["saturday", "saturday"] } }],
    ];
    for (const [label, content] of bad) expect((await save(draft.id, content)).status, label).toBe(400);
  });

  it("an empty draft can't be approved; a plan removed since the save blocks approval", async () => {
    const estateId = await newEstate("Empty Estate");
    const draft = versionOf(await startDraft(estateId));
    const empty = await owner.patch(`/api/v1/property-info/${draft.id}/approve`);
    expect(empty.status).toBe(400);
    expect(empty.body.description).toBe("Add some information before approving.");

    const planId = (
      await owner
        .post("/api/v1/payment-plans")
        .send({ estateId, name: "Gone", depositType: "percent", depositBasisPoints: 10_000, instalmentCount: 0, instalmentAmountRule: "equal_split" })
    ).body.data.paymentPlan.id;
    await save(draft.id, { ...CONTENT, paymentPlans: [{ paymentPlanId: planId, summary: "Outright" }] });
    await owner.delete(`/api/v1/payment-plans/${planId}`);
    expect((await owner.patch(`/api/v1/property-info/${draft.id}/approve`)).status).toBe(400);
  });

  it("keeps typed markup as plain text", async () => {
    const estateId = await newEstate("Markup Info Estate");
    const draft = versionOf(await startDraft(estateId));
    const answer = `<script>alert(1)</script>`;
    await save(draft.id, { ...CONTENT, faqs: [{ question: `<img src=x onerror=alert(1)>`, answer }] });
    expect(versionOf(await owner.get(`/api/v1/property-info/${draft.id}`)).content.faqs[0].answer).toBe(answer);
  });

  it("each step is in the activity log", async () => {
    const estateId = await newEstate("Audited Info Estate");
    const draft = versionOf(await startDraft(estateId));
    await save(draft.id, CONTENT);
    await owner.patch(`/api/v1/property-info/${draft.id}/approve`);
    const next = versionOf(await startDraft(estateId));
    await owner.patch(`/api/v1/property-info/${next.id}/discard`);

    const events = (await owner.get("/api/v1/audit-events?entity=property_info")).body.data.events as {
      action: string;
      entityId: string;
      details: Record<string, unknown>;
    }[];
    const mine = events.filter((event) => [draft.id, next.id].includes(event.entityId)).map((event) => event.action);
    expect(mine).toEqual([
      "property_info.discarded",
      "property_info.draft_created",
      "property_info.approved",
      "property_info.draft_updated",
      "property_info.draft_created",
    ]);
    expect(events.find((event) => event.action === "property_info.approved" && event.entityId === draft.id)?.details).toMatchObject({
      version: 1,
      estateName: "Audited Info Estate",
    });
  });

  it("a sales rep reads approved versions only and can't change anything", async () => {
    const estateId = await newEstate("Rep Info Estate");
    const v1 = versionOf(await startDraft(estateId));
    await save(v1.id, CONTENT);
    await owner.patch(`/api/v1/property-info/${v1.id}/approve`);
    const v2 = versionOf(await startDraft(estateId));

    const listed = (await rep.get(`/api/v1/property-info?estateId=${estateId}`)).body.data.versions as { id: string }[];
    expect(listed.map((version) => version.id)).toEqual([v1.id]);
    expect((await rep.get(`/api/v1/property-info/${v1.id}`)).status).toBe(200);
    expect((await rep.get(`/api/v1/property-info/${v2.id}`)).status).toBe(404);

    expect((await startDraft(estateId, rep)).status).toBe(403);
    expect((await save(v2.id, CONTENT, rep)).status).toBe(403);
    expect((await rep.patch(`/api/v1/property-info/${v2.id}/approve`)).status).toBe(403);
    expect((await rep.patch(`/api/v1/property-info/${v2.id}/discard`)).status).toBe(403);
  });

  it("an archived estate's information can be read but not changed", async () => {
    const estateId = await newEstate("Archived Info Estate");
    const draft = versionOf(await startDraft(estateId));
    await owner.patch(`/api/v1/estates/${estateId}/archive`);
    expect((await save(draft.id, CONTENT)).status).toBe(409);
    expect((await owner.patch(`/api/v1/property-info/${draft.id}/approve`)).status).toBe(409);
    expect((await owner.get(`/api/v1/property-info/${draft.id}`)).status).toBe(200);
    // A draft can still be discarded, so nothing is left open.
    expect((await owner.patch(`/api/v1/property-info/${draft.id}/discard`)).status).toBe(200);
  });
});

describe("property information is isolated between organisations", () => {
  it("another organisation can't list, read, start, change, approve or discard it", async () => {
    const b = (await signUpVerified({ organizationName: "Info B" })).agent;
    const estateId = await newEstate("Isolated Info Estate");
    const draft = versionOf(await startDraft(estateId));
    await save(draft.id, CONTENT);

    expect((await b.get(`/api/v1/property-info?estateId=${estateId}`)).status).toBe(404);
    expect((await b.get(`/api/v1/property-info/${draft.id}`)).status).toBe(404);
    expect((await startDraft(estateId, b)).status).toBe(404);
    expect((await save(draft.id, { ...CONTENT, faqs: [] }, b)).status).toBe(404);
    expect((await b.patch(`/api/v1/property-info/${draft.id}/approve`)).status).toBe(404);
    expect((await b.patch(`/api/v1/property-info/${draft.id}/discard`)).status).toBe(404);
    expect(versionOf(await owner.get(`/api/v1/property-info/${draft.id}`))).toMatchObject({ status: "draft", content: { faqs: CONTENT.faqs } });
  });
});
