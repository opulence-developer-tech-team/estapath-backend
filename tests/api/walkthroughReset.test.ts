import crypto from "crypto";
import fs from "fs";
import path from "path";
import { beforeAll, describe, expect, it } from "vitest";
import TestAgent from "supertest/lib/agent";
import { Types } from "mongoose";
import sharp from "sharp";
import { login, newAgent, signUpVerified } from "../helpers/api";
import { seedDemoData } from "../../src/scripts/seedDemo";
import { SEED_BUYERS, SEED_CAMPAIGNS } from "../../src/scripts/seedPipeline.data";
import { SEED_MONEY_CASES } from "../../src/scripts/seedSales.data";
import { SeedMoneyStep } from "../../src/scripts/enum";
import { SEED_ORGANIZATIONS } from "../../src/scripts/seedData";
import { demoOrganizationIds, removeWalkthroughRecords, resetConnectionRefusal, resetRefusal } from "../../src/scripts/walkthroughReset";
import { AppEnvironment } from "../../src/config";
import { BuyerLocationType } from "../../src/buyer/enum";
import { requestContext } from "../../src/utils/requestContext";
import { Buyer } from "../../src/buyer/entity";
import { TimelineEvent } from "../../src/timeline/entity";
import { TrackedLink } from "../../src/trackedLink/entity";
import { AuditEvent } from "../../src/auditEvent/entity";
import { Organization } from "../../src/organization/entity";
import { User } from "../../src/user/entity";
import { Unit } from "../../src/unit/entity";
import { UnitStatus } from "../../src/unit/enum";
import { Sale } from "../../src/sale/entity";
import { SaleAccount } from "../../src/saleAccount/entity";
import { Payment } from "../../src/payment/entity";
import { PaymentEvent } from "../../src/paymentEvent/entity";
import { PaymentState } from "../../src/paymentState/entity";
import { PaymentParty } from "../../src/paymentParty/entity";
import { LedgerEntry } from "../../src/ledgerEntry/entity";
import { Instalment } from "../../src/instalment/entity";
import { ScheduleVersion } from "../../src/scheduleVersion/entity";
import { PaymentMethod } from "../../src/payment/enum";
import { HistoryView } from "../../src/ledger/enum";
import { ILedgerActor } from "../../src/ledger/interface";
import { ledgerService } from "../../src/ledger/service";
import { ledgerHistory } from "../../src/ledger/history";
import { Role, UserStatus } from "../../src/user/enum";
import { equalTerms, naira } from "../helpers/ledger";
import { StoredFile } from "../../src/storedFile/entity";
import { storedFileService } from "../../src/storedFile/service";
import { storageUtil } from "../../src/utils/storage";
import { AiSuggestion } from "../../src/aiSuggestion/entity";
import { activeEstate, estateWithInfo, suggest } from "../helpers/ai";
import { EstatePhoto } from "../../src/estatePhoto/entity";
import { EstatePageVisit, EstateShare } from "../../src/estatePage/entity";
import { MetricBaseline } from "../../src/metricBaseline/entity";
import { ImportBatch } from "../../src/importBatch/entity";
import { ImportRow } from "../../src/importRow/entity";
import { importJobs } from "../../src/importBatch/jobs";
import { ChatImport } from "../../src/chatImport/entity";
import { chatImportJobs } from "../../src/chatImport/jobs";
import { chatImportService } from "../../src/chatImport/service";
import { BuyerRemoval } from "../../src/buyerRemoval/entity";
import { buyerRemovalJobs } from "../../src/buyerRemoval/jobs";

// Straight to the collection: soft-deleted records count too.
const native = (model: { collection: { countDocuments: (filter: object) => Promise<number> } }) => model.collection;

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

  it("connects only as its own database user: refused without WALKTHROUGH_RESET_MONGODB_URI, never with MONGODB_URI", () => {
    const app = "mongodb://app@db.example/estapath-test";
    const own = "mongodb://reset@db.example/estapath-test";
    expect(resetConnectionRefusal(own, app)).toBeNull();
    expect(resetConnectionRefusal("", app)).toMatch(/^Refused: WALKTHROUGH_RESET_MONGODB_URI is not set\..*never with MONGODB_URI/);
    expect(resetConnectionRefusal(app, app)).toMatch(/^Refused: WALKTHROUGH_RESET_MONGODB_URI is the same as MONGODB_URI/);
    // The message names no connection string.
    expect(resetConnectionRefusal(app, app)).not.toContain("db.example");
  });

  it("removes walkthrough records and what hangs off them, and nothing else", async () => {
    const seededNames = await names(demoOrgId);
    expect(seededNames).toHaveLength(SEED_BUYERS.length + SEED_MONEY_CASES.filter((seed) => seed.buyer).length);

    // What a walkthrough leaves: a QA buyer with a note, a QA campaign with
    // a link, a QA estate. Beside them a buyer the walkthrough didn't make,
    // and a QA buyer in another organisation.
    const qaBuyer = (await addBuyer(demo, "QA Pipeline desktop abc")).body.data.buyer;
    expect((await demo.post(`/api/v1/buyers/${qaBuyer.id}/notes`).send({ body: "Called twice" })).status).toBe(201);
    const campaign = (
      await demo.post("/api/v1/campaigns").send({ name: "QA TikTok desktop abc", platform: "tiktok", destinationChannel: "whatsapp", destinationPhone: "0803 100 2000", leadCaptureMethod: "tracked_link" })
    ).body.data.campaign;
    expect((await demo.post(`/api/v1/campaigns/${campaign.id}/links`).send({ label: "Flyer" })).status).toBe(201);
    const qaEstate = await demo.post("/api/v1/estates").send({ ...ESTATE, name: "QA Estate desktop abc" });
    expect(qaEstate.status).toBe(201);
    // 7b.6: a group day there, one at a seeded estate that a walkthrough made
    // ("QA …" meeting point), and one a person made.
    const inChargeUserId = (await demo.get("/api/v1/auth/me")).body.data.user.id;
    const seededEstate = (await demo.get("/api/v1/estates")).body.data.estates.find((estate: { name: string; status: string }) => !estate.name.startsWith("QA") && estate.status === "active");
    for (const [estateId, meetingPoint] of [[qaEstate.body.data.estate.id, "Gate"], [seededEstate.id, "QA Gate"], [seededEstate.id, "Main gate"]]) {
      const day = await demo.post("/api/v1/inspection-days").send({ estateId, meetingPoint, inChargeUserId, startsAt: new Date(Date.now() + 86_400_000).toISOString() });
      expect(day.status, day.body.description).toBe(201);
    }
    expect((await addBuyer(demo, "Quadri Adewale")).status).toBe(201);
    expect((await addBuyer(outsider, "QA Elsewhere")).status).toBe(201);
    // A seeded buyer renamed "QA …" by hand is still a seeded buyer.
    const seeded = (await demo.get("/api/v1/buyers").query({ search: SEED_BUYERS[0].name })).body.data.buyers[0];
    const renamed = await demo.patch(`/api/v1/buyers/${seeded.id}`).send({ name: "QA Renamed Seed", phone: SEED_BUYERS[0].phone, source: SEED_BUYERS[0].source, locationType: BuyerLocationType.InCountry });
    expect(renamed.status, renamed.body.description).toBe(200);

    const counts = await removeWalkthroughRecords(await demoOrganizationIds());
    expect(counts).toMatchObject({ buyers: 1, campaigns: 1, estates: 1, trackedLinks: 1, inspectionDays: 2 });
    expect((await demo.get("/api/v1/inspection-days")).body.data.days.map((day: { meetingPoint: string }) => day.meetingPoint)).toEqual(["Main gate"]);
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

// Phase 5a: a QA estate's AI suggestions go with it; a seeded estate's stay.
describe("the walkthrough reset: Estapath AI", () => {
  it("removes a QA estate's suggestions and their audit events, and keeps another estate's", async () => {
    const qa = await activeEstate(demo, "QA AI desktop abc");
    const kept = await activeEstate(demo, "Kept AI estate");
    expect((await suggest(demo, qa.estateId)).status).toBe(201);
    expect((await suggest(demo, kept.estateId)).status).toBe(201);
    const qaSuggestion = (await demo.get("/api/v1/ai/suggestions").query({ estateId: qa.estateId })).body.data.suggestions[0];
    expect((await demo.patch(`/api/v1/ai/suggestions/${qaSuggestion.id}/reject`)).status).toBe(200);

    const counts = await removeWalkthroughRecords(await demoOrganizationIds());
    expect(counts.aiSuggestions).toBe(3);
    expect(await inOrg(demoOrgId, () => AiSuggestion.countDocuments({ subjectId: new Types.ObjectId(qa.estateId) }))).toBe(0);
    expect(await inOrg(demoOrgId, () => AiSuggestion.countDocuments({ subjectId: new Types.ObjectId(kept.estateId) }))).toBe(3);
    expect(await inOrg(demoOrgId, () => AuditEvent.countDocuments({ entityId: new Types.ObjectId(qaSuggestion.id) }))).toBe(0);
  });
});

// 10 December: a QA estate's photos (records and files), its page's visits
// and the shares that linked it go; another estate's stay.
describe("the walkthrough reset: estate photos and pages", () => {
  const image = (shade: number) => sharp({ create: { width: 400, height: 300, channels: 3, background: { r: shade, g: 90, b: 60 } } }).jpeg().toBuffer();
  const pageOf = async (name: string, shade: number) => {
    const estate = await estateWithInfo(demo, name);
    const photo = await demo.post("/api/v1/estate-photos").query({ estateId: estate.estateId }).set("Content-Type", "image/jpeg").send(await image(shade));
    expect(photo.status, photo.body.description).toBe(201);
    const published = await demo.patch(`/api/v1/estates/${estate.estateId}/page`).send({ published: true });
    expect(published.status, published.body.description).toBe(200);
    const slug = published.body.data.estate.page.url.split("/e/")[1];
    const share = await demo.post("/api/v1/estates/shares").send({ estateIds: [estate.estateId] });
    expect(share.status, share.body.description).toBe(201);
    const visit = await newAgent().post(`/api/v1/public/estate-pages/${slug}/visits`).set("Origin", "http://localhost:3000").send({ s: share.body.data.share.code });
    expect(visit.status).toBe(204);
    return { estateId: new Types.ObjectId(estate.estateId), photoId: photo.body.data.photo.id as string };
  };

  it("removes a QA estate's photos with their files, its page visits and shares; keeps another estate's", async () => {
    const qa = await pageOf("QA Page phone abc", 10);
    const kept = await pageOf("Kept page estate", 20);
    const qaPhoto = await inOrg(demoOrgId, () => EstatePhoto.findById(qa.photoId).lean());
    const keptPhoto = await inOrg(demoOrgId, () => EstatePhoto.findById(kept.photoId).lean());

    const counts = await removeWalkthroughRecords(await demoOrganizationIds());
    expect(counts).toMatchObject({ estatePhotos: 1, estatePageVisits: 1, estateShares: 1 });
    expect(await inOrg(demoOrgId, () => EstatePhoto.countDocuments({ estateId: qa.estateId }))).toBe(0);
    for (const variant of qaPhoto!.variants) expect(await storageUtil.get(variant.storageKey)).toBeNull();
    expect(await inOrg(demoOrgId, () => EstatePageVisit.countDocuments({ estateId: qa.estateId }))).toBe(0);
    expect(await inOrg(demoOrgId, () => EstateShare.countDocuments({ estateIds: qa.estateId }))).toBe(0);
    expect(await inOrg(demoOrgId, () => AuditEvent.countDocuments({ entityId: new Types.ObjectId(qa.photoId) }))).toBe(0);

    expect(await inOrg(demoOrgId, () => EstatePhoto.countDocuments({ estateId: kept.estateId }))).toBe(1);
    for (const variant of keptPhoto!.variants) expect(await storageUtil.get(variant.storageKey)).not.toBeNull();
    expect(await inOrg(demoOrgId, () => EstatePageVisit.countDocuments({ estateId: kept.estateId }))).toBe(1);
    expect(await inOrg(demoOrgId, () => EstateShare.countDocuments({ estateIds: kept.estateId }))).toBe(1);
  });
});

// Phase 4: walkthroughs only change QA money records; the reset removes them
// and leaves the seeded sale exactly as it was.
describe("the walkthrough reset: sales and payments", () => {
  const today = new Date().toISOString().slice(0, 10);
  const lastWeek = new Date(Date.now() - 7 * 86_400_000);
  const org = () => demoOrgId;
  const run = <T>(fn: () => PromiseLike<T>) => inOrg(org(), fn);

  // A sale's figures without the cache's bookkeeping fields.
  const figures = async (saleId: Types.ObjectId) => {
    const account = await run(() => SaleAccount.findOne({ saleId }).lean());
    const { _id, version, rebuiltAt, lastOperationId, createdAt, updatedAt, __v, ...rest } = account as unknown as Record<string, unknown>;
    void [_id, version, rebuiltAt, lastOperationId, createdAt, updatedAt, __v];
    const position = await run(() => ledgerHistory.salePosition(saleId, today, HistoryView.AsCorrected));
    return { account: rest, position };
  };

  it("removes a QA payment recorded on a seeded buyer's sale, QA sales and their payments; the seeded sale's figures equal its figures before", async () => {
    const ownerUser = await run(() => User.findOne({ email: SEED_ORGANIZATIONS[0].users[0].email }).lean());
    const owner: ILedgerActor = { _id: ownerUser!._id, role: Role.OwnerAdmin, permissions: [] };
    const units = await run(() => Unit.find({ status: UnitStatus.Available }).sort({ label: 1 }).limit(2).lean());
    const seededBuyer = await run(() => Buyer.findOne({ name: SEED_BUYERS[1].name }).lean());

    // The seeded sale and its seeded payment (reference SEED-…; its sender
    // is named "QA …" here only to prove the reference protects it).
    const { sale: seededSale } = await run(() =>
      ledgerService.createSale(owner, { buyerId: String(seededBuyer!._id), unitId: String(units[0]._id), terms: equalTerms(naira(100_000), 4), saleDate: today, firstDueDate: today })
    );
    // Receipts: the seed's (kept), a QA payment's and one never attached (removed).
    const receipt = (byte: number) => run(() => storedFileService.saveReceipt({ _id: owner._id, role: owner.role } as never, Buffer.from([0xff, 0xd8, 0xff, 0xe0, byte])));
    const seededReceipt = (await receipt(1)).file;
    const qaReceipt = (await receipt(2)).file;
    const orphanReceipt = (await receipt(3)).file;
    const seededPayment = await run(() =>
      ledgerService.recordPayment(owner, {
        amountMinor: naira(150_000),
        paidAt: lastWeek,
        method: PaymentMethod.BankTransfer,
        reference: "SEED-T1",
        buyerId: String(seededBuyer!._id),
        saleId: String(seededSale._id),
        senderName: "QA Sender",
        receiptFileId: new Types.ObjectId(seededReceipt.id),
        receiptHash: seededReceipt.sha256,
      })
    );
    await run(() => ledgerService.confirm(owner, { paymentId: String(seededPayment._id) }));
    const before = await figures(seededSale._id);

    // What a walkthrough leaves: a QA payment on the seeded sale, confirmed
    // (it pays instalments and changes the cache), and a QA buyer's sale
    // with its own payment.
    const qaOnSeeded = await run(() =>
      ledgerService.recordPayment(owner, {
        amountMinor: naira(300_000),
        paidAt: lastWeek,
        method: PaymentMethod.Cash,
        buyerId: String(seededBuyer!._id),
        saleId: String(seededSale._id),
        senderName: "QA Walkthrough phone",
        receiptFileId: new Types.ObjectId(qaReceipt.id),
        receiptHash: qaReceipt.sha256,
      })
    );
    await run(() => ledgerService.confirm(owner, { paymentId: String(qaOnSeeded._id) }));
    expect(await figures(seededSale._id)).not.toEqual(before);

    const qaBuyer = (await addBuyer(demo, "QA Money desktop abc")).body.data.buyer;
    const { sale: qaSale } = await run(() =>
      ledgerService.createSale(owner, { buyerId: qaBuyer.id, unitId: String(units[1]._id), terms: equalTerms(naira(50_000), 2), saleDate: today, firstDueDate: today })
    );
    const qaPayment = await run(() =>
      ledgerService.recordPayment(owner, { amountMinor: naira(80_000), paidAt: lastWeek, method: PaymentMethod.Cash, buyerId: qaBuyer.id, saleId: String(qaSale._id), senderName: "Bola" })
    );
    await run(() => ledgerService.confirm(owner, { paymentId: String(qaPayment._id) }));

    // Phase 7b: a receipt made for each buyer; the QA one goes, the seed's stays.
    const issue = (paymentId: Types.ObjectId) => demo.post(`/api/v1/payments/${paymentId}/issued-receipts`).send({});
    const [seededIssued, qaIssued] = [await issue(seededPayment._id), await issue(qaPayment._id)];
    expect([seededIssued.status, qaIssued.status]).toEqual([201, 201]);

    const removedKeys = (await run(() => StoredFile.find({ _id: { $in: [qaReceipt.id, orphanReceipt.id] } }).lean())).map((row) => row.storageKey);
    expect(removedKeys).toHaveLength(2);
    for (const key of removedKeys) expect(await storageUtil.get(key)).not.toBeNull();
    const counts = await removeWalkthroughRecords(await demoOrganizationIds());
    expect(counts).toMatchObject({ buyers: 1, sales: 1, payments: 2, paymentStates: 2, paymentParties: 2, saleAccounts: 1, scheduleVersions: 1, unitsReleased: 1, storedFiles: 2, issuedReceipts: 1, issuedReceiptParties: 1 });
    expect((await demo.get(`/api/v1/issued-receipts/${seededIssued.body.data.receipt.id}`)).status).toBe(200);
    const storedIds = async () => (await run(() => StoredFile.find({}).select("_id").lean())).map((row) => String(row._id));
    expect(await storedIds()).toContain(seededReceipt.id);
    expect(await storedIds()).not.toContain(qaReceipt.id);
    expect(await storedIds()).not.toContain(orphanReceipt.id);
    const bytes = (id: string) => run(() => storedFileService.readReceipt({ _id: owner._id, role: owner.role } as never, id));
    expect((await bytes(seededReceipt.id)).bytes).toEqual(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1]));
    // The removed receipts' bytes are gone from storage too.
    for (const key of removedKeys) expect(await storageUtil.get(key)).toBeNull();

    // The QA records are gone, everything about them included.
    const gone = [qaOnSeeded._id, qaPayment._id];
    expect(await run(() => Payment.countDocuments({ _id: { $in: gone } }))).toBe(0);
    for (const model of [PaymentEvent, PaymentState, PaymentParty, LedgerEntry] as const) {
      expect(await run(() => (model as typeof PaymentEvent).countDocuments({ paymentId: { $in: gone } }))).toBe(0);
    }
    expect(await run(() => Sale.countDocuments({ _id: qaSale._id }).setOptions({ withDeleted: true }))).toBe(0);
    expect(await run(() => Instalment.countDocuments({ saleId: qaSale._id }))).toBe(0);
    expect(await run(() => ScheduleVersion.countDocuments({ saleId: qaSale._id }))).toBe(0);
    const released = await run(() => Unit.findById(units[1]._id).lean());
    expect(released).toMatchObject({ status: UnitStatus.Available });
    expect(released?.currentSaleId).toBeUndefined();

    // The seeded sale and payment are kept, and the sale's figures are
    // exactly what they were before the walkthrough.
    expect(await run(() => Payment.countDocuments({ _id: seededPayment._id }))).toBe(1);
    expect(await run(() => Unit.findById(units[0]._id).lean())).toMatchObject({ status: UnitStatus.Sold, currentSaleId: seededSale._id });
    expect(await figures(seededSale._id)).toEqual(before);

    // A second reset finds nothing more.
    expect(await removeWalkthroughRecords(await demoOrganizationIds())).toMatchObject({ sales: 0, payments: 0, ledgerEntries: 0, storedFiles: 0 });
  });

  it("keeps the Phase 4 seed's sales and payments (SEED-…) exactly as they were", async () => {
    const seededMoney = async () => {
      const payments = await inOrg(demoOrgId, () => Payment.find({ reference: /^SEED-/ }).select("_id reference").sort({ reference: 1 }).lean());
      const states = await inOrg(demoOrgId, () => PaymentState.find({ paymentId: { $in: payments.map((payment) => payment._id) } }).select("-_id -updatedAt -__v").sort({ paymentId: 1 }).lean());
      const accounts = await inOrg(demoOrgId, () => SaleAccount.find().select("-_id -updatedAt -__v -rebuiltAt").sort({ saleId: 1 }).lean());
      return { references: payments.map((payment) => payment.reference), states, accounts };
    };
    const before = await seededMoney();
    const seededReferences = SEED_MONEY_CASES.flatMap((seed) => seed.steps).filter((step) => step.step === SeedMoneyStep.Record).map((step) => step.reference);
    expect(before.references).toEqual(expect.arrayContaining(seededReferences));
    await removeWalkthroughRecords(await demoOrganizationIds());
    await seedDemoData(SEED_PASSWORD);
    const after = await seededMoney();
    expect(after.references).toEqual(before.references);
    expect(after.states).toEqual(before.states);
    expect(after.accounts.filter((account) => before.accounts.some((row) => String(row.saleId) === String(account.saleId)))).toEqual(
      before.accounts.filter((account) => after.accounts.some((row) => String(row.saleId) === String(account.saleId)))
    );
  });
});

// 5b: an import into a QA estate. Its buyers are named as in the file (not
// "QA …"), so they go by the batch; the batch, its rows and its file go too.
describe("the walkthrough reset: imports", () => {
  it("removes an import into a QA estate with the buyers, sales and payments it made, its rows and file; keeps everyone else", async () => {
    const qa = (await demo.post("/api/v1/estates").send({ name: "QA Import Gardens desktop abc", ...ESTATE })).body.data.estate.id as string;
    const plan = async (name: string, depositBasisPoints: number, instalmentCount: number) =>
      expect((await demo.post("/api/v1/payment-plans").send({ estateId: qa, name, depositType: "percent", depositBasisPoints, instalmentCount, instalmentAmountRule: "equal_split" })).status).toBe(201);
    await plan("Outright", 10_000, 0);
    await plan("6 months", 4_000, 6);
    for (const [label, price] of [["A1", 10], ["A2", 12]] as const) {
      expect((await demo.post("/api/v1/units").send({ estateId: qa, label, type: "plot", size: { value: 500, unit: "sqm" }, priceMinor: price * 100_000_000 })).status).toBe(201);
    }
    const csv = fs.readFileSync(path.resolve(__dirname, "../fixtures/import/ledger-clean.csv"), "utf8").replaceAll("0803 111", "0809 777");
    const uploaded = await demo.post("/api/v1/imports").query({ estateId: qa, kind: "sheet", name: "ledger-clean.csv" }).set("Content-Type", "application/octet-stream").send(Buffer.from(csv));
    expect(uploaded.status, uploaded.body.description).toBe(201);
    const id = uploaded.body.data.batch.id as string;
    await importJobs.drain();
    const proposed = (await demo.get(`/api/v1/imports/${id}`)).body.data.batch;
    const blocks = proposed.mapping.blocks.map((block: { block: number; columns: { column: string; field: string }[] }) => ({ block: block.block, columns: block.columns.map(({ column, field }) => ({ column, field })) }));
    expect((await demo.put(`/api/v1/imports/${id}/mapping`).send({ dateOrder: proposed.dateOrder, blocks })).status).toBe(202);
    await importJobs.drain();
    expect((await demo.post(`/api/v1/imports/${id}/dry-run`)).status).toBe(202);
    await importJobs.drain();
    const checked = (await demo.get(`/api/v1/imports/${id}`)).body.data.batch;
    expect((await demo.post(`/api/v1/imports/${id}/confirm`).set("Idempotency-Key", crypto.randomUUID()).send({ revision: checked.revision })).status).toBe(202);
    await importJobs.drain();
    const batchId = new Types.ObjectId(id);
    expect(await inOrg(demoOrgId, () => Buyer.countDocuments({ importBatchId: batchId }))).toBe(7);
    const fileId = (await inOrg(demoOrgId, () => ImportBatch.findById(batchId).lean()))!.files[0].fileId;
    const othersBefore = await names(demoOrgId);

    const counts = await removeWalkthroughRecords(await demoOrganizationIds());
    expect(counts).toMatchObject({ importBatches: 1, importRows: 19, sales: 7, payments: 18 });
    expect(await inOrg(demoOrgId, () => ImportBatch.countDocuments({ _id: batchId }))).toBe(0);
    expect(await inOrg(demoOrgId, () => ImportRow.countDocuments({ batchId }))).toBe(0);
    expect(await native(Buyer).countDocuments({ importBatchId: batchId })).toBe(0);
    expect(await native(StoredFile).countDocuments({ _id: fileId })).toBe(0);
    expect(await inOrg(demoOrgId, () => AuditEvent.countDocuments({ entityId: batchId }))).toBe(0);
    expect(await names(demoOrgId)).toEqual(othersBefore.filter((name) => !["Amaka Obi", "Bayo Adeyemi", "Chidi Eze", "Dupe Martins", "Emeka Nwosu", "Funke Bello", "Gbenga Ola"].includes(name)));
  });
});

// 5d: a QA buyer's chat imports go with the buyer: the imports, their stored
// chats (bytes and records), the imported messages and the buyer's AI
// suggestions. A chat on a buyer the walkthrough didn't make stays.
describe("the walkthrough reset: chat imports", () => {
  const chat = fs.readFileSync(path.resolve(__dirname, "../fixtures/chats/01-iphone-clean.txt"));
  const importChat = async (buyerId: string) => {
    const uploaded = await demo.post("/api/v1/chat-imports").query({ buyerId, name: "WhatsApp Chat.txt" }).set("Content-Type", "application/octet-stream").send(chat);
    expect(uploaded.status, uploaded.body.description).toBe(201);
    const chatImport = uploaded.body.data.chatImport;
    const roles = chatImport.senders.map((sender: { index: number; label: string }) => ({ index: sender.index, role: sender.label === "Ada Okafor" ? "staff" : "buyer" }));
    expect((await demo.post(`/api/v1/chat-imports/${chatImport.id}/confirm`).send({ roles })).status).toBe(202);
    await chatImportJobs.drain();
    return inOrg(demoOrgId, async () => (await ChatImport.findById(chatImport.id).lean())!);
  };

  it("takes a demo company's logo, address and number off its receipts, and leaves another company's and every logo file", async () => {
    const png = await sharp({ create: { width: 900, height: 300, channels: 3, background: "#1a5c48" } }).png().toBuffer();
    for (const agent of [demo, outsider]) {
      expect((await agent.post("/api/v1/organizations/current/logo").set("Content-Type", "application/octet-stream").send(png)).status).toBe(201);
      expect((await agent.patch("/api/v1/organizations/current/settings").send({ address: "12 Admiralty Way", registrationNumber: "RC 1234567" })).status).toBe(200);
    }
    const before = await Organization.findById(demoOrgId).lean();
    await removeWalkthroughRecords(await demoOrganizationIds());
    const [ours, theirs] = [await Organization.findById(demoOrgId).lean(), await Organization.findById(outsiderOrgId).lean()];
    expect([ours!.settings.address, ours!.settings.registrationNumber, ours!.settings.logoFileId]).toEqual([undefined, undefined, undefined]);
    expect(ours!.settings.salesPhoneE164).toBe(before!.settings.salesPhoneE164);
    expect([theirs!.settings.address, theirs!.settings.registrationNumber]).toEqual(["12 Admiralty Way", "RC 1234567"]);
    // An old receipt may still show it: the file stays.
    expect(await inOrg(demoOrgId, () => StoredFile.countDocuments({ _id: before!.settings.logoFileId }))).toBe(1);
  });

  it("removes a QA person's typed earlier figures and an emptied month; a company's own stay", async () => {
    const { lastMonth } = (await demo.get("/api/v1/metrics/baselines")).body.data;
    const qaPerson = await inOrg(demoOrgId, () => User.create({ organizationId: demoOrgId, firstName: "QA", lastName: "Typed", email: "qa+typed@example.com", passwordHash: "x", role: Role.SalesRep, status: UserStatus.Active, emailVerified: true }));
    const earlier = `${Number(lastMonth.slice(0, 4)) - 1}${lastMonth.slice(4)}`;
    const save = async (month: string, body: Record<string, unknown>) => expect((await demo.put(`/api/v1/metrics/baselines/${month}`).send(body)).status).toBe(200);
    await save(lastMonth, { version: 0, metrics: { enquiries: 7 } });
    await save(lastMonth, { userId: String(qaPerson._id), version: 0, metrics: { enquiries: 2 } });
    await save(earlier, { version: 0, metrics: {} });
    expect((await removeWalkthroughRecords(await demoOrganizationIds())).metricBaselines).toBe(2);
    const left = await inOrg(demoOrgId, () => MetricBaseline.find().lean());
    expect(left.map((row) => [row.month, row.userId, row.metrics])).toEqual([[lastMonth, null, { enquiries: 7 }]]);
  });

  it("removes a QA buyer's chat imports, files and messages; keeps another buyer's", async () => {
    const qa = (await addBuyer(demo, "QA Chat desktop abc")).body.data.buyer.id as string;
    const kept = (await addBuyer(demo, "Chat Keeper")).body.data.buyer.id as string;
    const qaImport = await importChat(qa);
    const keptImport = await importChat(kept);
    const qaFile = (await StoredFile.collection.findOne({ _id: qaImport.storedFileId })) as unknown as { storageKey: string };
    expect(await native(TimelineEvent).countDocuments({ chatImportId: qaImport._id })).toBeGreaterThan(0);

    const counts = await removeWalkthroughRecords(await demoOrganizationIds());
    expect(counts.chatImports).toBe(1);
    expect(await native(ChatImport).countDocuments({ _id: qaImport._id })).toBe(0);
    expect(await native(TimelineEvent).countDocuments({ chatImportId: qaImport._id })).toBe(0);
    expect(await native(StoredFile).countDocuments({ _id: qaImport.storedFileId })).toBe(0);
    expect(await storageUtil.get(qaFile.storageKey)).toBeNull();
    expect(await inOrg(demoOrgId, () => AuditEvent.countDocuments({ entityId: qaImport._id }))).toBe(0);
    // The other buyer's import is untouched.
    expect(await native(ChatImport).countDocuments({ _id: keptImport._id })).toBe(1);
    expect(await native(TimelineEvent).countDocuments({ chatImportId: keptImport._id })).toBe(keptImport.counts.added);
    expect(await inOrg(demoOrgId, () => chatImportService.readChat(keptImport.storedFileId))).not.toBeNull();
  });

  // 5d slice 4: a Fill in with AI draft's subject is the inspection, not the
  // buyer: it goes with the QA buyer's inspection.
  it("removes a QA buyer's inspection with its Fill in with AI draft; keeps another buyer's", async () => {
    const estateId = (await demo.post("/api/v1/estates").send({ name: "Reset Note Estate" })).body.data.estate.id as string;
    const draftFor = async (buyerName: string) => {
      const buyerId = (await addBuyer(demo, buyerName)).body.data.buyer.id as string;
      const booked = await demo.post("/api/v1/inspections").send({ buyerId, estateId, type: "physical", scheduledAt: new Date(Date.now() + 86_400_000).toISOString() });
      expect(booked.status, booked.body.description).toBe(201);
      const drafted = await demo.post(`/api/v1/inspections/${booked.body.data.inspection.id}/outcome-draft`).send({ note: "liked the corner plot" });
      expect(drafted.status, drafted.body.description).toBe(201);
      return drafted.body.data.draft.suggestionId as string;
    };
    const qaDraft = await draftFor("QA Note desktop abc");
    const keptDraft = await draftFor("Note Keeper");

    await removeWalkthroughRecords(await demoOrganizationIds());
    expect(await native(AiSuggestion).countDocuments({ _id: new Types.ObjectId(qaDraft) })).toBe(0);
    expect(await native(AiSuggestion).countDocuments({ _id: new Types.ObjectId(keptDraft) })).toBe(1);
  });
});

describe("the walkthrough reset: removed buyers (18 §E)", () => {
  it("removes a walkthrough's buyer whose name is gone, with the removal's own record; a seeded buyer always stays", async () => {
    const qa = (await addBuyer(demo, "QA Goes Away")).body.data.buyer;
    const { version } = (await demo.get(`/api/v1/buyers/${qa.id}/removal`)).body.data;
    const removed = await demo.post(`/api/v1/buyers/${qa.id}/removal`).send({ name: "QA Goes Away", version });
    expect(removed.status, removed.body.description).toBeLessThan(300);
    await buyerRemovalJobs.drain();
    // A seeded buyer removed by hand holds seeded money: the seed's own check
    // finds them by their sale, so they are left as they are.
    const paid = (await inOrg(demoOrgId, () => Payment.findOne({ reference: /^SEED-/, initialBuyerId: { $ne: null } }).lean()))!;
    await Buyer.collection.updateOne({ _id: paid.initialBuyerId! }, { $set: { removedAt: new Date() }, $unset: { phoneE164: "" } });

    const counts = await removeWalkthroughRecords(await demoOrganizationIds());
    expect(counts).toMatchObject({ buyers: 1, buyerRemovals: 1 });
    expect(await native(Buyer).countDocuments({ _id: new Types.ObjectId(qa.id) })).toBe(0);
    expect(await native(BuyerRemoval).countDocuments({ organizationId: demoOrgId })).toBe(0);
    expect(await native(Buyer).countDocuments({ _id: paid.initialBuyerId! })).toBe(1);
    await Buyer.collection.updateOne({ _id: paid.initialBuyerId! }, { $unset: { removedAt: "" } });
  });
});
