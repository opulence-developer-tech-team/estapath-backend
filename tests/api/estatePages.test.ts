import { beforeAll, describe, expect, it } from "vitest";
import TestAgent from "supertest/lib/agent";
import sharp from "sharp";
import { Types } from "mongoose";
import { inviteSalesRep, newAgent, signedInPlatformAdmin, signUpVerified } from "../helpers/api";
import { requestContext } from "../../src/utils/requestContext";
import { EstatePhoto } from "../../src/estatePhoto/entity";
import { PHOTO_LIMITS } from "../../src/estatePhoto/constants";
import { EstatePageVisit, EstateShare } from "../../src/estatePage/entity";
import { AuditEvent } from "../../src/auditEvent/entity";
import { AuditAction } from "../../src/auditEvent/enum";
import { aiContextService } from "../../src/ai/context";

// 10 December, Part 1: estate photos, video links and the public estate
// page. Photos are sniffed, stripped of metadata and resized; photos and
// videos are part of the property information, so buyers see them only
// once approved; a published page shows approved information only, never
// anything about buyers; visits and WhatsApp taps are counted by campaign
// link and by who shared.

const SCRIPT = "<img src=x onerror=alert(1)>";
const CONTENT = {
  prices: [{ unitType: "plot", sizeLabel: "500 sqm", priceMinor: 1_500_000_000, note: "Dry land" }],
  titleDocuments: [{ type: "c_of_o", status: "obtained" }],
  infrastructure: [{ item: "Perimeter fence", status: "done" }],
  inspection: { days: ["saturday"], times: "10am to 2pm", meetingPoint: "Estate gate", videoAvailable: true },
  faqs: [{ question: "Is the land dry?", answer: "Yes, all of it." }],
  locationDescription: "Five minutes from the expressway.",
  included: ["Perimeter fence"],
  noExtraFees: true,
};

interface IOrgAgents {
  owner: TestAgent;
  orgId: string;
}

let a: IOrgAgents;
let b: IOrgAgents;
let rep: TestAgent;
let repName: string;
let shade = 0;

// A real photo: unique colours, optional camera and GPS metadata.
const photo = async (options: { width?: number; height?: number; gps?: boolean; format?: "jpeg" | "png" | "webp" } = {}) => {
  shade = (shade + 37) % 255;
  let image = sharp({ create: { width: options.width ?? 1600, height: options.height ?? 1200, channels: 3, background: { r: shade, g: 120, b: (shade * 7) % 255 } } });
  const format = options.format ?? "jpeg";
  image = format === "png" ? image.png() : format === "webp" ? image.webp() : image.jpeg();
  if (options.gps) {
    image = image.withExif({
      IFD0: { Make: "QAPhoneMaker", Model: "QA-Model-1", Copyright: "QA Owner Name" },
      IFD3: { GPSLatitudeRef: "N", GPSLatitude: "6/1 27/1 0/1", GPSLongitudeRef: "E", GPSLongitude: "3/1 28/1 0/1" },
    });
  }
  return image.toBuffer();
};

const binary = (res: any, callback: (error: Error | null, body: Buffer) => void) => {
  const chunks: Buffer[] = [];
  res.on("data", (chunk: Buffer) => chunks.push(chunk));
  res.on("end", () => callback(null, Buffer.concat(chunks)));
};

const upload = (agent: TestAgent, estateId: string, bytes: Buffer, type = "image/jpeg") =>
  agent.post("/api/v1/estate-photos").query({ estateId }).set("Content-Type", type).send(bytes);
const uploaded = async (agent: TestAgent, estateId: string, bytes?: Buffer) => {
  const res = await upload(agent, estateId, bytes ?? (await photo()));
  expect(res.status, res.body.description).toBe(201);
  return res.body.data.photo.id as string;
};
const newEstate = async (agent: TestAgent, name: string, location: Record<string, string> = { area: "Lekki", city: "Lagos" }) => {
  const res = await agent.post("/api/v1/estates").send({ name, location });
  expect(res.status, res.body.description).toBe(201);
  return res.body.data.estate.id as string;
};
const draftFor = async (agent: TestAgent, estateId: string) => {
  const res = await agent.post("/api/v1/property-info").send({ estateId });
  expect(res.status, res.body.description).toBe(201);
  return res.body.data.version.id as string;
};
const save = (agent: TestAgent, id: string, content: unknown) => agent.patch(`/api/v1/property-info/${id}`).send({ content });
const approve = async (agent: TestAgent, id: string) => {
  const res = await agent.patch(`/api/v1/property-info/${id}/approve`);
  expect(res.status, res.body.description).toBe(200);
};
const publish = (agent: TestAgent, estateId: string, published = true, searchEngines?: boolean) =>
  agent.patch(`/api/v1/estates/${estateId}/page`).send({ published, ...(searchEngines !== undefined && { searchEngines }) });
const slugOf = (res: { body: { data: { estate: { page: { url: string } } } } }) => res.body.data.estate.page.url.split("/e/")[1];
const publicPage = (slug: string) => newAgent().get(`/api/v1/public/estate-pages/${slug}`);
const publicPhoto = (slug: string, photoId: string, size = "phone") =>
  newAgent().get(`/api/v1/public/estate-pages/${slug}/photos/${photoId}/${size}`).buffer(true).parse(binary);

// An estate with approved information (one photo, one video) and a published page.
const publishedEstate = async (agent: TestAgent, name: string, extra: Record<string, unknown> = {}) => {
  const estateId = await newEstate(agent, name);
  const photoId = await uploaded(agent, estateId);
  const draft = await draftFor(agent, estateId);
  const saved = await save(agent, draft, {
    ...CONTENT,
    photos: [{ photoId, caption: "Gate at dusk", kind: "site" }],
    videos: [{ url: "https://www.youtube.com/watch?v=abc123", title: "Site tour" }],
    ...extra,
  });
  expect(saved.status, saved.body.description).toBe(200);
  await approve(agent, draft);
  const published = await publish(agent, estateId);
  expect(published.status, published.body.description).toBe(200);
  return { estateId, photoId, slug: slugOf(published) };
};

beforeAll(async () => {
  const first = await signUpVerified();
  const second = await signUpVerified();
  a = { owner: first.agent, orgId: first.organization.id };
  b = { owner: second.agent, orgId: second.organization.id };
  const invited = await inviteSalesRep(a.owner);
  rep = invited.agent;
  repName = "Tunde";
  // The company's WhatsApp number, for the page's button.
  const set = await a.owner.patch("/api/v1/organizations/current/settings").send({ salesPhone: "0803 555 0101" });
  expect(set.status, set.body.description).toBe(200);
  expect(set.body.data.organization.salesPhoneE164).toBe("+2348035550101");
});

describe("estate photos: upload security", () => {
  it("removes every bit of metadata, GPS included, from every size, and makes phone, full and share sizes", async () => {
    const estateId = await newEstate(a.owner, "Photo Metadata Estate");
    const original = await photo({ gps: true });
    // The upload really carries the camera, owner and GPS position.
    const before = (await sharp(original).metadata()).exif!;
    expect(before.includes(Buffer.from([0x25, 0x88])) || before.includes(Buffer.from([0x88, 0x25]))).toBe(true);
    expect(before.toString("latin1")).toContain("QAPhoneMaker");

    const id = await uploaded(a.owner, estateId, original);
    const sizes = { phone: [800, 600], full: [1600, 1200], share: [1200, 630] } as const;
    for (const [size, [width, height]] of Object.entries(sizes)) {
      const res = await a.owner.get(`/api/v1/estate-photos/${id}/${size}`).buffer(true).parse(binary);
      expect(res.status).toBe(200);
      expect(res.headers["content-type"]).toBe(size === "share" ? "image/jpeg" : "image/webp");
      const metadata = await sharp(res.body as Buffer).metadata();
      expect([metadata.width, metadata.height]).toEqual([width, height]);
      expect(metadata.exif).toBeUndefined();
      expect(metadata.xmp).toBeUndefined();
      expect(metadata.iptc).toBeUndefined();
      const text = (res.body as Buffer).toString("latin1");
      for (const leaked of ["Exif", "QAPhoneMaker", "QA-Model-1", "QA Owner Name"]) expect(text).not.toContain(leaked);
    }
    // Nothing of the upload's name or metadata is kept on the record either.
    const record = await requestContext.runInOrganization(new Types.ObjectId(a.orgId), async () => EstatePhoto.findById(id).lean());
    expect(JSON.stringify(record)).not.toMatch(/QAPhone|GPS|Exif/);
    expect(record!.variants.map((variant) => variant.size).sort()).toEqual(["full", "phone", "share"]);
  });

  it("refuses files that aren't JPEG, PNG or WebP, whatever their name or Content-Type says", async () => {
    const estateId = await newEstate(a.owner, "Photo Type Estate");
    const gif = Buffer.concat([Buffer.from("GIF89a"), Buffer.alloc(64, 1)]);
    const html = Buffer.from(`<html><body>${SCRIPT}</body></html>`);
    const svg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>`);
    const pdf = Buffer.from("%PDF-1.7\n1 0 obj\n");
    for (const [bytes, type] of [
      [gif, "image/gif"],
      [html, "image/jpeg"],
      [svg, "image/png"],
      [pdf, "image/webp"],
    ] as const) {
      const res = await upload(a.owner, estateId, bytes, type);
      expect(res.status, type).toBe(415);
      expect(res.body.description).toBe("A photo must be a JPEG, PNG or WebP image.");
    }
  });

  it("refuses a spoofed type: a photo's first bytes followed by something else", async () => {
    const estateId = await newEstate(a.owner, "Photo Spoof Estate");
    const jpegHead = Buffer.from([0xff, 0xd8, 0xff, 0xe0]);
    const pngHead = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    for (const bytes of [Buffer.concat([jpegHead, Buffer.from(`<script>${SCRIPT}</script>`)]), Buffer.concat([pngHead, Buffer.alloc(200, 7)])]) {
      const res = await upload(a.owner, estateId, bytes);
      expect(res.status).toBe(415);
    }
    // A PNG sent as a JPEG is taken for what its bytes are, and stored as an image.
    const png = await photo({ format: "png" });
    const res = await upload(a.owner, estateId, png, "image/jpeg");
    expect(res.status, res.body.description).toBe(201);
    // A JPEG's start with a PNG's body: the decoder disagrees with the sniff.
    const mixed = Buffer.concat([jpegHead, png]);
    expect((await upload(a.owner, estateId, mixed)).status).toBe(415);
  });

  it("refuses a photo that is too large in bytes, too small to show, or empty", async () => {
    const estateId = await newEstate(a.owner, "Photo Size Estate");
    const big = Buffer.concat([await photo(), Buffer.alloc(1_100_000, 1)]);
    const tooBig = await upload(a.owner, estateId, big);
    expect(tooBig.status).toBe(413);
    expect(tooBig.body.description).toBe("A photo can be at most 1 MB.");
    const tiny = await upload(a.owner, estateId, await photo({ width: 120, height: 90 }));
    expect(tiny.status).toBe(400);
    expect(tiny.body.description).toMatch(/too small/);
    expect((await upload(a.owner, estateId, Buffer.alloc(0))).status).toBe(400);
  });

  it("keeps one copy of the same photo, and at most the set number of uploads per estate", async () => {
    const estateId = await newEstate(a.owner, "Photo Limit Estate");
    const bytes = await photo({ format: "webp" });
    const first = await upload(a.owner, estateId, bytes, "image/webp");
    const again = await upload(a.owner, estateId, bytes, "image/webp");
    expect([first.status, again.status]).toEqual([201, 200]);
    expect(again.body.data).toMatchObject({ duplicate: true, photo: { id: first.body.data.photo.id } });

    await requestContext.runInOrganization(new Types.ObjectId(a.orgId), async () => {
      const filler = Array.from({ length: PHOTO_LIMITS.uploadsPerEstate - 1 }, (_, index) => ({
        estateId,
        sha256: index.toString(16).padStart(64, "0"),
        width: 800,
        height: 600,
        variants: [{ size: "phone", storageKey: `org/${a.orgId}/estate_photo/${crypto.randomUUID()}`, mimeType: "image/webp", sizeBytes: 1, width: 800, height: 600 }],
        uploadedBy: new Types.ObjectId(),
      }));
      await EstatePhoto.insertMany(filler);
    });
    const over = await upload(a.owner, estateId, await photo());
    expect(over.status).toBe(409);
    expect(over.body.description).toBe(`An estate can have at most ${PHOTO_LIMITS.uploadsPerEstate} uploaded photos.`);
  });

  it("sales reps can't upload; other organisations' estates and archived estates are refused", async () => {
    const estateId = await newEstate(a.owner, "Photo Role Estate");
    expect((await upload(rep, estateId, await photo())).status).toBe(403);
    expect((await upload(b.owner, estateId, await photo())).status).toBe(404);
    const id = await uploaded(a.owner, estateId);
    // Another organisation can't read it; a rep can't read a photo no approved version shows.
    expect((await b.owner.get(`/api/v1/estate-photos/${id}/phone`)).status).toBe(404);
    expect((await rep.get(`/api/v1/estate-photos/${id}/phone`)).status).toBe(404);
    expect((await a.owner.get(`/api/v1/estate-photos/${id}/huge`)).status).toBe(400);
    expect((await a.owner.patch(`/api/v1/estates/${estateId}/archive`)).status).toBe(200);
    expect((await upload(a.owner, estateId, await photo())).status).toBe(409);
  });

  it("records each upload in the audit log", async () => {
    const estateId = await newEstate(a.owner, "Photo Audit Estate");
    const id = await uploaded(a.owner, estateId);
    const event = await requestContext.runInOrganization(new Types.ObjectId(a.orgId), async () =>
      AuditEvent.findOne({ action: AuditAction.EstatePhotoUploaded, "details.photoId": id }).lean()
    );
    expect(event).toBeTruthy();
  });
});

describe("photos and video links in the property information", () => {
  it("lists only this estate's own photos, each once, with what it shows", async () => {
    const estateId = await newEstate(a.owner, "Photo Draft Estate");
    const otherEstate = await newEstate(a.owner, "Photo Draft Other Estate");
    const mine = await uploaded(a.owner, estateId);
    const theirs = await uploaded(a.owner, otherEstate);
    const draft = await draftFor(a.owner, estateId);

    const foreign = await save(a.owner, draft, { ...CONTENT, photos: [{ photoId: theirs, kind: "site" }] });
    expect(foreign.status).toBe(400);
    expect(foreign.body.description).toBe("Photos must be this estate's own uploads.");
    const twice = await save(a.owner, draft, { ...CONTENT, photos: [{ photoId: mine, kind: "site" }, { photoId: mine, kind: "estate_map" }] });
    expect(twice.status).toBe(400);
    const noKind = await save(a.owner, draft, { ...CONTENT, photos: [{ photoId: mine }] });
    expect(noKind.status).toBe(400);
    expect((await save(a.owner, draft, { ...CONTENT, photos: [{ photoId: mine, kind: "layout_plan", caption: "Layout" }] })).status).toBe(200);
  });

  it("accepts video links from the five allowed sites only, https only, and works out the site itself", async () => {
    const estateId = await newEstate(a.owner, "Video Estate");
    const draft = await draftFor(a.owner, estateId);
    const allowed = [
      ["https://www.youtube.com/watch?v=abc123", "youtube"],
      ["https://youtu.be/abc123", "youtube"],
      ["https://www.instagram.com/reel/Cx1/", "instagram"],
      ["https://www.tiktok.com/@estate/video/123", "tiktok"],
      ["https://vm.tiktok.com/ZMabc/", "tiktok"],
      ["https://www.facebook.com/watch/?v=123", "facebook"],
      ["https://fb.watch/abc/", "facebook"],
      ["https://drive.google.com/file/d/abc/view", "google_drive"],
    ];
    const res = await save(a.owner, draft, { ...CONTENT, videos: allowed.map(([url], index) => ({ url, title: `Video ${index}` })) });
    expect(res.status, res.body.description).toBe(200);
    expect(res.body.data.version.content.videos.map((video: { host: string }) => video.host)).toEqual(allowed.map(([, host]) => host));

    const refused = [
      "http://www.youtube.com/watch?v=abc123",
      "https://youtube.com.evil.example/watch?v=1",
      "https://evil.example/youtube.com",
      "https://notyoutube.com/watch?v=1",
      "javascript:alert(1)//https://youtube.com",
      "data:text/html,<script>alert(1)</script>",
      "https://user:pass@www.youtube.com/watch?v=1",
      "https://www.youtube.com:8443/watch?v=1",
      "https://www.youtube.com/watch?v=1 onmouseover=alert(1)",
      "//www.youtube.com/watch?v=1",
      "https://docs.google.com/document/d/abc",
    ];
    for (const url of refused) {
      const bad = await save(a.owner, draft, { ...CONTENT, videos: [{ url, title: "Tour" }] });
      expect(bad.status, url).toBe(400);
      expect(bad.body.description).toMatch(/Video links must start with https:\/\/ and come from YouTube, Instagram, TikTok, Facebook or Google Drive\.|Video link/);
    }
    // The site can't be sent: the API works it out.
    expect((await save(a.owner, draft, { ...CONTENT, videos: [{ url: "https://youtu.be/x", title: "T", host: "google_drive" }] })).status).toBe(400);
  });

  it("keeps a caption or title with HTML as plain text, never changed and never markup", async () => {
    const { slug } = await publishedEstate(a.owner, "XSS Caption Estate", {
      photos: [],
      videos: [{ url: "https://youtu.be/xss", title: SCRIPT }],
      included: [SCRIPT],
      faqs: [{ question: `Q ${SCRIPT}`, answer: `A ${SCRIPT}` }],
    });
    const estateId = (await a.owner.get("/api/v1/estates")).body.data.estates.find((estate: { name: string }) => estate.name === "XSS Caption Estate").id;
    const photoId = await uploaded(a.owner, estateId);
    const draft = await draftFor(a.owner, estateId);
    const current = (await a.owner.get(`/api/v1/property-info/${draft}`)).body.data.version.content;
    expect((await save(a.owner, draft, { ...current, photos: [{ photoId, caption: SCRIPT, kind: "site" }], videos: current.videos.map(({ url, title }: { url: string; title: string }) => ({ url, title })), prices: current.prices.map(({ currency: _c, ...price }: { currency: string }) => price), extraFees: [] })).status).toBe(200);
    await approve(a.owner, draft);
    const res = await publicPage(slug);
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toMatch(/^application\/json/);
    expect(res.body.data.page.photos[0].caption).toBe(SCRIPT);
    expect(res.body.data.page.videos[0].title).toBe(SCRIPT);
    expect(res.body.data.page.included).toEqual([SCRIPT]);
  });
});

describe("publishing the estate page", () => {
  it("needs approved information and an active estate; sales reps can't publish", async () => {
    const estateId = await newEstate(a.owner, "Publish Rules Estate");
    const early = await publish(a.owner, estateId);
    expect(early.status).toBe(409);
    expect(early.body.description).toBe("Approve the property information first: the page shows approved information only.");
    const draft = await draftFor(a.owner, estateId);
    await save(a.owner, draft, CONTENT);
    await approve(a.owner, draft);
    expect((await publish(rep, estateId)).status).toBe(403);
    expect((await publish(b.owner, estateId)).status).toBe(404);
    const published = await publish(a.owner, estateId);
    expect(published.status).toBe(200);
    expect(published.body.data.estate.page).toMatchObject({ published: true, searchEngines: false });
    expect(published.body.data.estate.page.url).toMatch(/^http:\/\/localhost:3000\/e\/publish-rules-estate-[a-z0-9]{5}$/);
    // Unpublish and publish again: the same address, so shared links keep working.
    const slug = slugOf(published);
    expect(slugOf(await publish(a.owner, estateId, false))).toBe(slug);
    expect(slugOf(await publish(a.owner, estateId, true))).toBe(slug);
    // Reps see the page's state and address (they share it).
    expect((await rep.get(`/api/v1/estates/${estateId}`)).body.data.estate.page.url).toBe(published.body.data.estate.page.url);
    // Each change is in the audit log.
    const actions = await requestContext.runInOrganization(new Types.ObjectId(a.orgId), async () =>
      (await AuditEvent.find({ entityId: estateId, action: /page_/ }).sort({ createdAt: 1 }).lean()).map((event) => event.action)
    );
    expect(actions).toEqual([AuditAction.EstatePagePublished, AuditAction.EstatePageUnpublished, AuditAction.EstatePagePublished]);
    expect((await a.owner.patch(`/api/v1/estates/${estateId}/page`).send({ published: "yes" })).status).toBe(400);
    expect((await a.owner.patch(`/api/v1/estates/${estateId}/page`).send({ published: true, slug: "mine" })).status).toBe(400);
  });

  it("is not available when unpublished, archived, its organisation suspended, or unknown: the same answer each time", async () => {
    const { estateId, slug, photoId } = await publishedEstate(a.owner, "Availability Estate");
    expect((await publicPage(slug)).status).toBe(200);
    expect((await publicPhoto(slug, photoId)).status).toBe(200);

    await publish(a.owner, estateId, false);
    const unpublished = await publicPage(slug);
    expect(unpublished.status).toBe(404);
    expect(unpublished.body.description).toBe("This estate page isn't available.");
    expect((await publicPhoto(slug, photoId)).status).toBe(404);

    await publish(a.owner, estateId, true);
    await a.owner.patch(`/api/v1/estates/${estateId}/archive`);
    expect((await publicPage(slug)).body.description).toBe("This estate page isn't available.");
    await a.owner.patch(`/api/v1/estates/${estateId}/restore`);
    expect((await publicPage(slug)).status).toBe(200);

    expect((await publicPage("no-such-estate-abcde")).body.description).toBe("This estate page isn't available.");
    expect((await publicPage("UPPER")).status).toBe(400);
    expect((await newAgent().get("/api/v1/public/estate-pages/..%2F..%2Fetc")).status).toBe(400);

    // Another organisation, suspended by the platform: its page goes too.
    const other = await signUpVerified();
    const page = await publishedEstate(other.agent, "Suspended Org Estate");
    expect((await publicPage(page.slug)).status).toBe(200);
    const admin = await signedInPlatformAdmin();
    expect((await admin.agent.patch(`/api/v1/platform-admin/organizations/${other.organization.id}/suspend`).send({ reason: "Test" })).status).toBe(200);
    expect((await publicPage(page.slug)).body.description).toBe("This estate page isn't available.");
  });

  it("shows only the approved version: a draft's changes, photos and videos wait for approval", async () => {
    const { estateId, slug, photoId } = await publishedEstate(a.owner, "Approved Only Estate");
    const newPhoto = await uploaded(a.owner, estateId);
    const draft = await draftFor(a.owner, estateId);
    const saved = await save(a.owner, draft, {
      ...CONTENT,
      prices: [{ unitType: "plot", sizeLabel: "500 sqm", priceMinor: 9_999_900, note: "Draft price" }],
      photos: [{ photoId: newPhoto, caption: "Draft photo", kind: "site" }],
      videos: [{ url: "https://www.tiktok.com/@x/video/1", title: "Draft video" }],
      locationDescription: "Draft directions",
    });
    expect(saved.status).toBe(200);

    const page = (await publicPage(slug)).body.data.page;
    expect(page.photos.map((photoLine: { id: string }) => photoLine.id)).toEqual([photoId]);
    expect(page.videos).toEqual([{ url: "https://www.youtube.com/watch?v=abc123", title: "Site tour", host: "youtube" }]);
    expect(page.prices[0].priceMinor).toBe(1_500_000_000);
    expect(page.directions).toBe("Five minutes from the expressway.");
    expect(JSON.stringify(page)).not.toMatch(/Draft/);
    // The draft's photo is not served on the page, in any size.
    for (const size of ["phone", "full", "share"]) expect((await publicPhoto(slug, newPhoto, size)).status).toBe(404);

    await approve(a.owner, draft);
    const after = (await publicPage(slug)).body.data.page;
    expect(after.photos.map((photoLine: { id: string; caption: string }) => [photoLine.id, photoLine.caption])).toEqual([[newPhoto, "Draft photo"]]);
    expect(after.version).toBe(2);
    expect((await publicPhoto(slug, newPhoto)).status).toBe(200);
    // The old version's photo is no longer shown.
    expect((await publicPhoto(slug, photoId)).status).toBe(404);
  });

  it("never shows anything about buyers, notes, people or the organisation's records, in the page or its photos", async () => {
    const { estateId, slug } = await publishedEstate(a.owner, "No Buyer Data Estate");
    const buyer = await a.owner.post("/api/v1/buyers").send({
      name: "Secret Buyer Adaeze",
      phone: "0809 777 1234",
      source: "referral",
      interests: { estateIds: [estateId], notes: "Private note: budget 40m" },
    });
    expect(buyer.status, buyer.body.description).toBe(201);
    const note = await a.owner.post(`/api/v1/buyers/${buyer.body.data.buyer.id}/notes`).send({ body: "Internal: very keen, call Friday" });
    expect([200, 201]).toContain(note.status);
    await a.owner.post("/api/v1/units").send({ estateId, label: "A-1", type: "plot", size: { value: 500, unit: "sqm" }, priceMinor: 1_500_000_000 });
    await a.owner.post("/api/v1/units").send({ estateId, label: "A-2", type: "plot", size: { value: 500, unit: "sqm" }, priceMinor: 1_500_000_000 });

    const res = await publicPage(slug);
    expect(res.status).toBe(200);
    const text = JSON.stringify(res.body);
    for (const secret of ["Secret Buyer", "Adaeze", "0809", "2348097771234", "secret.buyer", "Private note", "budget 40m", "Internal", "call Friday", a.orgId, estateId]) {
      expect(text, secret).not.toContain(secret);
    }
    // Only the documented fields (empty ones are left out), nothing else.
    const allowed = [
        "approvedAt",
        "availableUnits",
        "company",
        "description",
        "directions",
        "extraFees",
        "faqs",
        "hasWhatsApp",
        "included",
        "infrastructure",
        "inspection",
        "locale",
        "location",
        "name",
        "noExtraFees",
        "offers",
        "paymentPlans",
        "photos",
        "prices",
        "searchEngines",
        "slug",
        "titleDocuments",
        "version",
        "videos",
      ];
    expect(Object.keys(res.body.data.page).filter((key) => !allowed.includes(key))).toEqual([]);
    expect(res.body.data.page.availableUnits).toEqual([{ unitType: "plot", size: "500 sqm", count: 2 }]);
    expect(res.body.data.page.titleDocuments).toEqual([{ label: expect.stringMatching(/Certificate of Occupancy/i), status: "obtained" }]);
    expect(res.body.data.page.company).toEqual({ name: expect.any(String) });
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(res.headers["x-robots-tag"]).toBe("noindex");
    expect(res.headers["set-cookie"]).toBeUndefined();
  });

  it("serves only photos of this page: another estate's or organisation's photo is not found", async () => {
    const mine = await publishedEstate(a.owner, "Photo Scope Estate");
    const theirs = await publishedEstate(b.owner, "Photo Scope Other Org Estate");
    expect((await publicPhoto(mine.slug, theirs.photoId)).status).toBe(404);
    expect((await publicPhoto(theirs.slug, mine.photoId)).status).toBe(404);
    const ok = await publicPhoto(mine.slug, mine.photoId, "share");
    expect(ok.status).toBe(200);
    expect(ok.headers["content-type"]).toBe("image/jpeg");
    expect(ok.headers["cache-control"]).toBe("public, max-age=300");
    expect(ok.headers["cross-origin-resource-policy"]).toBe("cross-origin");
    expect(ok.headers["x-content-type-options"]).toBe("nosniff");
    expect((await newAgent().get(`/api/v1/public/estate-pages/${mine.slug}/photos/${mine.photoId}/original`)).status).toBe(400);
    // Signed-in readers can't use another organisation's photo either.
    expect((await b.owner.get(`/api/v1/estate-photos/${mine.photoId}/phone`)).status).toBe(404);
    // A rep may read a photo once an approved version shows it.
    expect((await rep.get(`/api/v1/estate-photos/${mine.photoId}/phone`)).status).toBe(200);
  });

  it("lets the owner allow search engines; noindex stays the default", async () => {
    const { estateId, slug } = await publishedEstate(a.owner, "Search Engines Estate");
    expect((await publicPage(slug)).body.data.page.searchEngines).toBe(false);
    const res = await publish(a.owner, estateId, true, true);
    expect(res.body.data.estate.page.searchEngines).toBe(true);
    expect((await publicPage(slug)).body.data.page.searchEngines).toBe(true);
  });
});

describe("estate page visits: campaigns, shares and WhatsApp taps", () => {
  const visit = (slug: string, body: Record<string, unknown> = {}, origin = "http://localhost:3000") =>
    newAgent().post(`/api/v1/public/estate-pages/${slug}/visits`).set("Origin", origin).set("User-Agent", "QA Phone").send(body);
  const stats = async (agent: TestAgent, estateId: string) => {
    const res = await agent.get(`/api/v1/estates/${estateId}/page-stats`);
    expect(res.status, res.body.description).toBe(200);
    return res.body.data.stats;
  };

  it("a campaign's short link opens the estate page and the visit and enquiry count for the campaign", async () => {
    const { estateId, slug } = await publishedEstate(a.owner, "Campaign Page Estate");
    const campaign = await a.owner.post("/api/v1/campaigns").send({
      name: "Page Campaign",
      platform: "instagram",
      destinationChannel: "estate_page",
      estateId,
      leadCaptureMethod: "tracked_link",
      refCode: "IG-PAGE1",
    });
    expect(campaign.status, campaign.body.description).toBe(201);
    const link = (await a.owner.post(`/api/v1/campaigns/${campaign.body.data.campaign.id}/links`).send({ label: "Story" })).body.data.link;

    const click = await newAgent().get(`/l/${link.slug}`);
    expect(click.status).toBe(302);
    expect(click.headers.location).toBe(`http://localhost:3000/e/${slug}?l=${link.slug}`);

    expect((await visit(slug, { l: link.slug })).status).toBe(204);
    const tap = await newAgent().get(`/api/v1/public/estate-pages/${slug}/whatsapp`).query({ l: link.slug });
    expect(tap.status).toBe(302);
    const target = new URL(tap.headers.location);
    expect(target.origin + target.pathname).toBe("https://wa.me/2348035550101");
    expect(target.searchParams.get("text")).toBe("Hi, I'm interested in Campaign Page Estate [ref IG-PAGE1]");

    const counted = await stats(a.owner, estateId);
    expect(counted).toMatchObject({ views: 1, enquiries: 1 });
    expect(counted.bySource).toEqual([{ source: "campaign", label: "Page Campaign (IG-PAGE1)", views: 1, enquiries: 1 }]);
    const stored = await requestContext.runInOrganization(new Types.ObjectId(a.orgId), async () => EstatePageVisit.find({ estateId }).lean());
    expect(stored.every((row) => row.ipHash && row.userAgentHash && !JSON.stringify(row).includes("QA Phone"))).toBe(true);

    // Once the page is unpublished, the campaign's link is no longer active.
    await publish(a.owner, estateId, false);
    expect((await newAgent().get(`/l/${link.slug}`)).status).toBe(410);
    // An estate page campaign needs its estate.
    const missing = await a.owner.post("/api/v1/campaigns").send({ name: "No Estate", platform: "instagram", destinationChannel: "estate_page", leadCaptureMethod: "tracked_link" });
    expect(missing.status).toBe(400);
  });

  it("a rep shares several published estates in one message; visits from it name the rep", async () => {
    const one = await publishedEstate(a.owner, "Share One Estate");
    const two = await publishedEstate(a.owner, "Share Two Estate");
    const res = await rep.post("/api/v1/estates/shares").send({ estateIds: [one.estateId, two.estateId] });
    expect(res.status, res.body.description).toBe(201);
    const { code, links } = res.body.data.share;
    expect(code).toMatch(/^[A-Za-z0-9]{10}$/);
    expect(links).toEqual([
      { estateId: one.estateId, name: "Share One Estate", area: "Lekki", city: "Lagos", url: `http://localhost:3000/e/${one.slug}?s=${code}` },
      { estateId: two.estateId, name: "Share Two Estate", area: "Lekki", city: "Lagos", url: `http://localhost:3000/e/${two.slug}?s=${code}` },
    ]);
    await visit(one.slug, { s: code });
    await visit(one.slug, { s: code });
    await visit(one.slug);
    const tap = await newAgent().get(`/api/v1/public/estate-pages/${one.slug}/whatsapp`).query({ s: code });
    expect(new URL(tap.headers.location).searchParams.get("text")).toBe("Hi, I'm interested in Share One Estate");

    const counted = await stats(a.owner, one.estateId);
    expect(counted).toMatchObject({ views: 3, enquiries: 1 });
    expect(counted.bySource).toEqual([
      { source: "share", label: expect.stringContaining(repName), views: 2, enquiries: 1 },
      { source: "direct", label: "Direct", views: 1, enquiries: 0 },
    ]);
    // A share of one estate doesn't count on another estate's page.
    await visit(two.slug, { s: "AAAAAAAAAA" });
    expect((await stats(a.owner, two.estateId)).bySource).toEqual([{ source: "direct", label: "Direct", views: 1, enquiries: 0 }]);
    // Only Owner/Admins see the counts.
    expect((await rep.get(`/api/v1/estates/${one.estateId}/page-stats`)).status).toBe(403);
    expect((await b.owner.get(`/api/v1/estates/${one.estateId}/page-stats`)).status).toBe(404);
  });

  it("refuses to share unpublished estates and other organisations' estates", async () => {
    const hidden = await newEstate(a.owner, "Unpublished Share Estate");
    const refused = await rep.post("/api/v1/estates/shares").send({ estateIds: [hidden] });
    expect(refused.status).toBe(409);
    expect(refused.body.description).toBe("Unpublished Share Estate: the estate page isn't published yet, so it can't be shared.");
    const theirs = await publishedEstate(b.owner, "Other Org Share Estate");
    expect((await rep.post("/api/v1/estates/shares").send({ estateIds: [theirs.estateId] })).status).toBe(404);
    expect((await rep.post("/api/v1/estates/shares").send({ estateIds: [] })).status).toBe(400);
    expect((await rep.post("/api/v1/estates/shares").send({ estateIds: Array.from({ length: 11 }, () => String(new Types.ObjectId())) })).status).toBe(400);
    expect(await requestContext.runInOrganization(new Types.ObjectId(a.orgId), async () => EstateShare.countDocuments({ estateIds: hidden }))).toBe(0);
  });

  it("drops a link or share it can't place (wrong shape, another organisation's) and counts the visit as direct", async () => {
    const { estateId, slug } = await publishedEstate(a.owner, "Direct Visit Estate");
    const theirs = await publishedEstate(b.owner, "Other Org Link Estate");
    const otherCampaign = await b.owner.post("/api/v1/campaigns").send({ name: "Other Campaign", platform: "x", destinationChannel: "estate_page", estateId: theirs.estateId, leadCaptureMethod: "tracked_link" });
    const otherLink = (await b.owner.post(`/api/v1/campaigns/${otherCampaign.body.data.campaign.id}/links`).send({ label: "Theirs" })).body.data.link;
    expect((await visit(slug, { l: otherLink.slug })).status).toBe(204);
    expect((await visit(slug, { l: "x", s: "<script>" })).status).toBe(204);
    expect((await visit(slug, { utm_source: "flyer" })).status).toBe(204);
    expect((await visit(slug, { l: { $ne: null } })).status).toBe(400);
    expect((await stats(a.owner, estateId)).bySource).toEqual([{ source: "direct", label: "Direct", views: 3, enquiries: 0 }]);
    // Visits are sent from the app's own pages only.
    expect((await visit(slug, {}, "https://evil.example")).status).toBe(403);
    expect((await visit("no-such-estate-abcde")).status).toBe(404);
  });

  it("the WhatsApp button needs the company's number; without it, a plain not-available page", async () => {
    const other = await signUpVerified();
    const { slug } = await publishedEstate(other.agent, "No Number Estate");
    expect((await publicPage(slug)).body.data.page.hasWhatsApp).toBe(false);
    const tap = await newAgent().get(`/api/v1/public/estate-pages/${slug}/whatsapp`);
    expect(tap.status).toBe(404);
    expect(tap.headers["content-type"]).toMatch(/^text\/html/);
    expect(tap.text).not.toContain("<script");
    // The number is set and cleared through the company settings.
    expect((await other.agent.patch("/api/v1/organizations/current/settings").send({ salesPhone: "12" })).status).toBe(400);
    expect((await other.agent.patch("/api/v1/organizations/current/settings").send({ salesPhone: "0803 555 0199" })).body.data.organization.salesPhoneE164).toBe("+2348035550199");
    expect((await publicPage(slug)).body.data.page.hasWhatsApp).toBe(true);
    expect((await other.agent.patch("/api/v1/organizations/current/settings").send({ salesPhone: "" })).body.data.organization.salesPhoneE164).toBeNull();
    expect((await other.agent.patch("/api/v1/organizations/current/settings").send({})).status).toBe(400);
  });
});

// 11 December: house details on a price line are shown, and given to the AI,
// only once approved; the AI never gets a draft's.
describe("house details on the estate page", () => {
  it("appear on the page and in the AI's reference only from the approved version", async () => {
    const house = { bedrooms: 4, bathrooms: 5, houseType: "terrace", finishing: "fully_finished", offPlan: true, expectedCompletion: "2027-06-30" };
    const { estateId, slug } = await publishedEstate(a.owner, "House Details Estate", {
      prices: [{ unitType: "house", sizeLabel: "4-bedroom terrace", house, priceMinor: 8_500_000_000 }],
    });
    expect((await publicPage(slug)).body.data.page.prices[0]).toMatchObject({ unitType: "house", house });

    const draft = await draftFor(a.owner, estateId);
    const drafted = { bedrooms: 9, bathrooms: 9, houseType: "detached" };
    const saved = await save(a.owner, draft, { ...CONTENT, prices: [{ unitType: "house", sizeLabel: "Draft", house: drafted, priceMinor: 9_000_000_000 }] });
    expect(saved.status, saved.body.description).toBe(200);
    expect((await publicPage(slug)).body.data.page.prices[0].house).toEqual(house);

    const context = await requestContext.runInOrganization(new Types.ObjectId(a.orgId), () => aiContextService.suggestQuestions(estateId));
    const reference = JSON.stringify(context?.reference);
    expect(reference).toContain('"bedrooms":4');
    expect(reference).not.toContain('"bedrooms":9');
    expect(reference).not.toContain("8500000000");

    // A plot line can't carry them.
    expect((await save(a.owner, draft, { ...CONTENT, prices: [{ unitType: "plot", house: { bedrooms: 2 }, priceMinor: 100 }] })).status).toBe(400);
  });
});

// Part B (11 December): a tiny blurred preview, made at upload, so the page
// never shows an empty box while a photo loads.
describe("the blurred photo preview", () => {
  it("is a few hundred bytes of WebP, 16 pixels wide, with no metadata, on the upload and the page", async () => {
    const res = await upload(a.owner, (await newEstate(a.owner, "Preview Size Estate")), await photo({ gps: true }));
    expect(res.status, res.body.description).toBe(201);
    const preview = res.body.data.photo.preview as string;
    expect(preview).toMatch(/^data:image\/webp;base64,/);
    const bytes = Buffer.from(preview.split(",")[1], "base64");
    expect(bytes.length).toBeLessThan(1_000);
    const metadata = await sharp(bytes).metadata();
    expect([metadata.format, metadata.width, metadata.height]).toEqual(["webp", 16, 12]);
    expect(metadata.exif).toBeUndefined();
    expect(bytes.toString("latin1")).not.toContain("QAPhoneMaker");

    const { slug, photoId } = await publishedEstate(a.owner, "Preview Page Estate");
    const shown = (await publicPage(slug)).body.data.page.photos.find((line: { id: string }) => line.id === photoId);
    expect(shown.preview).toMatch(/^data:image\/webp;base64,/);
  });
});
