import { beforeAll, describe, expect, it } from "vitest";
import TestAgent from "supertest/lib/agent";
import { Types } from "mongoose";
import { login, newAgent, signUpVerified } from "../helpers/api";
import { seedDemoData } from "../../src/scripts/seedDemo";
import { SEED_BUYERS, SEED_CAMPAIGNS } from "../../src/scripts/seedPipeline.data";
import { SEED_ORGANIZATIONS } from "../../src/scripts/seedData";
import { demoOrganizationIds, removeWalkthroughRecords, resetRefusal } from "../../src/scripts/walkthroughReset";
import { AppEnvironment } from "../../src/config";
import { BuyerLocationType } from "../../src/buyer/enum";
import { requestContext } from "../../src/utils/requestContext";
import { Buyer } from "../../src/buyer/entity";
import { TimelineEvent } from "../../src/timeline/entity";
import { TrackedLink } from "../../src/trackedLink/entity";
import { AuditEvent } from "../../src/auditEvent/entity";

// P3-FIX A3: npm run walkthrough:reset clears only walkthrough records
// ("QA …", qa+ emails) in the seeded demo organisations, never seeded ones
// and never another organisation, and only on estapath-test.

const SEED_PASSWORD = "Seed!Passw0rd";
const ESTATE = { location: { region: "Lagos", city: "Ibeju-Lekki" }, description: "Test estate." };

let demo: TestAgent;
let demoOrgId: Types.ObjectId;
let outsider: TestAgent;
let outsiderOrgId: Types.ObjectId;

const inOrg = <T>(orgId: Types.ObjectId, fn: () => PromiseLike<T>) => requestContext.runInOrganization(orgId, async () => await fn());
const names = async (orgId: Types.ObjectId) => (await inOrg(orgId, () => Buyer.find().select("name").lean())).map((buyer) => buyer.name).sort();

let phone = 7_000_000;
const addBuyer = (agent: TestAgent, name: string) => agent.post("/api/v1/buyers").send({ name, phone: `0805${++phone}`, source: "referral" });

beforeAll(async () => {
  await seedDemoData(SEED_PASSWORD);
  demo = newAgent();
  const res = await login(demo, SEED_ORGANIZATIONS[0].users[0].email, SEED_PASSWORD);
  demoOrgId = new Types.ObjectId(res.body.data.organization.id);
  const account = await signUpVerified();
  outsider = account.agent;
  outsiderOrgId = new Types.ObjectId(account.organization.id);
});

describe("the walkthrough reset", () => {
  it("refuses any database but estapath-test, and production", () => {
    expect(resetRefusal("estapath-test", AppEnvironment.DEVELOPMENT)).toBeNull();
    expect(resetRefusal("estapath", AppEnvironment.DEVELOPMENT)).toBe("Refused: the database is estapath, not estapath-test.");
    expect(resetRefusal("estapath-test-2", AppEnvironment.DEVELOPMENT)).toMatch(/^Refused/);
    expect(resetRefusal("Estapath-Test", AppEnvironment.DEVELOPMENT)).toMatch(/^Refused/);
    expect(resetRefusal("estapath-test", AppEnvironment.PRODUCTION)).toBe("Refused: NODE_ENV is production (database estapath-test).");
  });

  it("removes walkthrough records and what hangs off them, and nothing else", async () => {
    const seededNames = await names(demoOrgId);
    expect(seededNames).toHaveLength(SEED_BUYERS.length);

    // What a walkthrough leaves: a QA buyer with a note, a QA campaign with
    // a link, a QA estate. Beside them a buyer the walkthrough didn't make,
    // and a QA buyer in another organisation.
    const qaBuyer = (await addBuyer(demo, "QA Pipeline desktop abc")).body.data.buyer;
    expect((await demo.post(`/api/v1/buyers/${qaBuyer.id}/notes`).send({ body: "Called twice" })).status).toBe(201);
    const campaign = (
      await demo.post("/api/v1/campaigns").send({ name: "QA TikTok desktop abc", platform: "tiktok", destinationChannel: "whatsapp", destinationPhone: "0803 100 2000", leadCaptureMethod: "tracked_link" })
    ).body.data.campaign;
    expect((await demo.post(`/api/v1/campaigns/${campaign.id}/links`).send({ label: "Flyer" })).status).toBe(201);
    expect((await demo.post("/api/v1/estates").send({ ...ESTATE, name: "QA Estate desktop abc" })).status).toBe(201);
    expect((await addBuyer(demo, "Quadri Adewale")).status).toBe(201);
    expect((await addBuyer(outsider, "QA Elsewhere")).status).toBe(201);
    // A seeded buyer renamed "QA …" by hand is still a seeded buyer.
    const seeded = (await demo.get("/api/v1/buyers").query({ search: SEED_BUYERS[0].name })).body.data.buyers[0];
    const renamed = await demo.patch(`/api/v1/buyers/${seeded.id}`).send({ name: "QA Renamed Seed", phone: SEED_BUYERS[0].phone, source: SEED_BUYERS[0].source, locationType: BuyerLocationType.InCountry });
    expect(renamed.status, renamed.body.description).toBe(200);

    const counts = await removeWalkthroughRecords(await demoOrganizationIds());
    expect(counts).toMatchObject({ buyers: 1, campaigns: 1, estates: 1, trackedLinks: 1 });
    expect(counts.timelineEvents).toBeGreaterThanOrEqual(2);
    expect(counts.auditEvents).toBeGreaterThanOrEqual(3);

    expect(await names(demoOrgId)).toEqual([...seededNames.filter((name) => name !== SEED_BUYERS[0].name), "QA Renamed Seed", "Quadri Adewale"].sort());
    expect(await names(outsiderOrgId)).toEqual(["QA Elsewhere"]);
    expect(await inOrg(demoOrgId, () => TimelineEvent.countDocuments({ buyerId: new Types.ObjectId(qaBuyer.id) }))).toBe(0);
    expect(await inOrg(demoOrgId, () => TrackedLink.countDocuments({ campaignId: new Types.ObjectId(campaign.id) }))).toBe(0);
    expect(await inOrg(demoOrgId, () => AuditEvent.countDocuments({ entityId: new Types.ObjectId(qaBuyer.id) }))).toBe(0);
    const codes = (await demo.get("/api/v1/campaigns")).body.data.campaigns.map((row: { refCode: string }) => row.refCode).sort();
    expect(codes).toEqual(SEED_CAMPAIGNS.map((row) => row.refCode).sort());
    expect((await demo.get("/api/v1/estates")).body.data.estates.map((row: { name: string }) => row.name)).not.toContain("QA Estate desktop abc");

    // The seed runs again cleanly afterwards, and a second reset finds nothing.
    await seedDemoData(SEED_PASSWORD);
    expect(await removeWalkthroughRecords(await demoOrganizationIds())).toMatchObject({ buyers: 0, campaigns: 0, estates: 0, auditEvents: 0 });
  });
});
