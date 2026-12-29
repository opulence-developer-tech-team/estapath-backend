import fs from "node:fs";
import path from "node:path";
import { Types } from "mongoose";
import sharp from "sharp";
import request from "supertest";
import TestAgent from "supertest/lib/agent";
import { beforeAll, describe, expect, it } from "vitest";
import app from "../../src/app";
import config from "../../src/config";
import { AuditEvent } from "../../src/auditEvent/entity";
import { AuditAction } from "../../src/auditEvent/enum";
import { StoredFile } from "../../src/storedFile/entity";
import { StoredFilePurpose } from "../../src/storedFile/enum";
import { requestContext } from "../../src/utils/requestContext";
import { zonedTime } from "../../src/utils/zonedTime";
import { inviteSalesRep, signUpVerified } from "../helpers/api";
import { pdfText } from "../helpers/pdf";

// 17 §A4: the company's address, registration number and logo, all optional,
// and the old receipt that keeps the logo it was made with (correction 7).
const LOGO = "/api/v1/organizations/current/logo";
const SETTINGS = "/api/v1/organizations/current/settings";
const ok = <T extends { status: number; body: any }>(res: T, status = 200) => {
  expect(res.status, res.body.description).toBe(status);
  return res.body.data;
};
const picture = (color: string, format: "jpeg" | "png" | "webp" = "png", width = 900, height = 300) => sharp({ create: { width, height, channels: 4, background: color } }).toFormat(format).toBuffer();
const bytesOf = (req: request.Test) =>
  req.buffer(true).parse((response, done) => {
    const parts: Buffer[] = [];
    response.on("data", (part: Buffer) => parts.push(part));
    response.on("end", () => done(null, Buffer.concat(parts)));
  });

let owner: TestAgent;
let rep: TestAgent;
let outsider: TestAgent;
let orgId: string;
let paid = 0;
const inOrg = <T>(fn: () => PromiseLike<T>) => requestContext.runInOrganization(new Types.ObjectId(orgId), async () => await fn());
const upload = (bytes: Buffer, agent = owner) => agent.post(LOGO).set("Content-Type", "application/octet-stream").send(bytes);
const receiptFor = async () => {
  const day = zonedTime.calendarDate(new Date(), "Africa/Lagos");
  const { buyer } = ok(await owner.post("/api/v1/buyers").send({ name: "Amaka Obi", phone: `0807${7_300_000 + ++paid}`, source: "referral", confirmSimilar: true }), 201);
  const { payment } = ok(await owner.post("/api/v1/payments").send({ buyerId: buyer.id, amountMinor: 100_000_00, paidAt: day, method: "bank_transfer", reference: `REF ${paid}` }), 201);
  ok(await owner.post(`/api/v1/payments/${payment.id}/confirm`).send({}));
  return ok(await owner.post(`/api/v1/payments/${payment.id}/issued-receipts`).send({}), 201).receipt;
};
const file = async (id: string) => (await bytesOf(owner.get(`/api/v1/issued-receipts/${id}/file`))).body as Buffer;

beforeAll(async () => {
  const account = await signUpVerified({ organizationName: "Palm Homes" });
  owner = account.agent;
  orgId = account.organization.id;
  rep = (await inviteSalesRep(owner)).agent;
  outsider = (await signUpVerified({ organizationName: "Other Homes" })).agent;
});

describe("company details on receipts (17 §A4)", () => {
  it("a receipt without them shows the name alone; with them, each one, and old receipts stay as they were", async () => {
    const plain = await receiptFor();
    expect(plain.paper.company).toEqual({ name: "Palm Homes" });
    const plainFile = await file(plain.id);

    const { organization } = ok(await owner.patch(SETTINGS).send({ address: "12 Admiralty Way, Lekki", registrationNumber: "RC 1234567" }));
    expect(organization).toMatchObject({ address: "12 Admiralty Way, Lekki", registrationNumber: "RC 1234567", logoId: null });
    const full = await receiptFor();
    expect(full.paper.company).toEqual({ name: "Palm Homes", address: "12 Admiralty Way, Lekki", registrationNumber: "RC 1234567" });
    const text = await pdfText(await file(full.id));
    for (const words of ["12 Admiralty Way, Lekki", "RC 1234567"]) expect(text).toContain(words);

    expect(Buffer.compare(await file(plain.id), plainFile)).toBe(0);
    // Cleared again; the rest is not touched.
    expect(ok(await owner.patch(SETTINGS).send({ address: "" })).organization).toMatchObject({ address: null, registrationNumber: "RC 1234567" });
    expect((await owner.patch(SETTINGS).send({ address: "a".repeat(201) })).status).toBe(400);
  });

  it("a new logo changes new receipts only: an old one is made again with the logo it had, byte for byte", async () => {
    ok(await upload(await picture("#cc2200")), 201);
    const first = await receiptFor();
    const before = await file(first.id);
    expect(before.includes(Buffer.from("/Subtype /Image"))).toBe(true);

    const { organization } = ok(await upload(await picture("#0044cc", "webp")), 201);
    const second = await receiptFor();
    const withNew = await file(second.id);
    expect(Buffer.compare(await file(first.id), before)).toBe(0);
    expect(withNew.includes(Buffer.from("/Subtype /Image"))).toBe(true);

    ok(await owner.delete(LOGO));
    expect((await owner.get(LOGO)).status).toBe(404);
    expect(Buffer.compare(await file(first.id), before)).toBe(0);
    expect(Buffer.compare(await file(second.id), withNew)).toBe(0);
    expect((await file((await receiptFor()).id)).includes(Buffer.from("/Subtype /Image"))).toBe(false);
    // Both are kept, and the receipt holds the id of its own.
    const kept = await inOrg(() => StoredFile.find({ purpose: StoredFilePurpose.CompanyLogo }).lean());
    expect(kept).toHaveLength(2);
    expect(kept.map((row) => String(row._id))).toContain(organization.logoId);
    expect(await inOrg(() => AuditEvent.countDocuments({ action: AuditAction.OrganizationSettingsUpdated, "details.hasLogo": { $exists: true } }))).toBe(3);
  });

  it("is made again from its pixels: small, a JPEG, on white, with nothing of the original left", async () => {
    const original = await sharp({ create: { width: 3000, height: 900, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).withExif({ IFD0: { Copyright: "SECRET-CAMERA" } }).png().toBuffer();
    ok(await upload(original), 201);
    const shown = await bytesOf(owner.get(LOGO));
    expect(shown.headers).toMatchObject({ "content-type": "image/jpeg", "cache-control": "private, no-store" });
    const { format, width, height, exif } = await sharp(shown.body).metadata();
    expect({ format, width, height, exif }).toEqual({ format: "jpeg", width: 600, height: 180, exif: undefined });
    const [red] = (await sharp(shown.body).stats()).channels;
    expect(red.mean).toBeGreaterThan(250);
    expect(shown.body.length).toBeLessThan(60_000);
  });

  it("refuses what isn't a still picture, in words", async () => {
    const refused = async (bytes: Buffer) => {
      const { status, body } = await upload(bytes);
      return [status, body.description];
    };
    expect(await refused(Buffer.from("%PDF-1.7 not a picture"))).toEqual([415, "A logo must be a picture (JPEG, PNG or WebP)."]);
    expect(await refused((await picture("#fff", "png")).subarray(0, 60))).toEqual([415, "This picture couldn't be read. Choose another one."]);
    expect(await refused(await picture("#fff", "png", 20, 20))).toEqual([400, "This picture is too small to print well (at least 32 pixels on each side)."]);
    expect(await refused(Buffer.alloc(config.storage.receiptMaxBytes + 1))).toEqual([413, `A logo can be at most ${Math.round(config.storage.receiptMaxBytes / (1024 * 1024))} MB.`]);
    expect((await owner.post(LOGO)).status).toBe(400);
  });

  it("only an Owner/Admin sees or changes them, each company its own", async () => {
    const bytes = await picture("#00aa44");
    expect((await upload(bytes, rep)).status).toBe(403);
    expect((await rep.get(LOGO)).status).toBe(403);
    expect((await rep.delete(LOGO)).status).toBe(403);
    expect((await rep.patch(SETTINGS).send({ address: "Mine" })).status).toBe(403);
    expect((await outsider.get(LOGO)).status).toBe(404);
    expect((await request(app).get(LOGO)).status).toBe(401);
    expect((await request(app).post(LOGO).send("x")).status).toBe(401);
  });

  // No clean-up may remove a logo. Every place that removes a stored file is
  // named here with what it removes: a new one must be looked at first.
  it("nothing in the code removes a company_logo", () => {
    const root = path.resolve(__dirname, "../../src");
    const files = fs.readdirSync(root, { recursive: true, encoding: "utf8" }).filter((name) => name.endsWith(".ts"));
    const removes = files.filter((name) => /storageUtil\.remove\(/.test(fs.readFileSync(path.join(root, name), "utf8"))).sort();
    expect(removes).toEqual([
      "chatImport/service.ts", // its own chat export
      "estatePhoto/service.ts", // its own upload that failed
      "importBatch/service.ts", // its own upload that failed
      "organization/logo.ts", // its own upload that failed: no record was made
      "scripts/walkthroughReset.ts", // the walkthrough's receipts, imports, chats and photos, by purpose
      "storedFile/service.ts", // its own upload that failed; purge(), which refuses a logo (retention.test.ts)
    ]);
    const reset = fs.readFileSync(path.join(root, "scripts/walkthroughReset.ts"), "utf8");
    expect(reset).not.toContain("CompanyLogo");
    const purging = files.filter((name) => /purgedAt: new Date/.test(fs.readFileSync(path.join(root, name), "utf8")));
    // One place marks a file erased, and it refuses a logo.
    expect(purging).toEqual(["storedFile/service.ts"]);
  });
});
