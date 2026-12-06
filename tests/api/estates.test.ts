import { beforeAll, describe, expect, it } from "vitest";
import TestAgent from "supertest/lib/agent";
import { inviteSalesRep, signUpVerified } from "../helpers/api";

// P2-S1: estates. Owner/Admins add and change them; sales reps only read.

const ESTATE = {
  name: "Palm Grove Estate",
  location: { region: "Lagos", city: "Ibeju-Lekki", area: "Eleko", address: "Off Lekki-Epe Expressway", mapUrl: "https://maps.example.com/palm" },
  description: "Dry land, 5 minutes from the expressway.",
};

let owner: TestAgent;
let rep: TestAgent;

beforeAll(async () => {
  owner = (await signUpVerified()).agent;
  rep = (await inviteSalesRep(owner)).agent;
});

describe("estates", () => {
  it("an owner adds an estate and it is listed for the team", async () => {
    const created = await owner.post("/api/v1/estates").send(ESTATE);
    expect(created.status).toBe(201);
    expect(created.body.data.estate).toMatchObject({ name: ESTATE.name, location: ESTATE.location, status: "active" });

    const listed = (await rep.get("/api/v1/estates")).body.data.estates as { id: string; name: string; summary: object }[];
    expect(listed.map((estate) => estate.name)).toContain(ESTATE.name);
    expect(listed[0].summary).toMatchObject({ units: { total: 0 }, paymentPlans: 0, propertyInfo: { approvedVersion: null, hasDraft: false } });

    const one = await rep.get(`/api/v1/estates/${created.body.data.estate.id}`);
    expect(one.status).toBe(200);
    expect(one.body.data.estate.description).toBe(ESTATE.description);
  });

  it("refuses a second estate with the same name, in any letter case", async () => {
    const res = await owner.post("/api/v1/estates").send({ ...ESTATE, name: ESTATE.name.toUpperCase() });
    expect(res.status).toBe(409);
    expect(res.body.description).toBe("You already have an estate with this name.");
  });

  it("the database refuses the same name in another letter case sent at the same moment", async () => {
    for (let round = 0; round < 5; round++) {
      const name = `Race Estate ${round}`;
      const results = await Promise.all([
        owner.post("/api/v1/estates").send({ name }),
        owner.post("/api/v1/estates").send({ name: name.toLowerCase() }),
      ]);
      expect(results.map((res) => res.status).sort()).toEqual([201, 409]);
      expect(results.find((res) => res.status === 409)!.body.description).toBe("You already have an estate with this name.");
    }
  });

  it("renaming to another estate's name in another letter case is refused", async () => {
    const id = (await owner.post("/api/v1/estates").send({ name: "Rename Source" })).body.data.estate.id;
    const res = await owner.patch(`/api/v1/estates/${id}`).send({ name: ESTATE.name.toLowerCase() });
    expect(res.status).toBe(409);
    expect((await owner.patch(`/api/v1/estates/${id}`).send({ name: "RENAME SOURCE" })).status).toBe(200);
  });

  it("checks the region against the organisation's market", async () => {
    const res = await owner.post("/api/v1/estates").send({ name: "Bad Region", location: { region: "Atlantis" } });
    expect(res.status).toBe(400);
    expect((await owner.post("/api/v1/estates").send({ name: "No Region", location: {} })).status).toBe(201);
  });

  it("accepts only web links as the map link", async () => {
    for (const mapUrl of ["javascript:alert(1)", "data:text/html,<script>alert(1)</script>", "not a link"]) {
      const res = await owner.post("/api/v1/estates").send({ name: `Map ${mapUrl.slice(0, 4)}`, location: { mapUrl } });
      expect(res.status, mapUrl).toBe(400);
    }
  });

  it("keeps typed markup as plain text", async () => {
    const name = `<script>alert("x")</script> Estate`;
    const res = await owner.post("/api/v1/estates").send({ name, description: `<img src=x onerror=alert(1)>` });
    expect(res.status).toBe(201);
    const one = (await owner.get(`/api/v1/estates/${res.body.data.estate.id}`)).body.data.estate;
    expect(one.name).toBe(name);
    expect(one.description).toBe(`<img src=x onerror=alert(1)>`);
  });

  it("an owner edits, archives and restores an estate; each change is in the activity log", async () => {
    const id = (await owner.post("/api/v1/estates").send({ name: "Cedar Court" })).body.data.estate.id;

    const edited = await owner.patch(`/api/v1/estates/${id}`).send({ name: "Cedar Court Phase 2", location: { city: "Abuja", region: "Federal Capital Territory" } });
    expect(edited.status).toBe(200);
    expect(edited.body.data.estate).toMatchObject({ name: "Cedar Court Phase 2", location: { city: "Abuja" } });

    expect((await owner.patch(`/api/v1/estates/${id}/archive`)).body.data.estate.status).toBe("archived");
    const active = (await owner.get("/api/v1/estates?status=active")).body.data.estates as { id: string }[];
    expect(active.map((estate) => estate.id)).not.toContain(id);
    expect((await owner.patch(`/api/v1/estates/${id}/restore`)).body.data.estate.status).toBe("active");

    const events = (await owner.get("/api/v1/audit-events?entity=estate")).body.data.events as { action: string; entityId: string; details: Record<string, string> }[];
    const mine = events.filter((event) => event.entityId === id).map((event) => event.action);
    expect(mine).toEqual(["estate.restored", "estate.archived", "estate.updated", "estate.created"]);
    expect(events.find((event) => event.action === "estate.updated" && event.entityId === id)?.details).toMatchObject({
      name: "Cedar Court Phase 2",
      previousName: "Cedar Court",
    });
  });

  it("a sales rep can read but not add, change or archive estates", async () => {
    const id = (await owner.post("/api/v1/estates").send({ name: "Rep Read Only" })).body.data.estate.id;
    expect((await rep.post("/api/v1/estates").send({ name: "By a rep" })).status).toBe(403);
    expect((await rep.patch(`/api/v1/estates/${id}`).send({ name: "Renamed by rep" })).status).toBe(403);
    expect((await rep.patch(`/api/v1/estates/${id}/archive`)).status).toBe(403);
    expect((await rep.patch(`/api/v1/estates/${id}/restore`)).status).toBe(403);
    expect((await rep.get(`/api/v1/estates/${id}`)).body.data.estate.name).toBe("Rep Read Only");
  });

  it("answers 404 for an estate that doesn't exist", async () => {
    expect((await owner.get("/api/v1/estates/0123456789abcdef01234567")).status).toBe(404);
  });
});

describe("estates are isolated between organisations", () => {
  it("another organisation can't list, read, change or archive them", async () => {
    const a = await signUpVerified({ organizationName: "Estates A" });
    const b = await signUpVerified({ organizationName: "Estates B" });
    const id = (await a.agent.post("/api/v1/estates").send({ name: "A's Estate" })).body.data.estate.id;
    await b.agent.post("/api/v1/estates").send({ name: "A's Estate" }); // the same name is fine in another organisation

    const listedB = (await b.agent.get("/api/v1/estates")).body.data.estates as { id: string }[];
    expect(listedB.map((estate) => estate.id)).not.toContain(id);
    expect((await b.agent.get(`/api/v1/estates/${id}`)).status).toBe(404);
    expect((await b.agent.patch(`/api/v1/estates/${id}`).send({ name: "Taken over" })).status).toBe(404);
    expect((await b.agent.patch(`/api/v1/estates/${id}/archive`)).status).toBe(404);

    const still = (await a.agent.get(`/api/v1/estates/${id}`)).body.data.estate;
    expect(still).toMatchObject({ name: "A's Estate", status: "active" });
  });
});

describe("the organisation's market", () => {
  it("lists the choices the estate screens offer", async () => {
    const res = await owner.get("/api/v1/organizations/current/market");
    expect(res.status).toBe(200);
    expect(res.body.data.market).toMatchObject({ country: "NG", currency: "NGN", phoneExample: "0803 555 0100" });
    expect(res.body.data.market.regions).toContain("Lagos");
    expect(res.body.data.market.sizeUnits).toContain("sqm");
    expect(res.body.data.market.titleDocuments.map((d: { code: string }) => d.code)).toContain("c_of_o");
  });
});
