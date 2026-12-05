import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import TestAgent from "supertest/lib/agent";
import { Types } from "mongoose";
import { inviteSalesRep, newAgent, signUpVerified } from "../helpers/api";
import { requestContext } from "../../src/utils/requestContext";
import { Campaign } from "../../src/campaign/entity";
import { LinkClick, TrackedLink } from "../../src/trackedLink/entity";
import { BuyerAttribution } from "../../src/buyerAttribution/entity";
import { AuditEvent } from "../../src/auditEvent/entity";
import { AuditAction, AuditEntity } from "../../src/auditEvent/enum";
import { trackedLinkService } from "../../src/trackedLink/service";
import { Organization } from "../../src/organization/entity";
import { OrganizationStatus } from "../../src/organization/enum";

// P3-S3: campaigns with reference codes, tracked links and QR codes. The
// short link records the click (IP and browser hashed, never stored raw)
// before sending the buyer to the campaign's destination; WhatsApp opens
// with the reference code in the message.

let owner: TestAgent;
let rep: TestAgent;
let orgId: string;
let outsider: TestAgent;
let outsiderOrgId: string;
let estateId: string;

const WHATSAPP = {
  name: "TikTok December",
  platform: "tiktok",
  destinationChannel: "whatsapp",
  destinationPhone: "0803 100 2000",
  prefilledMessage: "Hi, I'm interested in Palm Estate",
  leadCaptureMethod: "tracked_link",
};

let nameCounter = 0;
const addCampaign = async (agent: TestAgent, body: Record<string, unknown> = {}) => {
  const res = await agent.post("/api/v1/campaigns").send({ ...WHATSAPP, name: `Campaign ${++nameCounter}`, ...body });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body.data.campaign as { id: string; refCode: string; whatsappMessage?: string };
};
const addLink = async (agent: TestAgent, campaignId: string, body: Record<string, unknown> = {}) => {
  const res = await agent.post(`/api/v1/campaigns/${campaignId}/links`).send({ label: "Lekki billboard", ...body });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body.data.link as { id: string; slug: string; url: string };
};

const inOrg = <T>(id: string, fn: () => PromiseLike<T>) => requestContext.runInOrganization(new Types.ObjectId(id), async () => await fn());
const clicksFor = (linkId: string) => inOrg(orgId, () => LinkClick.find({ trackedLinkId: linkId }).lean());

beforeAll(async () => {
  const account = await signUpVerified();
  owner = account.agent;
  orgId = account.organization.id;
  rep = (await inviteSalesRep(owner)).agent;
  const other = await signUpVerified();
  outsider = other.agent;
  outsiderOrgId = other.organization.id;
  estateId = (await owner.post("/api/v1/estates").send({ name: "Palm Estate", location: { region: "Lagos", city: "Lekki" } })).body.data.estate.id;
});

afterEach(() => vi.restoreAllMocks());

describe("campaigns", () => {
  it("an owner adds a WhatsApp campaign: a code from the platform, the number in E.164, the message with the code", async () => {
    const res = await owner.post("/api/v1/campaigns").send({ ...WHATSAPP, estateId, adSpendMinor: 50_000_000, startDate: "2026-12-01", endDate: "2026-12-31" });
    expect(res.status).toBe(201);
    const campaign = res.body.data.campaign;
    expect(campaign).toMatchObject({
      name: "TikTok December",
      platform: "tiktok",
      refCode: expect.stringMatching(/^TK-\d{2}$/),
      destinationChannel: "whatsapp",
      destinationPhoneE164: "+2348031002000",
      leadCaptureMethod: "tracked_link",
      estateId,
      adSpendMinor: 50_000_000,
      currency: "NGN",
      status: "active",
      stats: { links: 0, clicks: 0, buyers: 0 },
    });
    expect(campaign.whatsappMessage).toBe(`Hi, I'm interested in Palm Estate [ref ${campaign.refCode}]`);
    const audits = await inOrg(orgId, () => AuditEvent.find({ entity: AuditEntity.Campaign, entityId: new Types.ObjectId(campaign.id) }).lean());
    expect(audits.map((a) => a.action)).toEqual(["campaign.created"]);
  });

  it("generated codes count up per platform and never repeat, removed campaigns included", async () => {
    const first = await addCampaign(owner, { platform: "snapchat" });
    const second = await addCampaign(owner, { platform: "snapchat" });
    expect(first.refCode).toBe("SC-01");
    expect(second.refCode).toBe("SC-02");
    expect((await owner.delete(`/api/v1/campaigns/${second.id}`)).status).toBe(200);
    expect((await addCampaign(owner, { platform: "snapchat" })).refCode).toBe("SC-03");
  });

  it("a typed code is used as given (upper case) and is unique in any letter case, removed or not", async () => {
    const campaign = await addCampaign(owner, { refCode: "lekki-bb1" });
    expect(campaign.refCode).toBe("LEKKI-BB1");
    expect((await owner.post("/api/v1/campaigns").send({ ...WHATSAPP, refCode: "Lekki-BB1" })).status).toBe(409);
    await owner.delete(`/api/v1/campaigns/${campaign.id}`);
    expect((await owner.post("/api/v1/campaigns").send({ ...WHATSAPP, refCode: "LEKKI-BB1" })).status).toBe(409);
    // Another organisation may use it.
    expect((await outsider.post("/api/v1/campaigns").send({ ...WHATSAPP, refCode: "LEKKI-BB1" })).status).toBe(201);
  });

  it("the database refuses the same code sent at the same moment", async () => {
    const results = await Promise.all(
      Array.from({ length: 5 }, (_, index) => owner.post("/api/v1/campaigns").send({ ...WHATSAPP, name: `Race ${index}`, refCode: "RACE-01" }))
    );
    expect(results.map((r) => r.status).sort()).toEqual([201, 409, 409, 409, 409]);
  });

  it("campaigns added at the same moment each get their own generated code", async () => {
    const results = await Promise.all(Array.from({ length: 4 }, (_, index) => owner.post("/api/v1/campaigns").send({ ...WHATSAPP, name: `Gen ${index}`, platform: "x" })));
    expect(results.map((r) => r.status)).toEqual([201, 201, 201, 201]);
    const codes = results.map((r) => r.body.data.campaign.refCode);
    expect(new Set(codes).size).toBe(4);
  });

  it("checks every field and each channel's destination", async () => {
    const bad: Record<string, unknown>[] = [
      { ...WHATSAPP, name: "" },
      { ...WHATSAPP, platform: "myspace" },
      { ...WHATSAPP, platform: "referral" },
      { ...WHATSAPP, destinationChannel: "email" },
      { ...WHATSAPP, destinationPhone: "not a phone" },
      { ...WHATSAPP, destinationPhone: "" },
      { ...WHATSAPP, destinationChannel: "messenger", destinationPageId: "" },
      { ...WHATSAPP, destinationChannel: "instagram", destinationPageId: "bad page!" },
      { ...WHATSAPP, destinationChannel: "external_link", destinationUrl: "http://example.com" },
      { ...WHATSAPP, destinationChannel: "external_link", destinationUrl: "javascript:alert(1)" },
      { ...WHATSAPP, leadCaptureMethod: "meta_lead_ads" },
      { ...WHATSAPP, refCode: "AB" },
      { ...WHATSAPP, refCode: "TOO-LONG-CODE1" },
      { ...WHATSAPP, refCode: "NO SPACE" },
      { ...WHATSAPP, prefilledMessage: "x".repeat(141) },
      // Fits alone, too long once " [ref " + a 12-character code + "]" is added.
      { ...WHATSAPP, prefilledMessage: "x".repeat(122) },
      { ...WHATSAPP, estateId: new Types.ObjectId().toString() },
      { ...WHATSAPP, assignedUserId: new Types.ObjectId().toString() },
      { ...WHATSAPP, adSpendMinor: 1.5 },
      { ...WHATSAPP, adSpendMinor: "100" },
      { ...WHATSAPP, startDate: "2026-12-10", endDate: "2026-12-01" },
      { ...WHATSAPP, startDate: "10/12/2026" },
      { ...WHATSAPP, status: "ended" },
    ];
    const failures: string[] = [];
    for (const body of bad) {
      const res = await owner.post("/api/v1/campaigns").send(body);
      if (res.status !== 400) failures.push(`${JSON.stringify(body).slice(0, 120)} → ${res.status}`);
    }
    expect(failures).toEqual([]);
  });

  it("the longest message still fits WhatsApp's 140 characters with the longest code", async () => {
    const campaign = await addCampaign(owner, { prefilledMessage: "x".repeat(121), refCode: "ABCDEFGHIJ12" });
    expect(campaign.whatsappMessage).toHaveLength(140);
  });

  it("other channels: Messenger and Instagram take the account name, a link an https address", async () => {
    const messenger = await owner.post("/api/v1/campaigns").send({ ...WHATSAPP, destinationChannel: "messenger", destinationPageId: "@palmestates" });
    expect(messenger.body.data.campaign.destinationPageId).toBe("palmestates");
    expect(messenger.body.data.campaign.whatsappMessage).toBeUndefined();
    expect(messenger.body.data.campaign.destinationPhoneE164).toBeUndefined();
    const link = await owner.post("/api/v1/campaigns").send({ ...WHATSAPP, destinationChannel: "external_link", destinationUrl: "https://palmestates.example/book" });
    expect(link.status).toBe(201);
  });

  it("the code never changes on edit; an edit and a status change are audited", async () => {
    const campaign = await addCampaign(owner);
    const edited = await owner.patch(`/api/v1/campaigns/${campaign.id}`).send({ ...WHATSAPP, name: "Renamed", refCode: "NEW-01" });
    expect(edited.status).toBe(400);
    const ok = await owner.patch(`/api/v1/campaigns/${campaign.id}`).send({ ...WHATSAPP, name: "Renamed" });
    expect(ok.body.data.campaign).toMatchObject({ name: "Renamed", refCode: campaign.refCode });
    const paused = await owner.patch(`/api/v1/campaigns/${campaign.id}/status`).send({ status: "paused" });
    expect(paused.body.data.campaign.status).toBe("paused");
    const actions = (await inOrg(orgId, () => AuditEvent.find({ entityId: new Types.ObjectId(campaign.id) }).sort({ createdAt: 1 }).lean())).map((a) => a.action);
    expect(actions).toEqual(["campaign.created", "campaign.updated", "campaign.status_changed"]);
  });

  it("sales reps read campaigns but can't add, change or remove them, or see their links", async () => {
    const campaign = await addCampaign(owner);
    expect((await rep.get("/api/v1/campaigns")).status).toBe(200);
    expect((await rep.get(`/api/v1/campaigns/${campaign.id}`)).status).toBe(200);
    for (const res of [
      await rep.post("/api/v1/campaigns").send(WHATSAPP),
      await rep.patch(`/api/v1/campaigns/${campaign.id}`).send(WHATSAPP),
      await rep.patch(`/api/v1/campaigns/${campaign.id}/status`).send({ status: "ended" }),
      await rep.delete(`/api/v1/campaigns/${campaign.id}`),
      await rep.get(`/api/v1/campaigns/${campaign.id}/links`),
      await rep.post(`/api/v1/campaigns/${campaign.id}/links`).send({ label: "x" }),
    ]) {
      expect(res.status).toBe(403);
    }
  });
});

describe("tracked links and QR codes", () => {
  it("adds a link with a 7-character slug and its short address; the QR code is SVG of that address", async () => {
    const campaign = await addCampaign(owner);
    const link = await addLink(owner, campaign.id, { utm: { source: "billboard", medium: "outdoor" } });
    expect(link.slug).toMatch(/^[A-Za-z0-9]{7}$/);
    expect(link.url).toBe(`http://localhost:4000/l/${link.slug}`);
    const qr = await owner.get(`/api/v1/campaigns/${campaign.id}/links/${link.id}/qr.svg`);
    expect(qr.status).toBe(200);
    expect(qr.headers["content-type"]).toMatch(/image\/svg\+xml/);
    expect(String(qr.body ?? qr.text)).toContain("<svg");
    const list = await owner.get(`/api/v1/campaigns/${campaign.id}/links`);
    expect(list.body.data.links).toHaveLength(1);
    expect(list.body.data.links[0]).toMatchObject({ label: "Lekki billboard", clicks: 0, utmDefaults: { source: "billboard", medium: "outdoor" } });
  });

  it("slugs are unique across organisations (in the database)", async () => {
    const campaign = await addCampaign(owner);
    const first = await addLink(owner, campaign.id);
    const outsiderCampaign = await addCampaign(outsider);
    // Force the same slug: the database refuses it; the API retries with a new one.
    const spy = vi.spyOn(trackedLinkService, "randomSlug").mockReturnValueOnce(first.slug);
    const second = await addLink(outsider, outsiderCampaign.id);
    expect(spy).toHaveBeenCalledTimes(2);
    expect(second.slug).not.toBe(first.slug);
    await expect(inOrg(outsiderOrgId, () => TrackedLink.create({ campaignId: outsiderCampaign.id, slug: first.slug, label: "dup", createdBy: new Types.ObjectId() }))).rejects.toThrow(/duplicate key/);
  });

  it("checks the link", async () => {
    const campaign = await addCampaign(owner);
    for (const body of [{}, { label: "" }, { label: "x".repeat(81) }, { label: "ok", utm: { source: "x".repeat(101) } }, { label: "ok", utm: { evil: "1" } }, { label: "ok", slug: "Abcdefg" }]) {
      expect((await owner.post(`/api/v1/campaigns/${campaign.id}/links`).send(body)).status, JSON.stringify(body).slice(0, 60)).toBe(400);
    }
  });
});

describe("the short link", () => {
  it("records the click with hashed IP and browser, then sends the buyer to WhatsApp with the code in the message", async () => {
    const campaign = await addCampaign(owner);
    const link = await addLink(owner, campaign.id, { utm: { source: "billboard" } });
    const res = await newAgent().get(`/l/${link.slug}?utm_medium=qr&utm_source=flyer`).set("User-Agent", "Mozilla/5.0 (Test Phone)");
    expect(res.status).toBe(302);
    const location = new URL(res.headers.location);
    expect(`${location.origin}${location.pathname}`).toBe("https://wa.me/2348031002000");
    expect(location.searchParams.get("text")).toBe(`Hi, I'm interested in Palm Estate [ref ${campaign.refCode}]`);
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(res.headers["referrer-policy"]).toBe("no-referrer");

    const clicks = await clicksFor(link.id);
    expect(clicks).toHaveLength(1);
    const click = clicks[0];
    expect(click.utm).toMatchObject({ source: "flyer", medium: "qr" });
    expect(click.ipHash).toMatch(/^[a-f0-9]{64}$/);
    expect(click.userAgentHash).toMatch(/^[a-f0-9]{64}$/);
    // Never the raw values.
    expect(JSON.stringify(click)).not.toMatch(/127\.0\.0\.1|Test Phone|Mozilla/);

    const stats = (await owner.get(`/api/v1/campaigns/${campaign.id}`)).body.data.campaign.stats;
    expect(stats).toMatchObject({ links: 1, clicks: 1 });
  });

  it("Messenger, Instagram and web links use their own addresses", async () => {
    const messenger = await addCampaign(owner, { destinationChannel: "messenger", destinationPageId: "palmestates" });
    const instagram = await addCampaign(owner, { destinationChannel: "instagram", destinationPageId: "palm.estates" });
    const web = await addCampaign(owner, { destinationChannel: "external_link", destinationUrl: "https://palmestates.example/book?x=1" });
    const go = async (campaignId: string) => (await newAgent().get(`/l/${(await addLink(owner, campaignId)).slug}`)).headers.location;
    expect(await go(messenger.id)).toBe(`https://m.me/palmestates?ref=${messenger.refCode}`);
    expect(await go(instagram.id)).toBe("https://ig.me/m/palm.estates");
    expect(await go(web.id)).toBe("https://palmestates.example/book?x=1");
  });

  it("an unknown or malformed slug is a plain 404 page that echoes nothing back", async () => {
    for (const slug of ["Zzzzzzz", "short", "<script>", "%3Cimg%20src%3Dx%3E", "aaaaaaa'"]) {
      const res = await newAgent().get(`/l/${slug}`);
      expect(res.status, slug).toBe(404);
      expect(res.headers["content-type"]).toMatch(/text\/html/);
      expect(res.text).not.toMatch(/script|img/i);
    }
  });

  it("a switched-off link, a paused or removed campaign, or a suspended organisation stops redirecting and records nothing", async () => {
    const campaign = await addCampaign(owner);
    const link = await addLink(owner, campaign.id);
    const expectGone = async () => {
      const res = await newAgent().get(`/l/${link.slug}`);
      expect(res.status).toBe(410);
      expect(res.headers.location).toBeUndefined();
    };

    await owner.patch(`/api/v1/campaigns/${campaign.id}/links/${link.id}/status`).send({ status: "disabled" });
    await expectGone();
    await owner.patch(`/api/v1/campaigns/${campaign.id}/links/${link.id}/status`).send({ status: "active" });
    expect((await newAgent().get(`/l/${link.slug}`)).status).toBe(302);

    await owner.patch(`/api/v1/campaigns/${campaign.id}/status`).send({ status: "paused" });
    await expectGone();
    await owner.patch(`/api/v1/campaigns/${campaign.id}/status`).send({ status: "active" });
    expect((await newAgent().get(`/l/${link.slug}`)).status).toBe(302);

    await Organization.updateOne({ _id: orgId }, { status: OrganizationStatus.Suspended });
    try {
      await expectGone();
    } finally {
      await Organization.updateOne({ _id: orgId }, { status: OrganizationStatus.Active });
    }

    await owner.delete(`/api/v1/campaigns/${campaign.id}`);
    await expectGone();
    // Only the two times it redirected.
    expect(await clicksFor(link.id)).toHaveLength(2);
  });

  it("an ended campaign is ended for good: its links stay gone and it can't be started again", async () => {
    const campaign = await addCampaign(owner);
    const link = await addLink(owner, campaign.id);
    expect((await owner.patch(`/api/v1/campaigns/${campaign.id}/status`).send({ status: "ended" })).status).toBe(200);
    expect((await newAgent().get(`/l/${link.slug}`)).status).toBe(410);
    for (const status of ["active", "paused"]) {
      const res = await owner.patch(`/api/v1/campaigns/${campaign.id}/status`).send({ status });
      expect(res.status).toBe(400);
      expect(res.body.description).toBe("An ended campaign can't be started again.");
    }
    expect((await newAgent().get(`/l/${link.slug}`)).status).toBe(410);
    expect((await owner.get(`/api/v1/campaigns/${campaign.id}`)).body.data.campaign.status).toBe("ended");
  });

  it("a click that can't be written still sends the buyer on", async () => {
    const campaign = await addCampaign(owner);
    const link = await addLink(owner, campaign.id);
    vi.spyOn(trackedLinkService, "recordClick").mockRejectedValueOnce(new Error("write failed"));
    expect((await newAgent().get(`/l/${link.slug}`)).status).toBe(302);
  });

  it("clicks can't be changed, and are removed by the database after 400 days", async () => {
    const campaign = await addCampaign(owner);
    const link = await addLink(owner, campaign.id);
    await newAgent().get(`/l/${link.slug}`);
    const [click] = await clicksFor(link.id);
    await expect(inOrg(orgId, () => LinkClick.updateOne({ _id: click._id }, { ipHash: "0".repeat(64) }))).rejects.toThrow();
    const indexes = await LinkClick.collection.indexes();
    expect(indexes.find((index) => index.name === "link_click_ttl")?.expireAfterSeconds).toBe(400 * 24 * 60 * 60);
  });
});

describe("a buyer's campaign", () => {
  it("adding a buyer with a campaign records the first touch with its code, and the campaign counts the buyer", async () => {
    const campaign = await addCampaign(owner);
    const res = await rep.post("/api/v1/buyers").send({ name: "Campaign Buyer", phone: "0803 999 0001", source: "tiktok", campaignId: campaign.id });
    expect(res.status).toBe(201);
    expect(res.body.data.buyer.campaignId).toBe(campaign.id);
    const touches = await inOrg(orgId, () => BuyerAttribution.find({ buyerId: res.body.data.buyer.id }).lean());
    expect(touches).toHaveLength(1);
    expect(touches[0]).toMatchObject({ platform: "tiktok", capturedVia: "manual", refCode: campaign.refCode, isFirstTouch: true });
    expect((await owner.get(`/api/v1/campaigns/${campaign.id}`)).body.data.campaign.stats.buyers).toBe(1);
  });

  it("another organisation's campaign is refused", async () => {
    const theirs = await addCampaign(outsider);
    const res = await owner.post("/api/v1/buyers").send({ name: "Wrong Campaign", phone: "0803 999 0002", source: "tiktok", campaignId: theirs.id });
    expect(res.status).toBe(400);
  });
});

describe("reference codes in messages", () => {
  it("finds the campaigns a pasted message mentions, in any common way of writing the code", async () => {
    const tiktok = await addCampaign(owner, { refCode: "TKDEC-01" });
    const flyer = await addCampaign(owner, { refCode: "FLY-9" });
    for (const text of [
      "Hi, I'm interested in Palm Estate [ref TKDEC-01]",
      "hello ref: tkdec-01 please call me",
      "REF TKDEC-01",
      "ref#TKDEC-01",
    ]) {
      const res = await rep.post("/api/v1/campaigns/detect").send({ text });
      expect(res.status, text).toBe(200);
      expect(res.body.data.matches.map((m: { code: string }) => m.code), text).toEqual(["TKDEC-01"]);
      expect(res.body.data.matches[0].campaign.id).toBe(tiktok.id);
    }
    const both = await rep.post("/api/v1/campaigns/detect").send({ text: "[ref FLY-9] and later [ref TKDEC-01] [ref FLY-9]" });
    expect(both.body.data.matches.map((m: { campaign: { id: string } }) => m.campaign.id)).toEqual([flyer.id, tiktok.id]);
  });

  it("finds nothing for unknown codes, words that only start with ref, another organisation's code, or a removed campaign", async () => {
    const theirs = await addCampaign(outsider, { refCode: "THEIRS-1" });
    const removed = await addCampaign(owner, { refCode: "GONE-1" });
    await owner.delete(`/api/v1/campaigns/${removed.id}`);
    for (const text of ["[ref NOPE-99]", "my reference is TKDEC-01", "preferably TKDEC-01", `[ref ${theirs.refCode}]`, "[ref GONE-1]", "", "ref"]) {
      const res = await rep.post("/api/v1/campaigns/detect").send({ text });
      expect(res.status, text).toBe(200);
      expect(res.body.data.matches, text).toEqual([]);
    }
  });

  it("checks the message", async () => {
    for (const body of [{}, { text: 5 }, { text: "x".repeat(4097) }, { text: { $ne: null } }, { text: "ok", extra: 1 }]) {
      expect((await rep.post("/api/v1/campaigns/detect").send(body)).status, JSON.stringify(body).slice(0, 40)).toBe(400);
    }
  });

  it("a rep links their buyer to the campaign found in a message: first touch, timeline event and audit entry", async () => {
    const campaign = await addCampaign(owner, { refCode: "LINK-01" });
    const buyer = (await rep.post("/api/v1/buyers").send({ name: "Found Buyer", phone: "0803 999 1001", source: "whatsapp" })).body.data.buyer;
    const res = await rep.patch(`/api/v1/buyers/${buyer.id}/campaign`).send({ campaignId: campaign.id, capturedVia: "ref_code_in_message" });
    expect(res.status).toBe(200);
    expect(res.body.data.buyer.campaignId).toBe(campaign.id);

    const touches = await inOrg(orgId, () => BuyerAttribution.find({ buyerId: buyer.id }).lean());
    expect(touches).toHaveLength(1);
    expect(touches[0]).toMatchObject({ capturedVia: "ref_code_in_message", refCode: "LINK-01", isFirstTouch: true });
    const events = (await rep.get(`/api/v1/buyers/${buyer.id}/timeline`)).body.data.events;
    expect(events[0]).toMatchObject({ eventType: "campaign_detected", data: { refCode: "LINK-01", campaignName: expect.any(String) } });
    const audits = await inOrg(orgId, () => AuditEvent.find({ entityId: new Types.ObjectId(buyer.id), action: AuditAction.BuyerCampaignDetected }).lean());
    expect(audits).toHaveLength(1);

    // The same campaign again changes nothing; a second campaign is another
    // touch, and the first stays the buyer's campaign.
    await rep.patch(`/api/v1/buyers/${buyer.id}/campaign`).send({ campaignId: campaign.id, capturedVia: "ref_code_in_message" });
    const second = await addCampaign(owner, { refCode: "LINK-02" });
    const again = await rep.patch(`/api/v1/buyers/${buyer.id}/campaign`).send({ campaignId: second.id, capturedVia: "manual" });
    expect(again.body.data.buyer.campaignId).toBe(campaign.id);
    const all = await inOrg(orgId, () => BuyerAttribution.find({ buyerId: buyer.id }).sort({ touchedAt: 1, _id: 1 }).lean());
    expect(all.map((touch) => [touch.refCode, touch.isFirstTouch])).toEqual([
      ["LINK-01", true],
      ["LINK-02", false],
    ]);
  });

  it("a new buyer added from a pasted message records how the campaign was found", async () => {
    const campaign = await addCampaign(owner, { refCode: "NEW-01" });
    const res = await rep.post("/api/v1/buyers").send({ name: "Pasted Buyer", phone: "0803 999 1002", source: "whatsapp", campaignId: campaign.id, campaignCapturedVia: "ref_code_in_message" });
    expect(res.status).toBe(201);
    const [touch] = await inOrg(orgId, () => BuyerAttribution.find({ buyerId: res.body.data.buyer.id }).lean());
    expect(touch.capturedVia).toBe("ref_code_in_message");
    // How it was found needs a campaign.
    expect((await rep.post("/api/v1/buyers").send({ name: "No Campaign", phone: "0803 999 1003", source: "whatsapp", campaignCapturedVia: "manual" })).status).toBe(400);
  });

  it("linking checks the campaign, the way it was found, and who may change the buyer", async () => {
    const campaign = await addCampaign(owner);
    const theirs = await addCampaign(outsider);
    const buyer = (await rep.post("/api/v1/buyers").send({ name: "Guarded Buyer", phone: "0803 999 1004", source: "whatsapp" })).body.data.buyer;
    const path = `/api/v1/buyers/${buyer.id}/campaign`;
    expect((await rep.patch(path).send({ campaignId: theirs.id, capturedVia: "manual" })).status).toBe(400);
    expect((await rep.patch(path).send({ campaignId: campaign.id, capturedVia: "tracked_link" })).status).toBe(400);
    expect((await rep.patch(path).send({ campaignId: campaign.id })).status).toBe(400);
    expect((await outsider.patch(path).send({ campaignId: theirs.id, capturedVia: "manual" })).status).toBe(404);
    const otherRep = (await inviteSalesRep(owner)).agent;
    expect((await otherRep.patch(path).send({ campaignId: campaign.id, capturedVia: "manual" })).status).toBe(404);
    expect(await inOrg(orgId, () => BuyerAttribution.countDocuments({ buyerId: buyer.id }))).toBe(0);
  });
});

describe("security", () => {
  it("another organisation can't read, change, remove or add links to a campaign", async () => {
    const campaign = await addCampaign(owner);
    const link = await addLink(owner, campaign.id);
    for (const res of [
      await outsider.get(`/api/v1/campaigns/${campaign.id}`),
      await outsider.patch(`/api/v1/campaigns/${campaign.id}`).send(WHATSAPP),
      await outsider.patch(`/api/v1/campaigns/${campaign.id}/status`).send({ status: "ended" }),
      await outsider.delete(`/api/v1/campaigns/${campaign.id}`),
      await outsider.get(`/api/v1/campaigns/${campaign.id}/links`),
      await outsider.post(`/api/v1/campaigns/${campaign.id}/links`).send({ label: "x" }),
      await outsider.patch(`/api/v1/campaigns/${campaign.id}/links/${link.id}/status`).send({ status: "disabled" }),
      await outsider.get(`/api/v1/campaigns/${campaign.id}/links/${link.id}/qr.svg`),
    ]) {
      expect(res.status).toBe(404);
    }
    const list = (await outsider.get("/api/v1/campaigns")).body.data.campaigns.map((c: { id: string }) => c.id);
    expect(list).not.toContain(campaign.id);
    const stored = await inOrg(orgId, () => Campaign.findById(campaign.id).lean());
    expect(stored).toMatchObject({ status: "active", isDeleted: false });
  });

  it("a link id from another campaign is 404", async () => {
    const first = await addCampaign(owner);
    const second = await addCampaign(owner);
    const link = await addLink(owner, first.id);
    expect((await owner.patch(`/api/v1/campaigns/${second.id}/links/${link.id}/status`).send({ status: "disabled" })).status).toBe(404);
    expect((await owner.get(`/api/v1/campaigns/${second.id}/links/${link.id}/qr.svg`)).status).toBe(404);
  });

  it("names that look like script come back as plain text", async () => {
    const name = "<img src=x onerror=alert(1)>";
    const campaign = await owner.post("/api/v1/campaigns").send({ ...WHATSAPP, name, prefilledMessage: "<script>alert(1)</script>" });
    expect(campaign.body.data.campaign.name).toBe(name);
    expect(campaign.headers["content-type"]).toMatch(/application\/json/);
  });

  it("refuses signed-out requests (the short link stays public)", async () => {
    expect((await newAgent().get("/api/v1/campaigns")).status).toBe(401);
    expect((await newAgent().post("/api/v1/campaigns").send(WHATSAPP)).status).toBe(401);
  });
});
