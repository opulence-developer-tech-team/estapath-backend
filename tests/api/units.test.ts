import { beforeAll, describe, expect, it } from "vitest";
import TestAgent from "supertest/lib/agent";
import { Types } from "mongoose";
import { inviteSalesRep, signUpVerified } from "../helpers/api";
import { requestContext } from "../../src/utils/requestContext";
import { Unit } from "../../src/unit/entity";
import { UnitStatus } from "../../src/unit/enum";

// P2-S2: plots and units. Owner/Admins add and change them; sales reps only
// read. Sold and allocated come from sales (Phase 4), never by hand.

const PLOT = { label: "A-1", type: "plot", size: { value: 500, unit: "sqm" }, priceMinor: 1_500_000_000 };

interface IUnitRow {
  id: string;
  label: string;
  status: string;
  priceMinor: number;
  currency: string;
}

let owner: TestAgent;
let rep: TestAgent;
let orgId: string;
let estateId: string;

const addUnit = (agent: TestAgent, body: Record<string, unknown>, estate = estateId) =>
  agent.post("/api/v1/units").send({ estateId: estate, ...PLOT, ...body });

const listUnits = async (agent: TestAgent, query = "") =>
  (await agent.get(`/api/v1/units?estateId=${estateId}${query}`)).body.data.units as IUnitRow[];

// Stand-in for a Phase 4 sale: set the status directly in the organisation.
const markAs = (id: string, status: UnitStatus) =>
  requestContext.runInOrganization(new Types.ObjectId(orgId), async () => {
    await Unit.updateOne({ _id: id }, { status });
  });

beforeAll(async () => {
  const account = await signUpVerified();
  owner = account.agent;
  orgId = account.organization.id;
  rep = (await inviteSalesRep(owner)).agent;
  estateId = (await owner.post("/api/v1/estates").send({ name: "Unit Test Estate" })).body.data.estate.id;
});

describe("units", () => {
  it("an owner adds units; prices are whole minor units in the organisation's currency", async () => {
    const res = await addUnit(owner, {});
    expect(res.status).toBe(201);
    expect(res.body.data.unit).toMatchObject({ label: "A-1", status: "available", priceMinor: 1_500_000_000, currency: "NGN", estateId });

    for (const priceMinor of [0, -5, 12.5, "15000"]) {
      expect((await addUnit(owner, { label: `Bad ${priceMinor}`, priceMinor })).status, String(priceMinor)).toBe(400);
    }
  });

  it("lists units in natural order, with the estate's counts", async () => {
    await addUnit(owner, { label: "A-10" });
    await addUnit(owner, { label: "A-2", type: "house", size: { value: 1, unit: "plot" } });
    const labels = (await listUnits(rep)).map((unit) => unit.label);
    expect(labels).toEqual(["A-1", "A-2", "A-10"]);

    const estate = (await rep.get(`/api/v1/estates/${estateId}`)).body.data.estate;
    expect(estate.summary.units).toEqual({ total: 3, available: 3, reserved: 0, sold: 0, allocated: 0 });
  });

  it("refuses the same plot number in the same estate, in any letter case", async () => {
    const res = await addUnit(owner, { label: "a-1" });
    expect(res.status).toBe(409);
    expect(res.body.description).toBe("This estate already has a plot or unit with this number.");

    const other = (await owner.post("/api/v1/estates").send({ name: "Second Unit Estate" })).body.data.estate.id;
    expect((await addUnit(owner, { label: "A-1" }, other)).status).toBe(201);
  });

  it("the database refuses the same plot number sent at the same moment", async () => {
    for (let round = 0; round < 5; round++) {
      const label = `Race-${round}x`;
      const results = await Promise.all([addUnit(owner, { label }), addUnit(owner, { label: label.toUpperCase() })]);
      expect(results.map((res) => res.status).sort()).toEqual([201, 409]);
    }
  });

  it("checks the size unit against the organisation's market", async () => {
    expect((await addUnit(owner, { label: "S-1", size: { value: 2, unit: "furlong" } })).status).toBe(400);
    expect((await addUnit(owner, { label: "S-2", size: { value: 0, unit: "sqm" } })).status).toBe(400);
    expect((await addUnit(owner, { label: "S-3", type: "castle" })).status).toBe(400);
  });

  it("an owner edits, reserves, frees and removes a unit; each change is in the activity log", async () => {
    const id = (await addUnit(owner, { label: "E-1" })).body.data.unit.id;

    const edited = await owner.patch(`/api/v1/units/${id}`).send({ ...PLOT, label: "E-1B", priceMinor: 1_600_000_000 });
    expect(edited.status).toBe(200);
    expect(edited.body.data.unit).toMatchObject({ label: "E-1B", priceMinor: 1_600_000_000 });

    expect((await owner.patch(`/api/v1/units/${id}/status`).send({ status: "reserved" })).body.data.unit.status).toBe("reserved");
    expect((await owner.patch(`/api/v1/units/${id}/status`).send({ status: "available" })).body.data.unit.status).toBe("available");
    expect((await owner.patch(`/api/v1/units/${id}/status`).send({ status: "sold" })).status).toBe(400);

    expect((await owner.delete(`/api/v1/units/${id}`)).status).toBe(200);
    expect((await listUnits(owner)).map((unit) => unit.id)).not.toContain(id);
    // The number is free again once removed.
    expect((await addUnit(owner, { label: "E-1B" })).status).toBe(201);

    const events = (await owner.get("/api/v1/audit-events?entity=unit")).body.data.events as {
      action: string;
      entityId: string;
      details: Record<string, unknown>;
    }[];
    const mine = events.filter((event) => event.entityId === id);
    expect(mine.map((event) => event.action)).toEqual(["unit.deleted", "unit.status_changed", "unit.status_changed", "unit.updated", "unit.created"]);
    expect(mine.find((event) => event.action === "unit.updated")?.details).toMatchObject({
      label: "E-1B",
      previousLabel: "E-1",
      estateName: "Unit Test Estate",
      previousPriceMinor: 1_500_000_000,
      priceMinor: 1_600_000_000,
    });
  });

  it("sold and allocated units can't be edited, have their status changed by hand, or be removed", async () => {
    for (const status of [UnitStatus.Sold, UnitStatus.Allocated]) {
      const id = (await addUnit(owner, { label: `Locked-${status}` })).body.data.unit.id;
      await markAs(id, status);
      expect((await owner.patch(`/api/v1/units/${id}`).send({ ...PLOT, label: `Locked-${status}`, priceMinor: 1 })).status).toBe(409);
      expect((await owner.patch(`/api/v1/units/${id}/status`).send({ status: "available" })).status).toBe(409);
      expect((await owner.delete(`/api/v1/units/${id}`)).status).toBe(409);
    }
  });

  it("units of an archived estate can be read but not changed", async () => {
    const estate = (await owner.post("/api/v1/estates").send({ name: "Archived Unit Estate" })).body.data.estate.id;
    const id = (await addUnit(owner, { label: "Z-1" }, estate)).body.data.unit.id;
    await owner.patch(`/api/v1/estates/${estate}/archive`);

    expect((await addUnit(owner, { label: "Z-2" }, estate)).status).toBe(409);
    expect((await owner.patch(`/api/v1/units/${id}`).send({ ...PLOT, label: "Z-1" })).status).toBe(409);
    expect((await owner.get(`/api/v1/units?estateId=${estate}`)).body.data.units).toHaveLength(1);
  });

  it("keeps typed markup as plain text", async () => {
    const label = `<b>x</b>`;
    expect((await addUnit(owner, { label })).status).toBe(201);
    expect((await listUnits(owner)).map((unit) => unit.label)).toContain(label);
  });

  it("a sales rep can read but not add, change or remove units", async () => {
    const id = (await addUnit(owner, { label: "R-1" })).body.data.unit.id;
    expect((await addUnit(rep, { label: "R-2" })).status).toBe(403);
    expect((await rep.patch(`/api/v1/units/${id}`).send({ ...PLOT, label: "R-3" })).status).toBe(403);
    expect((await rep.patch(`/api/v1/units/${id}/status`).send({ status: "reserved" })).status).toBe(403);
    expect((await rep.delete(`/api/v1/units/${id}`)).status).toBe(403);
  });

  it("answers 404 for a missing estate or unit", async () => {
    const missing = "0123456789abcdef01234567";
    expect((await owner.get(`/api/v1/units?estateId=${missing}`)).status).toBe(404);
    expect((await addUnit(owner, { label: "M-1" }, missing)).status).toBe(404);
    expect((await owner.patch(`/api/v1/units/${missing}/status`).send({ status: "reserved" })).status).toBe(404);
  });

  it("the organisation's currency can't change once units have prices", async () => {
    const res = await owner.patch("/api/v1/organizations/current").send({ currency: "USD" });
    expect(res.status).toBe(409);
    expect(res.body.description).toBe("The currency cannot change once units have prices.");
  });
});

describe("units are isolated between organisations", () => {
  it("another organisation can't list, add to, change or remove them", async () => {
    const b = (await signUpVerified({ organizationName: "Units B" })).agent;
    const id = (await addUnit(owner, { label: "Iso-1" })).body.data.unit.id;

    expect((await b.get(`/api/v1/units?estateId=${estateId}`)).status).toBe(404);
    expect((await addUnit(b, { label: "Iso-2" })).status).toBe(404);
    expect((await b.patch(`/api/v1/units/${id}`).send({ ...PLOT, label: "Taken" })).status).toBe(404);
    expect((await b.patch(`/api/v1/units/${id}/status`).send({ status: "reserved" })).status).toBe(404);
    expect((await b.delete(`/api/v1/units/${id}`)).status).toBe(404);

    const bEstate = (await b.post("/api/v1/estates").send({ name: "B Estate" })).body.data.estate.id;
    expect((await b.get(`/api/v1/units?estateId=${bEstate}`)).body.data.units).toEqual([]);
    expect((await listUnits(owner)).find((unit) => unit.id === id)).toMatchObject({ label: "Iso-1", status: "available" });
  });
});

// 11 December (spec §8 Unit): bedrooms, bathrooms, house type, floor,
// finishing level and an off-plan completion date for houses and apartments.
describe("house details", () => {
  const HOUSE = { type: "house", size: { value: 1, unit: "plot" } };
  const DETAILS = { bedrooms: 4, bathrooms: 5, houseType: "semi_detached", finishing: "carcass", offPlan: true, expectedCompletion: "2027-06-30" };

  it("an owner adds and changes them on a house; the list shows them and the change is logged", async () => {
    const res = await addUnit(owner, { label: "H-1", ...HOUSE, house: DETAILS });
    expect(res.status).toBe(201);
    expect(res.body.data.unit.house).toEqual(DETAILS);
    const id = res.body.data.unit.id;

    const changed = { bedrooms: 4, bathrooms: 5, houseType: "semi_detached", finishing: "fully_finished" };
    const edited = await owner.patch(`/api/v1/units/${id}`).send({ ...PLOT, label: "H-1", ...HOUSE, house: changed });
    expect(edited.status).toBe(200);
    expect(edited.body.data.unit.house).toEqual(changed);
    expect((await listUnits(rep)).find((unit) => unit.id === id)).toMatchObject({ house: changed });

    const events = (await owner.get("/api/v1/audit-events?entity=unit")).body.data.events as { action: string; entityId: string; details: Record<string, unknown> }[];
    expect(events.find((event) => event.entityId === id && event.action === "unit.updated")?.details).toMatchObject({
      previousHouse: "4 bed · 5 bath · semi-detached · carcass · off-plan, completion 2027-06-30",
      house: "4 bed · 5 bath · semi-detached · fully finished",
    });

    // Turning the house into a plot clears them.
    const plot = await owner.patch(`/api/v1/units/${id}`).send({ ...PLOT, label: "H-1" });
    expect(plot.body.data.unit.house).toBeUndefined();
  });

  it("an apartment has a floor and no house type", async () => {
    const res = await addUnit(owner, { label: "F-3", type: "apartment", size: { value: 120, unit: "sqm" }, house: { bedrooms: 2, floor: 3 } });
    expect(res.status).toBe(201);
    expect(res.body.data.unit.house).toEqual({ bedrooms: 2, floor: 3 });
  });

  it("refuses details that don't fit the unit", async () => {
    const cases: [Record<string, unknown>, string][] = [
      [{ ...PLOT, house: { bedrooms: 2 } }, "House details are for houses and apartments, not plots."],
      [{ ...HOUSE, house: { floor: 2 } }, "Only an apartment has a floor."],
      [{ type: "apartment", house: { houseType: "duplex" } }, "An apartment has a floor, not a house type."],
      [{ ...HOUSE, house: { offPlan: true } }, "An off-plan unit needs its expected completion date."],
      [{ ...HOUSE, house: { expectedCompletion: "2027-06-30" } }, "Only an off-plan unit has an expected completion date."],
      [{ ...HOUSE, house: { bedrooms: 2.5 } }, "Bedrooms must be a whole number."],
      [{ ...HOUSE, house: { bathrooms: -1 } }, "Bathrooms can't be negative."],
      [{ ...HOUSE, house: { houseType: "castle" } }, "Please choose a house type from the list."],
      [{ ...HOUSE, house: { finishing: "luxury" } }, "Please choose carcass, semi-finished or fully finished."],
    ];
    for (const [body, message] of cases) {
      const res = await addUnit(owner, { label: "Bad-house", ...body });
      expect(res.status, message).toBe(400);
      expect(res.body.description, message).toContain(message);
    }
  });

  it("a sales rep can't set them; another organisation can't change them", async () => {
    expect((await addUnit(rep, { label: "HR-1", ...HOUSE, house: { bedrooms: 3 } })).status).toBe(403);
    const id = (await addUnit(owner, { label: "HI-1", ...HOUSE, house: { bedrooms: 3 } })).body.data.unit.id;
    const b = (await signUpVerified({ organizationName: "House B" })).agent;
    expect((await b.patch(`/api/v1/units/${id}`).send({ ...PLOT, label: "HI-1", ...HOUSE, house: { bedrooms: 9 } })).status).toBe(404);
    expect((await listUnits(owner)).find((unit) => unit.id === id)).toMatchObject({ house: { bedrooms: 3 } });
  });
});
