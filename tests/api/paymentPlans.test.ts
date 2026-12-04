import { beforeAll, describe, expect, it } from "vitest";
import TestAgent from "supertest/lib/agent";
import { inviteSalesRep, signUpVerified } from "../helpers/api";

// P2-S3: payment plans. Owner/Admins add and change them; sales reps only
// read. Each deposit type and instalment rule carries its own amount.

const PERCENT = { name: "12 months", depositType: "percent", depositBasisPoints: 3000, instalmentCount: 12, instalmentAmountRule: "equal_split" };
const FIXED = {
  name: "Fixed monthly",
  depositType: "fixed",
  depositMinor: 200_000_000,
  instalmentCount: 24,
  instalmentAmountRule: "fixed_amount",
  instalmentAmountMinor: 50_000_000,
};
const OUTRIGHT = { name: "Outright", depositType: "percent", depositBasisPoints: 10_000, instalmentCount: 0, instalmentAmountRule: "equal_split" };

let owner: TestAgent;
let rep: TestAgent;
let estateId: string;

const addPlan = (agent: TestAgent, body: Record<string, unknown>, estate = estateId) =>
  agent.post("/api/v1/payment-plans").send({ estateId: estate, ...body });

const listPlans = async (agent: TestAgent, estate = estateId) =>
  (await agent.get(`/api/v1/payment-plans?estateId=${estate}`)).body.data.paymentPlans as { id: string; name: string; isActive: boolean }[];

beforeAll(async () => {
  owner = (await signUpVerified()).agent;
  rep = (await inviteSalesRep(owner)).agent;
  estateId = (await owner.post("/api/v1/estates").send({ name: "Plan Test Estate" })).body.data.estate.id;
});

describe("payment plans", () => {
  it("an owner adds percentage, fixed and outright plans in the organisation's currency", async () => {
    const percent = await addPlan(owner, PERCENT);
    expect(percent.status).toBe(201);
    expect(percent.body.data.paymentPlan).toMatchObject({ ...PERCENT, frequency: "monthly", currency: "NGN", isActive: true, estateId });
    expect(percent.body.data.paymentPlan).not.toHaveProperty("depositMinor");

    expect((await addPlan(owner, FIXED)).body.data.paymentPlan).toMatchObject(FIXED);
    expect((await addPlan(owner, OUTRIGHT)).status).toBe(201);

    expect((await listPlans(rep)).map((plan) => plan.name)).toEqual(["12 months", "Fixed monthly", "Outright"]);
    expect((await rep.get(`/api/v1/estates/${estateId}`)).body.data.estate.summary.paymentPlans).toBe(3);
  });

  it("refuses amounts that don't match the deposit type or instalment rule", async () => {
    const bad = [
      { ...PERCENT, name: "P1", depositMinor: 100 }, // percent with a fixed amount
      { ...PERCENT, name: "P2", depositBasisPoints: undefined }, // percent without one
      { ...FIXED, name: "P3", depositMinor: undefined },
      { ...FIXED, name: "P4", depositBasisPoints: 1000 },
      { ...FIXED, name: "P5", instalmentAmountMinor: undefined },
      { ...PERCENT, name: "P6", instalmentAmountMinor: 100 },
      { ...PERCENT, name: "P7", depositBasisPoints: 10_001 },
      { ...PERCENT, name: "P8", depositBasisPoints: 12.5 },
      { ...PERCENT, name: "P9", instalmentCount: 241 },
      { ...PERCENT, name: "P10", instalmentCount: "12" },
      { ...FIXED, name: "P11", depositMinor: "200000000" },
      { ...FIXED, name: "P12", instalmentAmountMinor: 0 },
      { ...PERCENT, name: "P13", frequency: "weekly" },
    ];
    for (const body of bad) expect((await addPlan(owner, body)).status, body.name).toBe(400);
  });

  it("with no instalments the deposit must be 100%", async () => {
    const res = await addPlan(owner, { ...OUTRIGHT, name: "Half now", depositBasisPoints: 5000 });
    expect(res.status).toBe(400);
    expect(res.body.description).toBe("With no instalments, the buyer pays 100% at once: choose a percentage deposit of 100.");
    expect((await addPlan(owner, { ...FIXED, name: "Fixed none", instalmentCount: 0, instalmentAmountRule: "equal_split", instalmentAmountMinor: undefined })).status).toBe(400);
  });

  it("refuses the same plan name in the same estate, in any letter case", async () => {
    const res = await addPlan(owner, { ...PERCENT, name: "12 MONTHS" });
    expect(res.status).toBe(409);
    expect(res.body.description).toBe("This estate already has a payment plan with this name.");
    const other = (await owner.post("/api/v1/estates").send({ name: "Second Plan Estate" })).body.data.estate.id;
    expect((await addPlan(owner, PERCENT, other)).status).toBe(201);
  });

  it("the database refuses the same plan name sent at the same moment", async () => {
    for (let round = 0; round < 5; round++) {
      const name = `Race Plan ${round}`;
      const results = await Promise.all([addPlan(owner, { ...PERCENT, name }), addPlan(owner, { ...PERCENT, name: name.toLowerCase() })]);
      expect(results.map((res) => res.status).sort()).toEqual([201, 409]);
    }
  });

  it("an owner edits, stops offering, offers again and removes a plan; each change is in the activity log", async () => {
    const id = (await addPlan(owner, { ...PERCENT, name: "Edit me" })).body.data.paymentPlan.id;

    // Switching to a fixed deposit drops the percentage.
    const edited = await owner.patch(`/api/v1/payment-plans/${id}`).send({ ...FIXED, name: "Edited plan" });
    expect(edited.status).toBe(200);
    expect(edited.body.data.paymentPlan).toMatchObject({ ...FIXED, name: "Edited plan" });
    expect(edited.body.data.paymentPlan).not.toHaveProperty("depositBasisPoints");

    expect((await owner.patch(`/api/v1/payment-plans/${id}/active`).send({ isActive: false })).body.data.paymentPlan.isActive).toBe(false);
    const listed = await listPlans(owner);
    expect(listed.at(-1)).toMatchObject({ id, isActive: false }); // offered plans first
    expect((await owner.patch(`/api/v1/payment-plans/${id}/active`).send({ isActive: true })).body.data.paymentPlan.isActive).toBe(true);
    expect((await owner.patch(`/api/v1/payment-plans/${id}/active`).send({ isActive: "no" })).status).toBe(400);

    expect((await owner.delete(`/api/v1/payment-plans/${id}`)).status).toBe(200);
    expect((await listPlans(owner)).map((plan) => plan.id)).not.toContain(id);
    expect((await addPlan(owner, { ...PERCENT, name: "Edited plan" })).status).toBe(201);

    const events = (await owner.get("/api/v1/audit-events?entity=payment_plan")).body.data.events as {
      action: string;
      entityId: string;
      details: Record<string, unknown>;
    }[];
    const mine = events.filter((event) => event.entityId === id);
    expect(mine.map((event) => event.action)).toEqual([
      "payment_plan.deleted",
      "payment_plan.activated",
      "payment_plan.deactivated",
      "payment_plan.updated",
      "payment_plan.created",
    ]);
    expect(mine.find((event) => event.action === "payment_plan.updated")?.details).toMatchObject({
      name: "Edited plan",
      previousName: "Edit me",
      estateName: "Plan Test Estate",
    });
  });

  it("an archived estate's plans can be read but not changed", async () => {
    const estate = (await owner.post("/api/v1/estates").send({ name: "Archived Plan Estate" })).body.data.estate.id;
    const id = (await addPlan(owner, PERCENT, estate)).body.data.paymentPlan.id;
    await owner.patch(`/api/v1/estates/${estate}/archive`);
    expect((await addPlan(owner, { ...PERCENT, name: "New" }, estate)).status).toBe(409);
    expect((await owner.patch(`/api/v1/payment-plans/${id}`).send(PERCENT)).status).toBe(409);
    expect((await owner.patch(`/api/v1/payment-plans/${id}/active`).send({ isActive: false })).status).toBe(409);
    expect((await owner.delete(`/api/v1/payment-plans/${id}`)).status).toBe(409);
    expect(await listPlans(owner, estate)).toHaveLength(1);
  });

  it("keeps typed markup as plain text", async () => {
    const name = `<svg onload=alert(1)>`;
    expect((await addPlan(owner, { ...PERCENT, name })).status).toBe(201);
    expect((await listPlans(owner)).map((plan) => plan.name)).toContain(name);
  });

  it("a sales rep can read but not add, change or remove plans", async () => {
    const id = (await addPlan(owner, { ...PERCENT, name: "Rep read" })).body.data.paymentPlan.id;
    expect((await addPlan(rep, { ...PERCENT, name: "By rep" })).status).toBe(403);
    expect((await rep.patch(`/api/v1/payment-plans/${id}`).send(PERCENT)).status).toBe(403);
    expect((await rep.patch(`/api/v1/payment-plans/${id}/active`).send({ isActive: false })).status).toBe(403);
    expect((await rep.delete(`/api/v1/payment-plans/${id}`)).status).toBe(403);
  });

  it("answers 404 for a missing estate or plan", async () => {
    const missing = "0123456789abcdef01234567";
    expect((await owner.get(`/api/v1/payment-plans?estateId=${missing}`)).status).toBe(404);
    expect((await addPlan(owner, { ...PERCENT, name: "Nowhere" }, missing)).status).toBe(404);
    expect((await owner.patch(`/api/v1/payment-plans/${missing}`).send(PERCENT)).status).toBe(404);
  });
});

describe("payment plans are isolated between organisations", () => {
  it("another organisation can't list, add to, change or remove them", async () => {
    const b = (await signUpVerified({ organizationName: "Plans B" })).agent;
    const id = (await addPlan(owner, { ...PERCENT, name: "Iso plan" })).body.data.paymentPlan.id;

    expect((await b.get(`/api/v1/payment-plans?estateId=${estateId}`)).status).toBe(404);
    expect((await addPlan(b, { ...PERCENT, name: "Iso 2" })).status).toBe(404);
    expect((await b.patch(`/api/v1/payment-plans/${id}`).send({ ...PERCENT, name: "Taken" })).status).toBe(404);
    expect((await b.patch(`/api/v1/payment-plans/${id}/active`).send({ isActive: false })).status).toBe(404);
    expect((await b.delete(`/api/v1/payment-plans/${id}`)).status).toBe(404);
    expect((await listPlans(owner)).find((plan) => plan.id === id)).toMatchObject({ name: "Iso plan", isActive: true });
  });
});
