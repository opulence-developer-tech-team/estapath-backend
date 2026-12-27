import crypto from "crypto";
import { beforeAll, describe, expect, it } from "vitest";
import TestAgent from "supertest/lib/agent";
import { Types } from "mongoose";
import { inviteSalesRep, signUpVerified } from "../helpers/api";
import { requestContext } from "../../src/utils/requestContext";
import { zonedTime } from "../../src/utils/zonedTime";
import { scheduleGenerator } from "../../src/ledger/schedule";
import { Permission } from "../../src/user/enum";
import { StoredFile } from "../../src/storedFile/entity";
import { AuditEvent } from "../../src/auditEvent/entity";
import { AuditAction } from "../../src/auditEvent/enum";

// P4-S3: recording payments and verifying them. A receipt is uploaded as
// bytes (sniffed, size-capped, hashed, private); a payment is recorded
// pending verification and flagged when it looks like another; Owner/Admins
// confirm or reject from the queue and correct later with a reason (Q22 may
// require a different person); unmatched payments are matched and re-matched;
// reversal (the money never came) and refund (money paid back) are separate;
// the sale page lists its payments and shows where it stood on a past day.

const NAIRA = 100;
const PRICE = 10_000_000 * NAIRA;
const SCRIPT = "<img src=x onerror=alert(1)>";
const PNG_HEAD = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

let owner: TestAgent;
let orgId: string;
let rep: TestAgent;
let payingRep: TestAgent;
let payingRepId: string;
let outsider: TestAgent;
let estateId: string;
let unitCounter = 0;
let phoneCounter = 5_200_000;

const today = () => zonedTime.calendarDate(new Date(), "Africa/Lagos");
const daysAgo = (days: number) => zonedTime.calendarDate(new Date(Date.now() - days * 86_400_000), "Africa/Lagos");
const months = (count: number) => scheduleGenerator.addMonths(today(), count);
const key = (): string => crypto.randomUUID();
const inOrg = <T>(fn: () => PromiseLike<T>) => requestContext.runInOrganization(new Types.ObjectId(orgId), async () => await fn());

// A PNG's first bytes, then something unique: the receipt's bytes.
const png = () => Buffer.concat([PNG_HEAD, crypto.randomBytes(64)]);
const jpeg = () => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), crypto.randomBytes(64)]);
const webp = () => Buffer.concat([Buffer.from("RIFF"), Buffer.from([0, 0, 0, 0]), Buffer.from("WEBP"), crypto.randomBytes(32)]);
const upload = (agent: TestAgent, bytes: Buffer, type = "image/png", name?: string) =>
  agent
    .post("/api/v1/files/receipts")
    .query(name ? { name } : {})
    .set("Content-Type", type)
    .send(bytes);
const binary = (res: any, callback: (error: Error | null, body: Buffer) => void) => {
  const chunks: Buffer[] = [];
  res.on("data", (chunk: Buffer) => chunks.push(chunk));
  res.on("end", () => callback(null, Buffer.concat(chunks)));
};
const getReceipt = (agent: TestAgent, id: string) => agent.get(`/api/v1/files/receipts/${id}`).buffer(true).parse(binary);

const addBuyer = async (agent: TestAgent) => {
  const res = await agent.post("/api/v1/buyers").send({ name: `Pay Buyer ${++phoneCounter}`, phone: `0807${phoneCounter}`, source: "referral" });
  expect(res.status, res.body.description).toBe(201);
  return res.body.data.buyer.id as string;
};
const addUnit = async () => {
  const res = await owner.post("/api/v1/units").send({ estateId, label: `P-${++unitCounter}`, type: "plot", size: { value: 500, unit: "sqm" }, priceMinor: PRICE });
  expect(res.status, res.body.description).toBe(201);
  return res.body.data.unit.id as string;
};
// ₦2,000,000 deposit due today, then 4 × ₦2,000,000 monthly.
const newSale = async (buyerId: string) => {
  const res = await owner
    .post("/api/v1/sales")
    .set("Idempotency-Key", key())
    .send({
      buyerId,
      unitId: await addUnit(),
      saleDate: today(),
      firstDueDate: months(1),
      terms: { depositType: "fixed", depositMinor: 2_000_000 * NAIRA, instalmentCount: 4, instalmentAmountRule: "equal_split" },
    });
  expect(res.status, res.body.description).toBe(201);
  return res.body.data.sale.id as string;
};
const post = (agent: TestAgent, url: string, body: Record<string, unknown>, idempotencyKey: string = key()) => agent.post(url).set("Idempotency-Key", idempotencyKey).send(body);
const paymentBody = (extra: Record<string, unknown> = {}) => ({
  amountMinor: 500_000 * NAIRA,
  paidAt: today(),
  method: "bank_transfer",
  reference: `REF-${crypto.randomBytes(4).toString("hex")}`,
  senderName: "Chidi Okeke",
  senderBank: "First Bank",
  senderAccountLast4: "1234",
  ...extra,
});
const record = async (agent: TestAgent, extra: Record<string, unknown> = {}) => {
  const res = await post(agent, "/api/v1/payments", paymentBody(extra));
  expect(res.status, res.body.description).toBe(201);
  return res.body.data.payment as Record<string, any>;
};
const confirm = (agent: TestAgent, id: string, body: Record<string, unknown> = {}) => post(agent, `/api/v1/payments/${id}/confirm`, body);
const reject = (agent: TestAgent, id: string, body: Record<string, unknown>) => post(agent, `/api/v1/payments/${id}/reject`, body);
const sale = async (id: string) => (await owner.get(`/api/v1/sales/${id}`)).body.data.sale as Record<string, any>;
const payment = async (id: string) => (await owner.get(`/api/v1/payments/${id}`)).body.data as { payment: Record<string, any>; events: Record<string, any>[] };

beforeAll(async () => {
  const account = await signUpVerified();
  owner = account.agent;
  orgId = account.organization.id;
  rep = (await inviteSalesRep(owner)).agent;
  const paying = await inviteSalesRep(owner, [Permission.RecordPayments, Permission.VerifyPayments]);
  payingRep = paying.agent;
  payingRepId = paying.user.id;
  estateId = (await owner.post("/api/v1/estates").send({ name: "Ikoyi Heights" })).body.data.estate.id;
  outsider = (await signUpVerified()).agent;
});

describe("receipts", () => {
  it("an image is stored privately with its type sniffed from the bytes and its SHA-256", async () => {
    const bytes = png();
    // The browser says JPEG; the bytes say PNG, and the bytes win.
    const res = await upload(owner, bytes, "image/jpeg", "transfer.png");
    expect(res.status, res.body.description).toBe(201);
    const file = res.body.data.file;
    expect(file).toMatchObject({ mimeType: "image/png", sizeBytes: bytes.length, sha256: crypto.createHash("sha256").update(bytes).digest("hex"), originalName: "transfer.png" });
    expect(file.storageKey).toBeUndefined();
    expect(res.body.data.duplicates).toEqual([]);

    const back = await getReceipt(owner, file.id);
    expect(back.status).toBe(200);
    expect(back.headers["content-type"]).toBe("image/png");
    expect(back.headers["cache-control"]).toBe("private, no-store");
    expect(back.headers["x-content-type-options"]).toBe("nosniff");
    expect(Buffer.compare(back.body as Buffer, bytes)).toBe(0);
  });

  it("JPEG and WebP are accepted too", async () => {
    expect((await upload(owner, jpeg(), "image/jpeg")).body.data.file.mimeType).toBe("image/jpeg");
    expect((await upload(owner, webp(), "image/webp")).body.data.file.mimeType).toBe("image/webp");
  });

  it("anything that isn't an image is refused, whatever it claims to be", async () => {
    const pdf = await upload(owner, Buffer.from("%PDF-1.7\n1 0 obj"), "image/png");
    expect(pdf.status).toBe(415);
    expect(pdf.body.description).toContain("JPEG, PNG or WebP");
    const html = await upload(owner, Buffer.from(`<html>${SCRIPT}</html>`), "image/png");
    expect(html.status).toBe(415);
    expect((await upload(owner, Buffer.alloc(0))).status).toBe(400);
    expect(await inOrg(() => StoredFile.countDocuments({ mimeType: { $nin: ["image/png", "image/jpeg", "image/webp"] } }))).toBe(0);
  });

  it("a file over the size cap is refused with 413 in words", async () => {
    const big = Buffer.concat([PNG_HEAD, Buffer.alloc(1024 * 1024 + 1)]);
    const res = await upload(owner, big);
    expect(res.status).toBe(413);
    expect(res.body.description).toBe("A receipt can be at most 1 MB.");
  });

  it("a JSON body is not a file", async () => {
    const res = await owner.post("/api/v1/files/receipts").send({ bytes: "x" });
    expect(res.status).toBe(400);
  });

  it("a sales rep without record_payments can't upload", async () => {
    expect((await upload(rep, png())).status).toBe(403);
  });

  it("another organisation's receipt, or a rep's look at one that isn't theirs, answers 404", async () => {
    const id = (await upload(owner, png())).body.data.file.id;
    expect((await getReceipt(outsider, id)).status).toBe(404);
    expect((await getReceipt(rep, id)).status).toBe(404);
    expect((await getReceipt(payingRep, id)).status).toBe(404);
    expect((await owner.get(`/api/v1/files/receipts/${new Types.ObjectId()}`)).status).toBe(404);
    expect((await owner.get("/api/v1/files/receipts/not-an-id")).status).toBe(400);
  });

  it("a rep sees the receipt they uploaded, and one on their buyer's payment", async () => {
    const mine = (await upload(payingRep, png())).body.data.file.id;
    expect((await getReceipt(payingRep, mine)).status).toBe(200);

    const buyerId = await addBuyer(payingRep);
    const ownersReceipt = (await upload(owner, png())).body.data.file.id;
    expect((await getReceipt(payingRep, ownersReceipt)).status).toBe(404);
    await record(owner, { buyerId, receiptFileId: ownersReceipt });
    expect((await getReceipt(payingRep, ownersReceipt)).status).toBe(200);
  });

  it("uploading a receipt already on a payment says which payment", async () => {
    const bytes = png();
    const first = (await upload(owner, bytes)).body.data.file.id;
    const paid = await record(owner, { receiptFileId: first });
    const again = await upload(owner, bytes);
    expect(again.body.data.duplicates).toEqual([expect.objectContaining({ paymentId: paid.id, amountMinor: paid.amountMinor })]);
  });

  it("a file name that looks like script is kept as plain text", async () => {
    const res = await upload(owner, png(), "image/png", `${SCRIPT}.png`);
    expect(res.body.data.file.originalName).toBe(`${SCRIPT}.png`);
  });
});

describe("recording a payment", () => {
  it("records a payment pending verification, with its sender and receipt", async () => {
    const buyerId = await addBuyer(owner);
    const saleId = await newSale(buyerId);
    const receipt = (await upload(owner, png())).body.data.file;
    const recorded = await record(owner, { buyerId, saleId, receiptFileId: receipt.id, paidAt: daysAgo(1) });
    expect(recorded).toMatchObject({
      amountMinor: 500_000 * NAIRA,
      currency: "NGN",
      method: "bank_transfer",
      verificationStatus: "pending_verification",
      status: "pending_verification",
      isMatched: true,
      buyer: { id: buyerId },
      sale: { id: saleId },
      sender: { name: "Chidi Okeke", bank: "First Bank", accountLast4: "1234", isAnonymised: false },
      receipt: { id: receipt.id, sha256: receipt.sha256 },
      appliedMinor: 0,
    });
    // The start of yesterday in Lagos.
    expect(recorded.paidAt).toBe(zonedTime.startOfDate(daysAgo(1), "Africa/Lagos").toISOString());
    // Nothing on the sale until it is confirmed.
    expect((await sale(saleId)).figures.paidMinor).toBe(0);
  });

  it("the same Idempotency-Key records once and answers the same again", async () => {
    const body = paymentBody();
    const idempotencyKey = key();
    const first = await post(owner, "/api/v1/payments", body, idempotencyKey);
    const second = await post(owner, "/api/v1/payments", body, idempotencyKey);
    expect(second.status).toBe(201);
    expect(second.headers["idempotent-replayed"]).toBe("true");
    expect(second.body.data.payment.id).toBe(first.body.data.payment.id);
    expect((await owner.post("/api/v1/payments").unset("Idempotency-Key").send(paymentBody())).status).toBe(400);
  });

  it("flags a possible duplicate: the same receipt, or the same amount on the same day", async () => {
    const bytes = png();
    const firstReceipt = (await upload(owner, bytes)).body.data.file.id;
    const amountMinor = 777_123 * NAIRA;
    const first = await record(owner, { amountMinor: 1_111 * NAIRA, receiptFileId: firstReceipt });
    const secondReceipt = (await upload(owner, bytes)).body.data.file.id;
    const sameReceipt = await record(owner, { amountMinor: 2_222 * NAIRA, receiptFileId: secondReceipt });
    expect(sameReceipt.possibleDuplicates.map((row: { id: string }) => row.id)).toContain(first.id);

    const a = await record(owner, { amountMinor });
    const b = await record(owner, { amountMinor, reference: "OTHER" });
    expect(a.possibleDuplicates).toEqual([]);
    expect(b.possibleDuplicates).toEqual([expect.objectContaining({ id: a.id, amountMinor })]);
    // Another day is not a duplicate.
    expect((await record(owner, { amountMinor, paidAt: daysAgo(3) })).possibleDuplicates).toEqual([]);
  });

  it("refuses a future date, a method the market doesn't offer, and a bad amount", async () => {
    const tomorrow = zonedTime.calendarDate(new Date(Date.now() + 2 * 86_400_000), "Africa/Lagos");
    expect((await post(owner, "/api/v1/payments", paymentBody({ paidAt: tomorrow }))).body.description).toBe("The payment date can't be in the future.");
    expect((await post(owner, "/api/v1/payments", paymentBody({ method: "crypto" }))).status).toBe(400);
    expect((await post(owner, "/api/v1/payments", paymentBody({ amountMinor: 0 }))).status).toBe(400);
    expect((await post(owner, "/api/v1/payments", paymentBody({ amountMinor: 10.5 }))).status).toBe(400);
    expect((await post(owner, "/api/v1/payments", paymentBody({ amountMinor: "100" }))).status).toBe(400);
    expect((await post(owner, "/api/v1/payments", paymentBody({ senderAccountLast4: "12a4" }))).status).toBe(400);
  });

  it("a sales rep records only with record_payments, and only for their own buyers", async () => {
    expect((await post(rep, "/api/v1/payments", paymentBody())).status).toBe(403);
    const theirs = await addBuyer(payingRep);
    expect((await post(payingRep, "/api/v1/payments", paymentBody({ buyerId: theirs }))).status).toBe(201);
    const notTheirs = await addBuyer(owner);
    expect((await post(payingRep, "/api/v1/payments", paymentBody({ buyerId: notTheirs }))).status).toBe(404);
  });

  it("another organisation's buyer, sale or receipt answers 404", async () => {
    const outsiderBuyer = await addBuyer(outsider);
    const outsiderReceipt = (await upload(outsider, png())).body.data.file.id;
    expect((await post(owner, "/api/v1/payments", paymentBody({ buyerId: outsiderBuyer }))).status).toBe(404);
    expect((await post(owner, "/api/v1/payments", paymentBody({ saleId: String(new Types.ObjectId()) }))).status).toBe(404);
    expect((await post(owner, "/api/v1/payments", paymentBody({ receiptFileId: outsiderReceipt }))).status).toBe(404);
  });

  it("a rep can't attach someone else's receipt", async () => {
    const ownersReceipt = (await upload(owner, png())).body.data.file.id;
    const theirs = await addBuyer(payingRep);
    expect((await post(payingRep, "/api/v1/payments", paymentBody({ buyerId: theirs, receiptFileId: ownersReceipt }))).status).toBe(404);
  });

  it("text that looks like script is stored and returned as plain text", async () => {
    const recorded = await record(owner, { reference: SCRIPT, senderName: SCRIPT, senderBank: SCRIPT });
    expect(recorded.reference).toBe(SCRIPT);
    expect(recorded.sender).toMatchObject({ name: SCRIPT, bank: SCRIPT });
  });

  it("an operator is refused", async () => {
    expect((await post(owner, "/api/v1/payments", paymentBody({ buyerId: { $ne: null } }))).status).toBe(400);
    expect((await post(owner, "/api/v1/payments", paymentBody({ reference: { $gt: "" } }))).status).toBe(400);
  });
});

describe("verification", () => {
  it("the queue shows pending matched payments, oldest first; a rep without verify_payments is refused", async () => {
    const buyerId = await addBuyer(owner);
    const older = await record(owner, { buyerId, paidAt: daysAgo(5) });
    const newer = await record(owner, { buyerId });
    const queue = await owner.get("/api/v1/payments").query({ list: "verification" });
    expect(queue.status).toBe(200);
    const listed = queue.body.data.payments.map((row: { id: string }) => row.id);
    expect(listed.indexOf(older.id)).toBeLessThan(listed.indexOf(newer.id));
    expect(queue.body.data.payments.every((row: { status: string; isMatched: boolean }) => row.status === "pending_verification" && row.isMatched)).toBe(true);
    expect((await rep.get("/api/v1/payments").query({ list: "verification" })).status).toBe(403);
  });

  it("a rep who may verify sees only their buyers' payments in the queue", async () => {
    const theirs = await record(owner, { buyerId: await addBuyer(payingRep) });
    const notTheirs = await record(owner, { buyerId: await addBuyer(owner) });
    const listed = (await payingRep.get("/api/v1/payments").query({ list: "verification" })).body.data.payments.map((row: { id: string }) => row.id);
    expect(listed).toContain(theirs.id);
    expect(listed).not.toContain(notTheirs.id);
    expect((await payingRep.get(`/api/v1/payments/${notTheirs.id}`)).status).toBe(404);
    expect((await confirm(payingRep, notTheirs.id)).status).toBe(404);
  });

  it("confirming puts the money on the sale; a second confirm is refused; it leaves the queue", async () => {
    const buyerId = await addBuyer(owner);
    const saleId = await newSale(buyerId);
    const paid = await record(owner, { buyerId, saleId, amountMinor: 2_500_000 * NAIRA });
    const res = await confirm(owner, paid.id);
    expect(res.status, res.body.description).toBe(200);
    expect(res.body.data.payment).toMatchObject({ status: "confirmed", appliedMinor: 2_500_000 * NAIRA });
    const figures = (await sale(saleId)).figures;
    expect(figures.paidMinor).toBe(2_500_000 * NAIRA);
    expect(figures.balanceMinor).toBe(PRICE - 2_500_000 * NAIRA);
    expect((await confirm(owner, paid.id)).status).toBe(409);
    const listed = (await owner.get("/api/v1/payments").query({ list: "verification" })).body.data.payments.map((row: { id: string }) => row.id);
    expect(listed).not.toContain(paid.id);
  });

  it("rejecting needs a reason", async () => {
    const paid = await record(owner, { buyerId: await addBuyer(owner) });
    expect((await reject(owner, paid.id, {})).status).toBe(400);
    expect((await reject(owner, paid.id, { reason: "  " })).status).toBe(400);
    const res = await reject(owner, paid.id, { reason: "Not in the bank statement" });
    expect(res.status).toBe(200);
    expect(res.body.data.payment.status).toBe("rejected");
  });

  it("a correction names the outcome it replaces and gives a reason; confirmed → rejected takes the money off the sale", async () => {
    const buyerId = await addBuyer(owner);
    const saleId = await newSale(buyerId);
    const paid = await record(owner, { buyerId, saleId, amountMinor: 1_000_000 * NAIRA });
    const confirmed = (await confirm(owner, paid.id)).body.data.payment;
    expect((await sale(saleId)).figures.paidMinor).toBe(1_000_000 * NAIRA);

    expect((await reject(owner, paid.id, { reason: "Bounced" })).status).toBe(409);
    expect((await reject(owner, paid.id, { supersedesEventId: String(new Types.ObjectId()), reason: "Bounced" })).status).toBe(409);
    expect((await confirm(owner, paid.id, { supersedesEventId: confirmed.currentVerificationEventId })).status).toBe(400);
    const corrected = await reject(owner, paid.id, { supersedesEventId: confirmed.currentVerificationEventId, reason: "Wrong account: not our money" });
    expect(corrected.status, corrected.body.description).toBe(200);
    expect(corrected.body.data.payment.status).toBe("rejected");
    expect((await sale(saleId)).figures.paidMinor).toBe(0);

    // And back again, with its own reason.
    const back = await confirm(owner, paid.id, { supersedesEventId: corrected.body.data.payment.currentVerificationEventId, reason: "Found in the statement after all" });
    expect(back.status).toBe(200);
    expect((await sale(saleId)).figures.paidMinor).toBe(1_000_000 * NAIRA);
    const { events } = await payment(paid.id);
    expect(events.map((event) => event.type)).toEqual(["matched", "verification_confirmed", "verification_rejected", "verification_confirmed"]);
    expect(events[2]).toMatchObject({ reason: "Wrong account: not our money", supersedesEventId: events[1].id, actorName: "Ada Obi" });
  });

  it("two people deciding at once: one wins, the other is told to reload", async () => {
    const paid = await record(owner, { buyerId: await addBuyer(payingRep) });
    const [a, b] = await Promise.all([confirm(owner, paid.id), reject(payingRep, paid.id, { reason: "Looks fake" })]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    const { payment: after, events } = await payment(paid.id);
    expect(events.filter((event) => event.type !== "matched")).toHaveLength(1);
    expect(after.status).toBe(a.status === 200 ? "confirmed" : "rejected");
  });

  it("Q22: with the setting on, whoever recorded a payment can't verify it", async () => {
    expect((await rep.patch("/api/v1/organizations/current/settings").send({ requireDifferentVerifier: true })).status).toBe(403);
    expect((await owner.patch("/api/v1/organizations/current/settings").send({ requireDifferentVerifier: "yes" })).status).toBe(400);
    const on = await owner.patch("/api/v1/organizations/current/settings").send({ requireDifferentVerifier: true });
    expect(on.status).toBe(200);
    expect(on.body.data.organization.requireDifferentVerifier).toBe(true);
    try {
      const buyerId = await addBuyer(payingRep);
      const byOwner = await record(owner, { buyerId });
      const refused = await confirm(owner, byOwner.id);
      expect(refused.status).toBe(403);
      expect(refused.body.description).toContain("different person");
      expect((await confirm(payingRep, byOwner.id)).status).toBe(200);

      const byRep = await record(payingRep, { buyerId });
      expect((await confirm(payingRep, byRep.id)).status).toBe(403);
      expect((await confirm(owner, byRep.id)).status).toBe(200);
      expect(await inOrg(() => AuditEvent.countDocuments({ action: AuditAction.OrganizationSettingsUpdated }))).toBeGreaterThan(0);
    } finally {
      await owner.patch("/api/v1/organizations/current/settings").send({ requireDifferentVerifier: false });
    }
    expect((await owner.get("/api/v1/organizations/current")).body.data.organization.requireDifferentVerifier).toBe(false);
  });

  it("another organisation's payment answers 404 everywhere", async () => {
    const paid = await record(owner, { buyerId: await addBuyer(owner) });
    expect((await outsider.get(`/api/v1/payments/${paid.id}`)).status).toBe(404);
    expect((await confirm(outsider, paid.id)).status).toBe(404);
    expect((await reject(outsider, paid.id, { reason: "Not ours" })).status).toBe(404);
    expect((await post(outsider, `/api/v1/payments/${paid.id}/reverse`, { amountMinor: 1, reason: "Not ours" })).status).toBe(404);
    expect((await post(outsider, `/api/v1/payments/${paid.id}/match`, { buyerId: await addBuyer(outsider) })).status).toBe(404);
  });
});

describe("the unmatched queue", () => {
  it("a payment with no buyer waits there; matching it to a buyer and sale moves it to verification", async () => {
    const paid = await record(owner, { senderName: "Unknown sender" });
    expect(paid.isMatched).toBe(false);
    const unmatched = (await owner.get("/api/v1/payments").query({ list: "unmatched" })).body.data.payments.map((row: { id: string }) => row.id);
    expect(unmatched).toContain(paid.id);
    // It can't be confirmed before it has a buyer.
    expect((await confirm(owner, paid.id)).status).toBe(409);

    const buyerId = await addBuyer(owner);
    const saleId = await newSale(buyerId);
    const matched = await post(owner, `/api/v1/payments/${paid.id}/match`, { buyerId, saleId });
    expect(matched.status, matched.body.description).toBe(200);
    expect(matched.body.data.payment).toMatchObject({ isMatched: true, buyer: { id: buyerId }, sale: { id: saleId } });
    const queue = (await owner.get("/api/v1/payments").query({ list: "verification" })).body.data.payments.map((row: { id: string }) => row.id);
    expect(queue).toContain(paid.id);
  });

  it("re-matching is Owner/Admin only, names the match it replaces and gives a reason; confirmed money moves with it", async () => {
    const firstBuyer = await addBuyer(payingRep);
    const firstSale = await newSale(firstBuyer);
    const paid = await record(owner, { buyerId: firstBuyer, saleId: firstSale, amountMinor: 1_500_000 * NAIRA });
    const confirmed = (await confirm(owner, paid.id)).body.data.payment;
    const secondBuyer = await addBuyer(owner);
    const secondSale = await newSale(secondBuyer);

    expect((await post(payingRep, `/api/v1/payments/${paid.id}/match`, { buyerId: firstBuyer, supersedesEventId: confirmed.currentMatchEventId, reason: "Wrong sale" })).status).toBe(403);
    expect((await post(owner, `/api/v1/payments/${paid.id}/match`, { buyerId: secondBuyer, saleId: secondSale, supersedesEventId: confirmed.currentMatchEventId })).status).toBe(400);
    expect((await post(owner, `/api/v1/payments/${paid.id}/match`, { buyerId: secondBuyer, saleId: secondSale, reason: "Wrong buyer" })).status).toBe(409);
    const moved = await post(owner, `/api/v1/payments/${paid.id}/match`, {
      buyerId: secondBuyer,
      saleId: secondSale,
      supersedesEventId: confirmed.currentMatchEventId,
      reason: "Paid for her sister's plot",
    });
    expect(moved.status, moved.body.description).toBe(200);
    expect((await sale(firstSale)).figures.paidMinor).toBe(0);
    expect((await sale(secondSale)).figures.paidMinor).toBe(1_500_000 * NAIRA);
    // The rep no longer sees it: it isn't their buyer's any more.
    expect((await payingRep.get(`/api/v1/payments/${paid.id}`)).status).toBe(404);
  });

  it("a rep sees the unmatched payments they recorded, not other people's", async () => {
    const theirs = await record(payingRep);
    const owners = await record(owner);
    const listed = (await payingRep.get("/api/v1/payments").query({ list: "unmatched" })).body.data.payments.map((row: { id: string }) => row.id);
    expect(listed).toContain(theirs.id);
    expect(listed).not.toContain(owners.id);
    expect((await payingRep.get(`/api/v1/payments/${owners.id}`)).status).toBe(404);
    expect((await rep.get("/api/v1/payments").query({ list: "unmatched" })).status).toBe(403);
  });

  // Phase 7 Stage 1, security review: matching follows the same rule as seeing.
  it("a rep can't match a payment somebody else recorded, and it stays unmatched", async () => {
    const owners = await record(owner);
    const buyerId = await addBuyer(payingRep);
    const saleId = await newSale(buyerId);
    expect((await post(payingRep, `/api/v1/payments/${owners.id}/match`, { buyerId, saleId })).status).toBe(404);
    expect((await payment(owners.id)).payment).toMatchObject({ isMatched: false });
    // Their own, still.
    const theirs = await record(payingRep);
    expect((await post(payingRep, `/api/v1/payments/${theirs.id}/match`, { buyerId, saleId })).status).toBe(200);
  });

  it("a payment moved to another rep's buyer leaves the first rep's sale page; the Owner/Admin still sees it", async () => {
    const buyerId = await addBuyer(payingRep);
    const saleId = await newSale(buyerId);
    const kept = await record(payingRep, { buyerId, saleId });
    const paid = await record(owner, { buyerId, saleId });
    const other = await addBuyer(owner);
    const moved = await post(owner, `/api/v1/payments/${paid.id}/match`, { buyerId: other, saleId: await newSale(other), supersedesEventId: paid.currentMatchEventId, reason: "Wrong buyer" });
    expect(moved.status, moved.body.description).toBe(200);
    const listed = async (agent: TestAgent) => ((await agent.get(`/api/v1/sales/${saleId}/payments`)).body.data.payments as { id: string }[]).map((row) => row.id);
    expect(await listed(payingRep)).toEqual([kept.id]);
    expect((await listed(owner)).sort()).toEqual([kept.id, paid.id].sort());
  });

  // The owner, 27 December 2026: a payment's history follows the same rule as
  // the buyer it names.
  describe("a payment's history names a buyer only to those who may open them", () => {
    const move = async (id: string, to: { buyerId: string; saleId?: string }, reason: string) => {
      const res = await post(owner, `/api/v1/payments/${id}/match`, { ...to, supersedesEventId: (await payment(id)).payment.currentMatchEventId, reason });
      expect(res.status, res.body.description).toBe(200);
    };

    it("the new rep sees neither the previous buyer, their sale and plot, nor what was typed while it was theirs", async () => {
      const previous = await addBuyer(owner);
      const previousSale = await newSale(previous);
      const paid = await record(owner, { buyerId: previous, saleId: previousSale });
      expect((await confirm(owner, paid.id)).status).toBe(200);
      const tip = (await payment(paid.id)).payment.currentVerificationEventId;
      expect((await reject(owner, paid.id, { supersedesEventId: tip, reason: "Secret Name's bank said no" })).status).toBe(200);
      const theirs = await addBuyer(payingRep);
      const theirSale = await newSale(theirs);
      await move(paid.id, { buyerId: theirs, saleId: theirSale }, "Secret Name paid for her sister");

      expect((await payingRep.get(`/api/v1/buyers/${previous}`)).status).toBe(404);
      const seen = await payingRep.get(`/api/v1/payments/${paid.id}`);
      expect(seen.status).toBe(200);
      const text = JSON.stringify(seen.body);
      const names = await owner.get(`/api/v1/buyers/${previous}`);
      const plot = (await sale(previousSale)).unit.label;
      for (const secret of [previous, previousSale, names.body.data.buyer.name, `"${plot}"`, "Secret Name"]) expect(text, secret).not.toContain(secret);
      const matches = seen.body.data.events.filter((event: { type: string }) => event.type === "matched");
      expect(matches).toHaveLength(2);
      expect(matches[0]).toMatchObject({ isAnotherBuyer: true });
      expect(matches[0].buyer ?? matches[0].sale).toBeUndefined();
      expect(matches[1]).toMatchObject({ buyer: { id: theirs }, sale: { id: theirSale } });
      expect(matches[1].isAnotherBuyer).toBeUndefined();

      // An Owner/Admin still sees everything.
      const full = await payment(paid.id);
      expect(full.events[0]).toMatchObject({ buyer: { id: previous }, sale: { id: previousSale } });
      expect(full.events.map((event) => event.reason)).toEqual(expect.arrayContaining(["Secret Name's bank said no", "Secret Name paid for her sister"]));
    });

    it("a move between two of the rep's own buyers keeps its names and its reason", async () => {
      const [first, second] = [await addBuyer(payingRep), await addBuyer(payingRep)];
      const paid = await record(payingRep, { buyerId: first });
      await move(paid.id, { buyerId: second }, "Typed on the wrong buyer");
      const events = (await payingRep.get(`/api/v1/payments/${paid.id}`)).body.data.events;
      expect(events.map((event: Record<string, any>) => [event.buyer.id, event.reason])).toEqual([[first, undefined], [second, "Typed on the wrong buyer"]]);
    });
  });

  it("a possible duplicate the rep can't open is still a warning, with no id and no reference", async () => {
    const amountMinor = 777_777 * NAIRA;
    const owners = await record(owner, { amountMinor });
    const first = await record(payingRep, { amountMinor });
    expect(first.possibleDuplicates).toEqual([{ amountMinor, paidAt: owners.paidAt }]);
    const second = await record(payingRep, { amountMinor });
    expect(second.possibleDuplicates).toContainEqual(expect.objectContaining({ id: first.id, reference: first.reference }));
    expect(second.possibleDuplicates).toHaveLength(2);
    expect((await payment(first.id)).payment.possibleDuplicates).toEqual([expect.objectContaining({ id: owners.id, reference: owners.reference })]);

    // The same when a receipt's file is one already used.
    const bytes = png();
    const used = await upload(owner, bytes, "image/png");
    const withReceipt = await record(owner, { receiptFileId: used.body.data.file.id });
    const again = await upload(payingRep, bytes, "image/png");
    expect(again.body.data.duplicates).toEqual([expect.not.objectContaining({ paymentId: expect.anything() })]);
    expect((await upload(owner, bytes, "image/png")).body.data.duplicates).toEqual([expect.objectContaining({ paymentId: withReceipt.id })]);
  });
});

// Doc 10 §8 slice 4: the web server reads the payments page before it knows
// the user's permissions, so with no list the API gives the one the page
// opens on, and says which. Each list keeps its own permission check.
describe("the payments page's default list", () => {
  it("is the verification queue for whoever may verify, else the unmatched list; nobody else gets one", async () => {
    const ownerDefault = await owner.get("/api/v1/payments");
    expect(ownerDefault.status, ownerDefault.body.description).toBe(200);
    expect(ownerDefault.body.data.list).toBe("verification");
    const ownerQueue = await owner.get("/api/v1/payments").query({ list: "verification" });
    expect(ownerDefault.body.data.payments).toEqual(ownerQueue.body.data.payments);
    expect(ownerQueue.body.data.list).toBe("verification");

    // A rep who may verify opens on the queue; one who may only record, on unmatched.
    expect((await payingRep.get("/api/v1/payments")).body.data.list).toBe("verification");
    const recorder = (await inviteSalesRep(owner, [Permission.RecordPayments])).agent;
    const repDefault = await recorder.get("/api/v1/payments");
    expect(repDefault.status, repDefault.body.description).toBe(200);
    expect(repDefault.body.data.list).toBe("unmatched");
    expect(repDefault.body.data.payments).toEqual((await recorder.get("/api/v1/payments").query({ list: "unmatched" })).body.data.payments);

    // A rep with neither permission: no list, as before.
    expect((await rep.get("/api/v1/payments")).status).toBe(403);
    expect((await owner.get("/api/v1/payments").query({ list: "everything" })).status).toBe(400);
  });
});

describe("reverse and refund are different things", () => {
  const confirmedOnNewSale = async (amountMinor: number) => {
    const buyerId = await addBuyer(owner);
    const saleId = await newSale(buyerId);
    const paid = await record(owner, { buyerId, saleId, amountMinor });
    expect((await confirm(owner, paid.id)).status).toBe(200);
    return { buyerId, saleId, paymentId: paid.id as string };
  };

  it("reverse: the money never came; Owner/Admin only, confirmed payments only, with a reason", async () => {
    const pending = await record(owner, { buyerId: await addBuyer(owner) });
    expect((await post(owner, `/api/v1/payments/${pending.id}/reverse`, { amountMinor: 1, reason: "Bounced" })).status).toBe(409);

    const { saleId, paymentId } = await confirmedOnNewSale(3_000_000 * NAIRA);
    expect((await post(payingRep, `/api/v1/payments/${paymentId}/reverse`, { amountMinor: 1, reason: "Bounced" })).status).toBe(403);
    expect((await post(owner, `/api/v1/payments/${paymentId}/reverse`, { amountMinor: 1_000 * NAIRA })).status).toBe(400);
    expect((await post(owner, `/api/v1/payments/${paymentId}/reverse`, { amountMinor: 3_000_001 * NAIRA, reason: "Bounced" })).status).toBe(409);

    const part = await post(owner, `/api/v1/payments/${paymentId}/reverse`, { amountMinor: 1_000_000 * NAIRA, reason: "Cheque part bounced" });
    expect(part.status, part.body.description).toBe(200);
    expect(part.body.data.payment).toMatchObject({ status: "part_reversed", reversedMinor: 1_000_000 * NAIRA, remainingMinor: 2_000_000 * NAIRA });
    expect((await sale(saleId)).figures).toMatchObject({ paidMinor: 2_000_000 * NAIRA, reversedMinor: 1_000_000 * NAIRA });
    const all = await post(owner, `/api/v1/payments/${paymentId}/reverse`, { amountMinor: 2_000_000 * NAIRA, reason: "Rest bounced" });
    expect(all.body.data.payment.status).toBe("reversed");
    expect((await sale(saleId)).figures.paidMinor).toBe(0);
  });

  it("refund: from credit first; instalments only by explicit choice (Q24); with payout details", async () => {
    // ₦10,500,000 on a ₦10,000,000 sale: ₦500,000 credit.
    const { saleId, paymentId } = await confirmedOnNewSale(10_500_000 * NAIRA);
    expect((await sale(saleId)).figures).toMatchObject({ isFullyPaid: true, creditMinor: 500_000 * NAIRA });
    const before = (await payment(paymentId)).payment;
    expect(before).toMatchObject({ refundableMinor: 500_000 * NAIRA, remainingMinor: 10_500_000 * NAIRA });

    const refund = (body: Record<string, unknown>) =>
      post(owner, `/api/v1/payments/${paymentId}/refund`, { method: "bank_transfer", payoutReference: "PAYOUT-1", paidOutAt: today(), reason: "Overpaid", ...body });
    expect((await refund({ amountMinor: 100, payoutReference: "" })).status).toBe(400);
    expect((await refund({ amountMinor: 100, reason: undefined })).status).toBe(400);
    const tooMuch = await refund({ amountMinor: 600_000 * NAIRA });
    expect(tooMuch.status).toBe(409);
    expect(tooMuch.body.data.limitMinor).toBe(500_000 * NAIRA);

    const fromCredit = await refund({ amountMinor: 500_000 * NAIRA });
    expect(fromCredit.status, fromCredit.body.description).toBe(200);
    expect(fromCredit.body.data.payment).toMatchObject({ status: "part_refunded", refundedMinor: 500_000 * NAIRA, refundableMinor: 0 });
    expect((await sale(saleId)).figures).toMatchObject({ isFullyPaid: true, creditMinor: 0, paidMinor: PRICE });

    // From instalments: only when asked, and the sale owes it again.
    expect((await refund({ amountMinor: 1_000_000 * NAIRA, payoutReference: "PAYOUT-2" })).status).toBe(409);
    const fromInstalments = await refund({ amountMinor: 1_000_000 * NAIRA, payoutReference: "PAYOUT-2", fromInstalments: true });
    expect(fromInstalments.status, fromInstalments.body.description).toBe(200);
    expect((await sale(saleId)).figures).toMatchObject({ isFullyPaid: false, paidMinor: PRICE - 1_000_000 * NAIRA, refundedMinor: 1_500_000 * NAIRA });
    const { events } = await payment(paymentId);
    expect(events.at(-1)).toMatchObject({ type: "refunded", amountMinor: 1_000_000 * NAIRA, refund: { method: "bank_transfer", payoutReference: "PAYOUT-2" } });
    expect((await post(payingRep, `/api/v1/payments/${paymentId}/refund`, { amountMinor: 1, method: "cash", payoutReference: "X", paidOutAt: today(), reason: "Overpaid" })).status).toBe(403);
  });

  it("a cancelled sale's money is refunded from its instalments", async () => {
    const { saleId, paymentId } = await confirmedOnNewSale(2_000_000 * NAIRA);
    expect((await post(owner, `/api/v1/sales/${saleId}/cancel`, { reason: "Buyer withdrew", buyerStage: "negotiation" })).status).toBe(200);
    const res = await post(owner, `/api/v1/payments/${paymentId}/refund`, {
      amountMinor: 2_000_000 * NAIRA,
      method: "bank_transfer",
      payoutReference: "PAYOUT-C",
      paidOutAt: today(),
      reason: "Sale cancelled",
      fromInstalments: true,
    });
    expect(res.status, res.body.description).toBe(200);
    expect(res.body.data.payment.status).toBe("refunded");
    expect((await sale(saleId)).figures.paidMinor).toBe(0);
  });
});

describe("the sale's payments and its position on a past day", () => {
  it("lists every payment on the sale with its status", async () => {
    const buyerId = await addBuyer(owner);
    const saleId = await newSale(buyerId);
    const pending = await record(owner, { buyerId, saleId, amountMinor: 100_000 * NAIRA });
    const confirmed = await record(owner, { buyerId, saleId, amountMinor: 200_000 * NAIRA });
    await confirm(owner, confirmed.id);
    const rejected = await record(owner, { buyerId, saleId, amountMinor: 300_000 * NAIRA });
    await reject(owner, rejected.id, { reason: "Fake receipt" });
    const res = await owner.get(`/api/v1/sales/${saleId}/payments`);
    expect(res.status).toBe(200);
    const statuses = Object.fromEntries(res.body.data.payments.map((row: { id: string; status: string }) => [row.id, row.status]));
    expect(statuses).toEqual({ [pending.id]: "pending_verification", [confirmed.id]: "confirmed", [rejected.id]: "rejected" });
    expect((await outsider.get(`/api/v1/sales/${saleId}/payments`)).status).toBe(404);
    expect((await rep.get(`/api/v1/sales/${saleId}/payments`)).status).toBe(404);
  });

  it("as of yesterday: as recorded then (nothing), and as corrected since (paid yesterday)", async () => {
    const buyerId = await addBuyer(owner);
    const saleId = await newSale(buyerId);
    const paid = await record(owner, { buyerId, saleId, amountMinor: 2_000_000 * NAIRA, paidAt: daysAgo(1) });
    await confirm(owner, paid.id);
    const position = async (asOf: string, view?: string) => {
      const res = await owner.get(`/api/v1/sales/${saleId}/position`).query({ asOf, ...(view && { view }) });
      expect(res.status, res.body.description).toBe(200);
      return res.body.data.position;
    };
    expect(await position(daysAgo(1), "as_recorded")).toMatchObject({ paidMinor: 0, balanceMinor: PRICE });
    expect(await position(daysAgo(1))).toMatchObject({ view: "as_corrected", paidMinor: 2_000_000 * NAIRA });
    expect(await position(today(), "as_recorded")).toMatchObject({ paidMinor: 2_000_000 * NAIRA });
    const tomorrow = zonedTime.calendarDate(new Date(Date.now() + 2 * 86_400_000), "Africa/Lagos");
    expect((await owner.get(`/api/v1/sales/${saleId}/position`).query({ asOf: tomorrow })).status).toBe(400);
    expect((await owner.get(`/api/v1/sales/${saleId}/position`).query({ asOf: today(), view: "sometime" })).status).toBe(400);
    expect((await owner.get(`/api/v1/sales/${saleId}/position`)).status).toBe(400);
    expect((await outsider.get(`/api/v1/sales/${saleId}/position`).query({ asOf: today() })).status).toBe(404);
    expect((await rep.get(`/api/v1/sales/${saleId}/position`).query({ asOf: today() })).status).toBe(404);
  });

  it("a rep sees the payments and position of their own buyer's sale", async () => {
    const buyerId = await addBuyer(payingRep);
    const saleId = await newSale(buyerId);
    await record(payingRep, { buyerId, saleId });
    expect((await payingRep.get(`/api/v1/sales/${saleId}/payments`)).body.data.payments).toHaveLength(1);
    expect((await payingRep.get(`/api/v1/sales/${saleId}/position`).query({ asOf: today() })).status).toBe(200);
    expect(payingRepId).toBeTruthy();
  });
});
