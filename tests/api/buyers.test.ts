import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import TestAgent from "supertest/lib/agent";
import { Types } from "mongoose";
import { inviteSalesRep, signUpVerified } from "../helpers/api";
import { requestContext } from "../../src/utils/requestContext";
import { Buyer } from "../../src/buyer/entity";
import { BuyerContact } from "../../src/buyerContact/entity";
import { TimelineEvent } from "../../src/timeline/entity";
import { AuditEvent } from "../../src/auditEvent/entity";
import { auditEventService } from "../../src/auditEvent/service";
import { BuyerLocationType, BuyerSource, BuyerStage } from "../../src/buyer/enum";

// P3-S1: buyers. Phone numbers in E.164, one buyer per number in an
// organisation (in the database), possible duplicates shown, never merged.
// Sales reps work only their assigned buyers. Every stage change,
// assignment and switch change writes a timeline event and an audit entry
// in the same transaction.

interface IBuyerRow {
  id: string;
  name: string;
  phoneE164: string;
  stage: string;
  assignedUser?: { id: string; name: string };
}

let owner: TestAgent;
let rep: TestAgent;
let otherRep: TestAgent;
let repId: string;
let otherRepId: string;
let orgId: string;
let ownerId: string;
let outsider: TestAgent;

let phoneCounter = 1_000_000;
// A fresh valid Nigerian mobile number, typed the local way.
const nextPhone = () => `0803${String(++phoneCounter).padStart(7, "0")}`;

const BUYER = { name: "Chidi Okafor", source: "referral" };
let nameCounter = 0;
// Each buyer gets its own name unless the test gives one (the same name
// twice is the similar-name warning).
const addBuyer = (agent: TestAgent, body: Record<string, unknown> = {}) =>
  agent.post("/api/v1/buyers").send({ ...BUYER, name: `Test Buyer ${++nameCounter}`, phone: nextPhone(), ...body });

// agent.get / agent.patch … by name.
const call = (agent: TestAgent, method: string, path: string) =>
  (agent as unknown as Record<string, (url: string) => ReturnType<TestAgent["get"]>>)[method](path);

// Awaited inside the organisation: a Mongoose query runs when awaited.
const inOrg = <T>(fn: () => PromiseLike<T>) => requestContext.runInOrganization(new Types.ObjectId(orgId), async () => await fn());

const timelineFor = (buyerId: string) => inOrg(() => TimelineEvent.find({ buyerId }).sort({ occurredAt: 1, _id: 1 }).lean());
const auditFor = (buyerId: string) => inOrg(() => AuditEvent.find({ entityId: new Types.ObjectId(buyerId) }).sort({ createdAt: 1, _id: 1 }).lean());

beforeAll(async () => {
  const account = await signUpVerified();
  owner = account.agent;
  orgId = account.organization.id;
  ownerId = account.user.id;
  const first = await inviteSalesRep(owner);
  rep = first.agent;
  repId = first.user.id;
  const second = await inviteSalesRep(owner);
  otherRep = second.agent;
  otherRepId = second.user.id;
  outsider = (await signUpVerified()).agent;
});

afterEach(() => vi.restoreAllMocks());

describe("adding a buyer", () => {
  it("stores the phone in E.164, starts at Enquiry, and records contacts, a timeline event and an audit entry", async () => {
    const res = await owner.post("/api/v1/buyers").send({ ...BUYER, phone: "0803 555 0001", budgetMinMinor: 1_000_000_000, budgetMaxMinor: 2_000_000_000 });
    expect(res.status).toBe(201);
    const buyer = res.body.data.buyer;
    expect(buyer).toMatchObject({
      name: "Chidi Okafor",
      phoneE164: "+2348035550001",
      stage: "enquiry",
      source: "referral",
      locationType: "in_country",
      countryCode: "NG",
      currency: "NGN",
      timezone: "Africa/Lagos",
      preferredChannel: "whatsapp",
      salesAutomation: false,
      paymentReminders: false,
      hasSale: false,
    });
    expect(buyer.assignedUser).toBeUndefined();

    const contacts = await inOrg(() => BuyerContact.find({ buyerId: buyer.id }).lean());
    expect(contacts.map((c) => c.channel).sort()).toEqual(["call", "sms", "whatsapp"]);
    expect(contacts.every((c) => c.address === "+2348035550001")).toBe(true);
    expect(contacts.find((c) => c.channel === "whatsapp")?.isPreferred).toBe(true);

    const events = await timelineFor(buyer.id);
    expect(events.map((e) => [e.kind, (e as { eventType?: string }).eventType])).toEqual([["system_event", "buyer_created"]]);

    const audits = await auditFor(buyer.id);
    expect(audits.map((a) => a.action)).toEqual(["buyer.created"]);
    // No personal data in the audit details.
    expect(JSON.stringify(audits[0].details)).not.toMatch(/Chidi|555|\+234/);
  });

  it("accepts the number in any common format and refuses what isn't a number", async () => {
    for (const phone of ["+234 803 555 0002", "(0803) 555-0003", "2348035550004"]) {
      expect((await addBuyer(owner, { phone })).status, phone).toBe(201);
    }
    for (const phone of ["12", "0803", "080355500011234567", "+999 123"]) {
      const res = await addBuyer(owner, { phone });
      expect(res.status, phone).toBe(400);
      expect(res.body.description).toBe("Please enter a valid phone number.");
    }
    for (const phone of ["call me", "0803<script>"]) expect((await addBuyer(owner, { phone })).status, phone).toBe(400);
  });

  it("checks every field", async () => {
    const bad: [Record<string, unknown>, string][] = [
      [{ name: "" }, "Name is required."],
      [{ name: "x".repeat(121) }, "Name must be at most 120 characters."],
      [{ source: "import" }, "Please choose where the buyer came from."],
      [{ source: "carrier_pigeon" }, "Please choose where the buyer came from."],
      [{ locationType: "abroad" }, "Please choose the country the buyer lives in."],
      [{ locationType: "abroad", countryCode: "NG" }, "A buyer who lives abroad lives in another country; choose that country."],
      [{ budgetMinMinor: 5, budgetMaxMinor: 4 }, "The lowest budget can't be more than the highest."],
      [{ budgetMinMinor: "5000" }, "Lowest budget must be a number."],
      [{ budgetMaxMinor: 12.5 }, "Highest budget must be a whole number of minor units."],
      [{ enquiredAt: new Date(Date.now() + 86_400_000).toISOString() }, "The enquiry date can't be in the future."],
      [{ stage: "lost" }, "A new buyer starts at Enquiry, Contacted, Qualified, an inspection stage or Negotiation."],
      [{ stage: "purchased" }, "A new buyer starts at Enquiry, Contacted, Qualified, an inspection stage or Negotiation."],
      [{ nextActionAt: new Date().toISOString() }, "Please write the next action."],
      [{ interests: { estateIds: [String(new Types.ObjectId())] } }, "Please choose estates from your list."],
      [{ interests: { unitTypes: ["castle"] } }, ""],
    ];
    for (const [body, message] of bad) {
      const res = await addBuyer(owner, body);
      expect(res.status, JSON.stringify(body)).toBe(400);
      if (message) expect(res.body.description, JSON.stringify(body)).toBe(message);
    }
  });

  it("records a buyer abroad with their country and the organisation's interests", async () => {
    const estateId = (await owner.post("/api/v1/estates").send({ name: "Buyer Interest Estate" })).body.data.estate.id;
    const res = await addBuyer(owner, {
      locationType: "abroad",
      countryCode: "gb",
      city: "London",
      interests: { estateIds: [estateId], unitTypes: ["plot"], notes: "Corner plot" },
      stage: "qualified",
      nextAction: "Send the payment plans",
      nextActionAt: new Date(Date.now() + 86_400_000).toISOString(),
    });
    expect(res.status).toBe(201);
    expect(res.body.data.buyer).toMatchObject({
      locationType: "abroad",
      countryCode: "GB",
      city: "London",
      stage: "qualified",
      interests: { estateIds: [estateId], unitTypes: ["plot"], notes: "Corner plot" },
      nextAction: "Send the payment plans",
    });
  });

  it("stops at a phone number already used, in any format, and says whose it is", async () => {
    const first = await addBuyer(owner, { name: "Kemi Adeyemi", phone: "0803 555 0100", assignedUserId: repId });
    expect(first.status).toBe(201);

    const res = await addBuyer(owner, { name: "Someone Else", phone: "+234 803 555 0100" });
    expect(res.status).toBe(409);
    expect(res.body.message).toBe("duplicate_phone");
    expect(res.body.description).toBe("A buyer with this phone number already exists.");
    expect(res.body.data.existingBuyer).toMatchObject({ id: first.body.data.buyer.id, name: "Kemi Adeyemi", canOpen: true, assignedTo: "Tunde Bello" });

    // Another rep is told it exists but not who the buyer is.
    const fromOtherRep = await addBuyer(otherRep, { name: "Someone Else", phone: "08035550100" });
    expect(fromOtherRep.status).toBe(409);
    expect(fromOtherRep.body.data.existingBuyer).toMatchObject({ canOpen: false, assignedTo: "Tunde Bello" });
    expect(fromOtherRep.body.data.existingBuyer.name).toBeUndefined();
  });

  it("the database refuses the same number sent at the same moment", async () => {
    for (let round = 0; round < 5; round++) {
      const phone = nextPhone();
      const results = await Promise.all([
        addBuyer(owner, { name: `Race ${round} a`, phone }),
        addBuyer(owner, { name: `Race ${round} b`, phone: `+234${phone.slice(1)}` }),
      ]);
      expect(results.map((res) => res.status).sort()).toEqual([201, 409]);
    }
  });

  it("warns about the same name with another number, and adds anyway when asked (never merges)", async () => {
    await addBuyer(owner, { name: "Ngozi  Eze" });
    const warned = await addBuyer(owner, { name: "ngozi eze" });
    expect(warned.status).toBe(409);
    expect(warned.body.message).toBe("similar_names");
    expect(warned.body.data.similarBuyers[0]).toMatchObject({ name: "Ngozi  Eze", canOpen: true });
    expect(warned.body.data.similarBuyers[0].phoneHint).toMatch(/^•••\d{4}$/);

    const added = await addBuyer(owner, { name: "ngozi eze", confirmSimilar: true });
    expect(added.status).toBe(201);
    const both = await inOrg(() => Buyer.countDocuments({ nameLower: "ngozi eze" }));
    expect(both).toBe(2);
  });

  it("a sales rep's new buyer is theirs; they can't give it to someone else", async () => {
    const mine = await addBuyer(rep, { name: "Rep Own Buyer" });
    expect(mine.status).toBe(201);
    expect(mine.body.data.buyer.assignedUser).toMatchObject({ id: repId, name: "Tunde Bello" });

    expect((await addBuyer(rep, { assignedUserId: repId, name: "Rep Self Assigned" })).status).toBe(201);
    const res = await addBuyer(rep, { assignedUserId: otherRepId, name: "Rep Gives Away" });
    expect(res.status).toBe(403);
    expect(res.body.description).toBe("Only an Owner/Admin can assign a buyer to someone else.");
  });

});

describe("the campaign's rep (Q33)", () => {
  const campaignFor = async (assignedUserId?: string) => {
    const res = await owner.post("/api/v1/campaigns").send({
      name: `Rep Campaign ${++nameCounter}`,
      platform: "tiktok",
      destinationChannel: "whatsapp",
      destinationPhone: "0803 100 2000",
      leadCaptureMethod: "tracked_link",
      ...(assignedUserId && { assignedUserId }),
    });
    expect(res.status).toBe(201);
    return res.body.data.campaign.id as string;
  };

  it("an Owner/Admin who leaves the assignee empty gives the buyer to the campaign's rep", async () => {
    const campaignId = await campaignFor(repId);
    const res = await addBuyer(owner, { campaignId });
    expect(res.status).toBe(201);
    expect(res.body.data.buyer.assignedUser).toMatchObject({ id: repId });
    // The rep sees it in their list; the timeline and audit name them.
    expect((await rep.get(`/api/v1/buyers/${res.body.data.buyer.id}`)).status).toBe(200);
    const [created] = await timelineFor(res.body.data.buyer.id);
    expect((created as { data?: Record<string, unknown> }).data).toMatchObject({ assignedUserId: repId, campaignId });
    const [entry] = await auditFor(res.body.data.buyer.id);
    expect(entry.details).toMatchObject({ assignedUserId: repId });
  });

  it("an assignee chosen by the Owner/Admin wins over the campaign's rep", async () => {
    const campaignId = await campaignFor(repId);
    const res = await addBuyer(owner, { campaignId, assignedUserId: otherRepId });
    expect(res.body.data.buyer.assignedUser).toMatchObject({ id: otherRepId });
  });

  it("a campaign with no rep leaves the buyer unassigned", async () => {
    const campaignId = await campaignFor();
    const res = await addBuyer(owner, { campaignId });
    expect(res.status).toBe(201);
    expect(res.body.data.buyer.assignedUser).toBeUndefined();
  });

  it("a campaign rep who has left the team is skipped", async () => {
    const leaver = await inviteSalesRep(owner);
    const campaignId = await campaignFor(leaver.user.id);
    expect((await owner.patch(`/api/v1/users/${leaver.user.id}/deactivate`)).status).toBe(200);
    const res = await addBuyer(owner, { campaignId });
    expect(res.status).toBe(201);
    expect(res.body.data.buyer.assignedUser).toBeUndefined();
  });

  it("a sales rep's own new buyer stays theirs, whoever runs the campaign", async () => {
    const campaignId = await campaignFor(otherRepId);
    const res = await addBuyer(rep, { campaignId });
    expect(res.status).toBe(201);
    expect(res.body.data.buyer.assignedUser).toMatchObject({ id: repId });
  });
});

describe("who sees which buyers", () => {
  let repBuyer: string;
  let ownerBuyer: string;

  beforeAll(async () => {
    repBuyer = (await addBuyer(owner, { name: "Assigned To Rep", assignedUserId: repId })).body.data.buyer.id;
    ownerBuyer = (await addBuyer(owner, { name: "Owner Only Buyer" })).body.data.buyer.id;
  });

  it("a rep lists and opens only their assigned buyers; an owner sees all", async () => {
    const repList = (await rep.get("/api/v1/buyers?limit=100")).body.data.buyers as IBuyerRow[];
    expect(repList.length).toBeGreaterThan(0);
    expect(repList.every((b) => b.assignedUser?.id === repId)).toBe(true);
    expect(repList.map((b) => b.id)).toContain(repBuyer);

    const ownerList = (await owner.get("/api/v1/buyers?limit=100")).body.data.buyers as IBuyerRow[];
    expect(ownerList.map((b) => b.id)).toEqual(expect.arrayContaining([repBuyer, ownerBuyer]));

    expect((await rep.get(`/api/v1/buyers/${repBuyer}`)).status).toBe(200);
    for (const [method, path, body] of [
      ["get", `/api/v1/buyers/${ownerBuyer}`, undefined],
      ["get", `/api/v1/buyers/${ownerBuyer}/timeline`, undefined],
      ["patch", `/api/v1/buyers/${ownerBuyer}/stage`, { stage: "contacted" }],
      ["patch", `/api/v1/buyers/${ownerBuyer}/next-action`, { nextAction: "Call", nextActionAt: null }],
      ["patch", `/api/v1/buyers/${ownerBuyer}/switches`, { salesAutomation: true }],
      ["patch", `/api/v1/buyers/${ownerBuyer}`, { ...BUYER, phone: nextPhone() }],
    ] as const) {
      const res = await call(otherRep, method, path).send(body);
      expect(res.status, `${method} ${path}`).toBe(404);
    }
  });

  it("a rep's filters never widen their list: another rep's id or 'unassigned' finds nothing", async () => {
    const asOther = (await otherRep.get(`/api/v1/buyers?limit=100&assignedUserId=${repId}`)).body.data;
    expect(asOther.buyers).toEqual([]);
    expect(asOther.counts.total).toBe(0);
    const unassigned = (await otherRep.get("/api/v1/buyers?limit=100&unassigned=true")).body.data;
    expect(unassigned.buyers).toEqual([]);
    expect(unassigned.counts.total).toBe(0);
    // Their own id still works, and the owner's filters still do.
    const own = (await rep.get(`/api/v1/buyers?limit=100&assignedUserId=${repId}`)).body.data.buyers as IBuyerRow[];
    expect(own.map((b) => b.id)).toContain(repBuyer);
    const ownerUnassigned = (await owner.get("/api/v1/buyers?limit=100&unassigned=true")).body.data.buyers as IBuyerRow[];
    expect(ownerUnassigned.map((b) => b.id)).toContain(ownerBuyer);
  });

  it("only an Owner/Admin assigns or removes buyers", async () => {
    expect((await rep.patch(`/api/v1/buyers/${repBuyer}/assignment`).send({ assignedUserId: otherRepId })).status).toBe(403);
    expect((await rep.delete(`/api/v1/buyers/${repBuyer}`)).status).toBe(403);
  });

  it("assigning moves the buyer to the new rep's list, with a timeline event naming both", async () => {
    const res = await owner.patch(`/api/v1/buyers/${repBuyer}/assignment`).send({ assignedUserId: otherRepId });
    expect(res.status).toBe(200);
    expect(res.body.data.buyer.assignedUser.id).toBe(otherRepId);
    expect((await rep.get(`/api/v1/buyers/${repBuyer}`)).status).toBe(404);
    expect((await otherRep.get(`/api/v1/buyers/${repBuyer}`)).status).toBe(200);

    const timeline = (await owner.get(`/api/v1/buyers/${repBuyer}/timeline`)).body.data.events;
    expect(timeline[0]).toMatchObject({ kind: "system_event", eventType: "assigned", actorName: "Ada Obi" });
    expect(timeline[0].data).toMatchObject({ fromUserId: repId, toUserId: otherRepId, fromUserName: "Tunde Bello", toUserName: "Tunde Bello" });
    expect((await auditFor(repBuyer)).map((a) => a.action)).toContain("buyer.assigned");

    // Unassign, then back to the first rep.
    expect((await owner.patch(`/api/v1/buyers/${repBuyer}/assignment`).send({ assignedUserId: null })).body.data.buyer.assignedUser).toBeUndefined();
    expect((await owner.patch(`/api/v1/buyers/${repBuyer}/assignment`).send({ assignedUserId: repId })).status).toBe(200);
  });

  it("refuses to assign to someone inactive or outside the organisation", async () => {
    const third = await inviteSalesRep(owner);
    expect((await owner.patch(`/api/v1/users/${third.user.id}/deactivate`)).status).toBe(200);
    for (const assignedUserId of [third.user.id, String(new Types.ObjectId())]) {
      const res = await owner.patch(`/api/v1/buyers/${repBuyer}/assignment`).send({ assignedUserId });
      expect(res.status).toBe(400);
      expect(res.body.description).toBe("Please choose an active member of your team.");
    }
    expect((await addBuyer(owner, { assignedUserId: third.user.id })).status).toBe(400);
  });
});

describe("stages", () => {
  let buyerId: string;

  beforeAll(async () => {
    buyerId = (await addBuyer(rep, { name: "Stage Walker" })).body.data.buyer.id;
  });

  it("a rep moves their buyer from Enquiry to Negotiation, each move with a timeline event and an audit entry", async () => {
    const path = ["contacted", "qualified", "inspection_scheduled", "inspection_completed", "negotiation"];
    for (const stage of path) {
      const res = await rep.patch(`/api/v1/buyers/${buyerId}/stage`).send({ stage });
      expect(res.status, stage).toBe(200);
      expect(res.body.data.buyer.stage).toBe(stage);
    }
    const changes = (await timelineFor(buyerId)).filter((e) => (e as { eventType?: string }).eventType === "stage_changed");
    expect(changes.map((e) => (e as { data?: { from: string; to: string } }).data)).toEqual([
      { from: "enquiry", to: "contacted" },
      { from: "contacted", to: "qualified" },
      { from: "qualified", to: "inspection_scheduled" },
      { from: "inspection_scheduled", to: "inspection_completed" },
      { from: "inspection_completed", to: "negotiation" },
    ]);
    expect((await auditFor(buyerId)).filter((a) => a.action === "buyer.stage_changed")).toHaveLength(5);

    // Moving back is allowed too (Q32: freely between the early stages).
    expect((await rep.patch(`/api/v1/buyers/${buyerId}/stage`).send({ stage: "qualified" })).status).toBe(200);
    // The same stage again changes nothing.
    await rep.patch(`/api/v1/buyers/${buyerId}/stage`).send({ stage: "qualified" });
    expect((await auditFor(buyerId)).filter((a) => a.action === "buyer.stage_changed")).toHaveLength(6);
  });

  it("Purchased, Paying instalments and Fully paid come from a sale, never by hand", async () => {
    for (const stage of ["purchased", "paying_instalments", "fully_paid"]) {
      const res = await rep.patch(`/api/v1/buyers/${buyerId}/stage`).send({ stage });
      expect(res.status).toBe(400);
      expect(res.body.description).toBe("Purchased, Paying instalments and Fully paid are set when a sale is recorded.");
    }
  });

  it("Lost needs a reason; leaving Lost clears it", async () => {
    let res = await rep.patch(`/api/v1/buyers/${buyerId}/stage`).send({ stage: "lost" });
    expect(res.status).toBe(400);
    expect(res.body.description).toBe("Please choose why the buyer was lost.");
    res = await rep.patch(`/api/v1/buyers/${buyerId}/stage`).send({ stage: "contacted", lostReason: "price" });
    expect(res.body.description).toBe("Only a lost buyer has a reason.");

    res = await rep.patch(`/api/v1/buyers/${buyerId}/stage`).send({ stage: "lost", lostReason: "went_elsewhere", lostNote: "Bought in Ibeju" });
    expect(res.status).toBe(200);
    expect(res.body.data.buyer).toMatchObject({ stage: "lost", lostReason: "went_elsewhere", lostNote: "Bought in Ibeju" });

    res = await rep.patch(`/api/v1/buyers/${buyerId}/stage`).send({ stage: "contacted" });
    expect(res.body.data.buyer.stage).toBe("contacted");
    expect(res.body.data.buyer.lostReason).toBeUndefined();
    expect(res.body.data.buyer.lostNote).toBeUndefined();
  });

  it("a stage change and its records succeed or fail together", async () => {
    const before = await timelineFor(buyerId);
    vi.spyOn(auditEventService, "record").mockRejectedValueOnce(new Error("audit write failed"));
    const res = await rep.patch(`/api/v1/buyers/${buyerId}/stage`).send({ stage: "negotiation" });
    expect(res.status).toBe(500);
    const buyer = await inOrg(() => Buyer.findById(buyerId).lean());
    expect(buyer?.stage).toBe("contacted");
    expect(await timelineFor(buyerId)).toHaveLength(before.length);
  });

  it("a buyer already at a sale stage can't be moved by hand", async () => {
    const id = (await addBuyer(owner, { name: "Sold Buyer" })).body.data.buyer.id;
    // Stand-in for a Phase 4 sale.
    await inOrg(() => Buyer.updateOne({ _id: id }, { stage: "purchased", hasSale: true }));
    const res = await owner.patch(`/api/v1/buyers/${id}/stage`).send({ stage: "negotiation" });
    expect(res.status).toBe(409);
    expect(res.body.description).toBe("This buyer has a sale; their stage follows the sale and its payments.");
  });
});

describe("the two switches", () => {
  it("payment reminders can't be on before the buyer has a sale (API and model)", async () => {
    const id = (await addBuyer(rep, { name: "Switch Buyer" })).body.data.buyer.id;
    const res = await rep.patch(`/api/v1/buyers/${id}/switches`).send({ paymentReminders: true });
    expect(res.status).toBe(409);
    expect(res.body.description).toBe("Payment reminders can be turned on only after the buyer's first sale.");

    await expect(
      inOrg(() =>
        Buyer.create({
          name: "Model Check",
          nameLower: "model check",
          source: BuyerSource.Other,
          locationType: BuyerLocationType.InCountry,
          countryCode: "NG",
          timezone: "Africa/Lagos",
          currency: "NGN",
          stage: BuyerStage.Enquiry,
          stageChangedAt: new Date(),
          enquiredAt: new Date(),
          createdBy: new Types.ObjectId(ownerId),
          paymentReminders: true,
        })
      )
    ).rejects.toThrow(/Payment reminders can be turned on only after the buyer's first sale/);

    // With a sale (Phase 4 sets hasSale), reminders may be on.
    await inOrg(() => Buyer.updateOne({ _id: id }, { hasSale: true }));
    expect((await rep.patch(`/api/v1/buyers/${id}/switches`).send({ paymentReminders: true })).body.data.buyer.paymentReminders).toBe(true);
  });

  it("sales automation is off by default; each change is on the timeline and in the audit log", async () => {
    const id = (await addBuyer(rep, { name: "Automation Buyer" })).body.data.buyer.id;
    let res = await rep.patch(`/api/v1/buyers/${id}/switches`).send({ salesAutomation: true });
    expect(res.body.data.buyer.salesAutomation).toBe(true);
    res = await owner.patch(`/api/v1/buyers/${id}/switches`).send({ salesAutomation: false });
    expect(res.body.data.buyer.salesAutomation).toBe(false);

    const events = (await timelineFor(id)).filter((e) => (e as { eventType?: string }).eventType === "switch_changed");
    expect(events.map((e) => (e as { data?: unknown }).data)).toEqual([
      { switch: "salesAutomation", on: true },
      { switch: "salesAutomation", on: false },
    ]);
    expect((await auditFor(id)).filter((a) => a.action === "buyer.switch_changed")).toHaveLength(2);

    expect((await rep.patch(`/api/v1/buyers/${id}/switches`).send({})).body.description).toBe("Please choose a switch to change.");
    expect((await rep.patch(`/api/v1/buyers/${id}/switches`).send({ salesAutomation: "yes" })).status).toBe(400);
  });
});

describe("next action, edits and removal", () => {
  it("sets and clears the next action", async () => {
    const id = (await addBuyer(rep, { name: "Next Action Buyer" })).body.data.buyer.id;
    const when = new Date(Date.now() + 2 * 86_400_000).toISOString();
    let res = await rep.patch(`/api/v1/buyers/${id}/next-action`).send({ nextAction: "Call about the inspection", nextActionAt: when });
    expect(res.body.data.buyer).toMatchObject({ nextAction: "Call about the inspection", nextActionAt: when });
    res = await rep.patch(`/api/v1/buyers/${id}/next-action`).send({ nextAction: "", nextActionAt: when });
    expect(res.status).toBe(400);
    res = await rep.patch(`/api/v1/buyers/${id}/next-action`).send({ nextAction: null, nextActionAt: null });
    expect(res.body.data.buyer.nextAction).toBeUndefined();
    expect(res.body.data.buyer.nextActionAt).toBeUndefined();
    expect((await auditFor(id)).filter((a) => a.action === "buyer.next_action_set")).toHaveLength(2);
  });

  it("an edit can change the number, but not to another buyer's", async () => {
    const taken = await addBuyer(owner, { name: "Number Holder" });
    const id = (await addBuyer(owner, { name: "Number Changer" })).body.data.buyer.id;
    const details = { ...BUYER, name: "Number Changer", preferredChannel: "sms" };

    let res = await owner.patch(`/api/v1/buyers/${id}`).send({ ...details, phone: taken.body.data.buyer.phoneE164 });
    expect(res.status).toBe(409);
    expect(res.body.message).toBe("duplicate_phone");

    res = await owner.patch(`/api/v1/buyers/${id}`).send({ ...details, phone: "0803 555 0999" });
    expect(res.status).toBe(200);
    expect(res.body.data.buyer).toMatchObject({ phoneE164: "+2348035550999", preferredChannel: "sms" });
    const contacts = await inOrg(() => BuyerContact.find({ buyerId: id }).lean());
    expect(contacts.every((c) => c.address === "+2348035550999")).toBe(true);
    expect(contacts.filter((c) => c.isPreferred).map((c) => c.channel)).toEqual(["sms"]);
    const audit = (await auditFor(id)).find((a) => a.action === "buyer.updated");
    expect(audit?.details).toEqual({ fields: ["phoneE164", "preferredChannel"] });
  });

  it("removing a buyer hides them and frees their number", async () => {
    const created = await addBuyer(owner, { name: "Removed Buyer", phone: "0803 555 0777" });
    const id = created.body.data.buyer.id;
    expect((await owner.delete(`/api/v1/buyers/${id}`)).status).toBe(200);
    expect((await owner.get(`/api/v1/buyers/${id}`)).status).toBe(404);
    expect((await addBuyer(owner, { name: "New Holder", phone: "0803 555 0777" })).status).toBe(201);
    const kept = await inOrg(() => Buyer.findById(id).setOptions({ withDeleted: true }).lean());
    expect(kept?.isDeleted).toBe(true);
  });
});

describe("the buyers list", () => {
  let listOwner: TestAgent;

  beforeAll(async () => {
    listOwner = (await signUpVerified()).agent;
    const people = ["Amaka Nwosu", "Bola Ade", "Amaka Johnson", "Emeka Bola", "Fola Amaka"];
    for (const [index, name] of people.entries()) {
      await listOwner.post("/api/v1/buyers").send({ ...BUYER, name, phone: `0805 000 ${String(1000 + index)}`, stage: index % 2 ? "contacted" : "enquiry" });
    }
  });

  it("lists the buyers whose first enquiry is on or after a date (the dashboard's 'new this month'), with the counts and export to match", async () => {
    const own = (await signUpVerified()).agent;
    const add = (name: string, phone: string, enquiredAt?: string) => own.post("/api/v1/buyers").send({ ...BUYER, name, phone, ...(enquiredAt && { enquiredAt }) });
    expect((await add("Old Enquiry", "0805 000 2000", "2025-01-15T10:00:00.000Z")).status).toBe(201);
    expect((await add("New Enquiry", "0805 000 2001")).status).toBe(201);
    const page = (await own.get("/api/v1/buyers").query({ enquiredFrom: "2026-01-01T00:00:00.000Z" })).body.data;
    expect(page.buyers.map((buyer: { name: string }) => buyer.name)).toEqual(["New Enquiry"]);
    expect(page.counts.total).toBe(1);
    expect((await own.get("/api/v1/buyers").query({ enquiredFrom: "2025-01-01T00:00:00.000Z" })).body.data.counts.total).toBe(2);
    const csv = (await own.get("/api/v1/exports/buyers").query({ enquiredFrom: "2026-01-01T00:00:00.000Z" })).text;
    expect(csv).not.toContain("Old Enquiry");
    expect(csv).toContain("New Enquiry");
  });

  it("searches the start of any word of the name, or the number", async () => {
    const names = async (query: string) =>
      ((await listOwner.get(`/api/v1/buyers?search=${encodeURIComponent(query)}`)).body.data.buyers as IBuyerRow[]).map((b) => b.name).sort();
    expect(await names("amaka")).toEqual(["Amaka Johnson", "Amaka Nwosu", "Fola Amaka"]);
    expect(await names("bol")).toEqual(["Bola Ade", "Emeka Bola"]);
    expect(await names("maka")).toEqual([]);
    expect(await names("0805 000 1002")).toEqual(["Amaka Johnson"]);
    expect(await names("+2348050001003")).toEqual(["Emeka Bola"]);
    expect(await names("1004")).toEqual(["Fola Amaka"]);
    expect(await names(".*")).toEqual([]);
  });

  it("filters by stage, counts every stage, and pages", async () => {
    const all = (await listOwner.get("/api/v1/buyers")).body.data;
    expect(all.counts).toMatchObject({ total: 5, enquiry: 3, contacted: 2, lost: 0 });

    const contacted = (await listOwner.get("/api/v1/buyers?stage=contacted")).body.data;
    expect(contacted.buyers).toHaveLength(2);
    expect(contacted.counts.total).toBe(5);

    const first = (await listOwner.get("/api/v1/buyers?limit=2")).body.data;
    expect(first.buyers).toHaveLength(2);
    const second = (await listOwner.get(`/api/v1/buyers?limit=2&cursor=${first.nextCursor}`)).body.data;
    const third = (await listOwner.get(`/api/v1/buyers?limit=2&cursor=${second.nextCursor}`)).body.data;
    expect(third.nextCursor).toBeNull();
    const ids = [...first.buyers, ...second.buyers, ...third.buyers].map((b: IBuyerRow) => b.id);
    expect(new Set(ids).size).toBe(5);

    expect((await listOwner.get("/api/v1/buyers?cursor=nope")).status).toBe(400);
    expect((await listOwner.get("/api/v1/buyers?limit=500")).status).toBe(400);
  });
});

describe("security", () => {
  it("another organisation can't read, change, assign or remove a buyer, and its list is empty", async () => {
    const id = (await addBuyer(owner, { name: "Isolated Buyer" })).body.data.buyer.id;
    const outsiderList = (await outsider.get("/api/v1/buyers")).body.data;
    expect(outsiderList.buyers.map((b: IBuyerRow) => b.id)).not.toContain(id);
    for (const res of [
      await outsider.get(`/api/v1/buyers/${id}`),
      await outsider.get(`/api/v1/buyers/${id}/timeline`),
      await outsider.patch(`/api/v1/buyers/${id}`).send({ ...BUYER, phone: nextPhone() }),
      await outsider.patch(`/api/v1/buyers/${id}/stage`).send({ stage: "contacted" }),
      await outsider.patch(`/api/v1/buyers/${id}/assignment`).send({ assignedUserId: null }),
      await outsider.patch(`/api/v1/buyers/${id}/next-action`).send({ nextAction: "x", nextActionAt: null }),
      await outsider.patch(`/api/v1/buyers/${id}/switches`).send({ salesAutomation: true }),
      await outsider.delete(`/api/v1/buyers/${id}`),
    ]) {
      expect(res.status).toBe(404);
    }
    const buyer = await inOrg(() => Buyer.findById(id).lean());
    expect(buyer).toMatchObject({ stage: "enquiry", salesAutomation: false, isDeleted: false });
  });

  it("the same phone number can belong to a buyer in each organisation", async () => {
    const phone = nextPhone();
    expect((await addBuyer(owner, { phone })).status).toBe(201);
    expect((await addBuyer(outsider, { phone })).status).toBe(201);
  });

  it("text that looks like a script is stored and returned as plain text", async () => {
    const name = `<img src=x onerror=alert(1)> Buyer`;
    const res = await addBuyer(owner, { name, notes: "<script>alert(1)</script>" });
    expect(res.status).toBe(201);
    expect(res.body.data.buyer.name).toBe(name);
    expect(res.headers["content-type"]).toMatch(/application\/json/);
  });

  it("refuses signed-out requests", async () => {
    const res = await (await import("../helpers/api")).newAgent().get("/api/v1/buyers");
    expect(res.status).toBe(401);
  });
});
