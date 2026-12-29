import mongoose, { Types } from "mongoose";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { AuditEvent } from "../../src/auditEvent/entity";
import { AuditAction } from "../../src/auditEvent/enum";
import { Buyer } from "../../src/buyer/entity";
import { BuyerRemoval } from "../../src/buyerRemoval/entity";
import { REMOVED_NAME, REMOVED_NAME_ON_PAPER } from "../../src/buyerRemoval/constants";
import { RemovalBlock, RemovalStep } from "../../src/buyerRemoval/enum";
import { buyerRemovalJobs } from "../../src/buyerRemoval/jobs";
import { ChatImport } from "../../src/chatImport/entity";
import { ChatImportStatus } from "../../src/chatImport/enum";
import config from "../../src/config";
import { marketConfig } from "../../src/config/market";
import { MetricKey } from "../../src/metrics/enum";
import { reminderEligibility } from "../../src/reminder/eligibility";
import { ReminderStop } from "../../src/reminder/enum";
import { fullBuyer, IFullBuyer, IRemovalWorld, ok, removalOf, removalWorld, removeBuyer } from "../helpers/fullBuyer";
import { toTrialRun, uploadSheet } from "../helpers/imports";
import { pdfText } from "../helpers/pdf";

type Json = Record<string, any>;
const DAY_MS = 86_400_000;
const today = () => new Date().toISOString().slice(0, 10);

const TERMS = { depositType: "percent", depositBasisPoints: 10_000, instalmentCount: 0, instalmentAmountRule: "equal_split" };

let world: IRemovalWorld;
beforeAll(async () => {
  world = await removalWorld();
});
afterEach(() => vi.restoreAllMocks());

let made = 0;
const enquirer = async (change: Json = {}) => {
  made++;
  return ok(await world.owner.post("/api/v1/buyers").send({ name: `Plain Person${made}`, phone: `0803${5_100_000 + made}`, source: "referral", assignedUserId: world.repId, ...change })).buyer as Json;
};
const plot = async () => ok(await world.owner.post("/api/v1/units").send({ estateId: world.estateId, label: `RM-${++made}`, type: "plot", size: { value: 500, unit: "sqm" }, priceMinor: 5_000_000_00 })).unit as Json;
const sell = async (buyerId: string, unitId?: string) =>
  ok(await world.owner.post("/api/v1/sales").send({ unitId: unitId ?? (await plot()).id, buyerId, saleDate: today(), firstDueDate: today(), terms: TERMS })).sale as Json;
const pay = async (buyerId: string, amountMinor: number, change: Json = {}, confirm = true) => {
  const { payment } = ok(await world.owner.post("/api/v1/payments").send({ method: "bank_transfer", buyerId, amountMinor, paidAt: today(), senderName: "Payer Someone", ...change }));
  if (confirm) ok(await world.owner.post(`/api/v1/payments/${payment.id}/confirm`).send({}));
  return payment as Json;
};
const blocksOf = async (id: string) => ((await removalOf(world, id)).blockers as Json[]).map((blocker) => blocker.block);
const paidUp = async (change: Json = {}) => {
  const buyer = await enquirer(change);
  const sale = await sell(buyer.id);
  const payment = await pay(buyer.id, 5_000_000_00, { saleId: sale.id });
  return { buyer, sale, payment };
};

describe("when a buyer's details can't be removed yet (18 §E3)", () => {
  const refused = async (id: string, block: RemovalBlock, link: Json = {}) => {
    const seen = await removalOf(world, id);
    expect(seen.blockers).toEqual([expect.objectContaining({ block, message: expect.any(String), ...link })]);
    const res = await removeBuyer(world, id);
    expect(res.status).toBe(409);
    expect(res.body.data.blockers).toEqual(seen.blockers);
    expect(await world.inOrg(() => BuyerRemoval.countDocuments({ buyerId: id }))).toBe(0);
    ok(await world.owner.get(`/api/v1/buyers/${id}`));
  };

  it("they still owe on a sale", async () => {
    const buyer = await enquirer();
    const sale = await sell(buyer.id);
    await refused(buyer.id, RemovalBlock.OwesOnSale, { saleId: sale.id });
  });

  it("a payment is waiting to be checked, then the money is held on no sale", async () => {
    const buyer = await enquirer();
    const payment = await pay(buyer.id, 1_000_00, {}, false);
    await refused(buyer.id, RemovalBlock.PaymentWaiting, { paymentId: payment.id });
    ok(await world.owner.post(`/api/v1/payments/${payment.id}/confirm`).send({}));
    await refused(buyer.id, RemovalBlock.MoneyHeld, { paymentId: payment.id });
  });

  it("an inspection is still ahead; a past one is no reason", async () => {
    const buyer = await enquirer();
    const { inspection } = ok(await world.rep.post("/api/v1/inspections").send({ buyerId: buyer.id, estateId: world.estateId, type: "physical", scheduledAt: new Date(Date.now() + DAY_MS).toISOString() }));
    await refused(buyer.id, RemovalBlock.VisitAhead, { inspectionId: inspection.id });
    ok(await world.rep.patch(`/api/v1/inspections/${inspection.id}/status`).send({ status: "cancelled", cancelReason: "Changed their mind" }));
    expect(await blocksOf(buyer.id)).toEqual([]);
  });

  it("they are on a group day that is still ahead", async () => {
    const buyer = await enquirer();
    const { day } = ok(await world.owner.post("/api/v1/inspection-days").send({ estateId: world.estateId, startsAt: new Date(Date.now() + 3 * DAY_MS).toISOString(), meetingPoint: "Gate", inChargeUserId: world.repId }));
    ok(await world.owner.post(`/api/v1/inspection-days/${day.id}/buyers`).send({ buyers: [{ buyerId: buyer.id }] }));
    await refused(buyer.id, RemovalBlock.VisitAhead, { inspectionDayId: day.id });
  });

  it("a chat with them is being read; one that waits for a person is no reason", async () => {
    const buyer = await enquirer();
    const uploaded = ok(await world.rep.post("/api/v1/chat-imports").query({ buyerId: buyer.id, name: "c.txt" }).set("Content-Type", "application/octet-stream").send(Buffer.from("[05/12/2026, 09:14:02] Plain: Hello\n[05/12/2026, 09:15:02] Ada: Hello"))).chatImport as Json;
    expect(await blocksOf(buyer.id)).toEqual([]);
    await world.inOrg(() => ChatImport.updateOne({ _id: uploaded.id }, { $set: { status: ChatImportStatus.Reading } }));
    await refused(buyer.id, RemovalBlock.ChatOpen, { chatImportId: uploaded.id });
  });

  it("an import with them in it isn't finished", async () => {
    const buyer = await enquirer();
    const csv = `Buyer,Phone,Plot,Price,Plan,Sale date,Payment date,Amount,Reference,Notes\nPlain Again,${buyer.phoneE164},IMP-${made},5000000,Outright,2026-08-01,2026-08-01,1000000,R-${made},x\n`;
    const importId = await uploadSheet(world.owner, world.estateId, csv);
    await toTrialRun(world.owner, importId);
    await refused(buyer.id, RemovalBlock.ImportOpen, { importId });
    ok(await world.owner.post(`/api/v1/imports/${importId}/abandon`).send({}));
    expect(await blocksOf(buyer.id)).toEqual([]);
  });

  it("they paid too much: a refund first", async () => {
    const { buyer, sale } = await paidUp();
    await pay(buyer.id, 200_00, { saleId: sale.id });
    const blocks = await blocksOf(buyer.id);
    expect(blocks.length).toBeGreaterThan(0);
    expect([RemovalBlock.RefundDue, RemovalBlock.MoneyHeld]).toContain(blocks[0]);
  });
});

describe("what the law asks us to keep, by country (correction 1)", () => {
  const says = (years: number | undefined) => vi.spyOn(marketConfig, "identityRecordYears").mockReturnValue(years);

  it("not answered yet: refused in plain words for a buyer who paid, allowed for one who never did", async () => {
    says(undefined);
    const { buyer } = await paidUp();
    const seen = await removalOf(world, buyer.id);
    expect(seen.blockers).toEqual([{ block: RemovalBlock.LawNotAnswered, message: expect.stringMatching(/waiting for a lawyer's answer/) }]);
    expect((await removeBuyer(world, buyer.id)).status).toBe(409);
    ok(await world.owner.get(`/api/v1/buyers/${buyer.id}`));
    ok(await removeBuyer(world, (await enquirer()).id), 201);
  });

  it("0 years: everything at once, nothing locked", async () => {
    says(0);
    const { buyer } = await paidUp();
    expect((await removalOf(world, buyer.id)).keepUntil).toBeUndefined();
    ok(await removeBuyer(world, buyer.id), 201);
    const removal = await world.inOrg(() => BuyerRemoval.findOne({ buyerId: buyer.id }).lean());
    expect(removal).toMatchObject({ hadMoneyConfirmed: true });
    expect(removal!.locked).toBeUndefined();
    expect(removal!.eraseAt).toBeUndefined();
  });

  it("a number of years: a locked record until that day, counted from the last payment", async () => {
    says(5);
    const { buyer, payment } = await paidUp();
    const paidAt = new Date(payment.paidAt);
    const seen = await removalOf(world, buyer.id);
    expect(new Date(seen.keepUntil).getUTCFullYear()).toBe(new Date().getUTCFullYear() + 5);
    ok(await removeBuyer(world, buyer.id), 201);
    const removal = await world.inOrg(() => BuyerRemoval.findOne({ buyerId: buyer.id }).lean());
    expect(removal!.locked).toMatchObject({ name: buyer.name, phoneE164: buyer.phoneE164, senderNames: ["Payer Someone"] });
    expect(removal!.eraseAt!.getTime()).toBeGreaterThanOrEqual(paidAt.getTime() + 5 * 365 * DAY_MS);
  });

  it("money confirmed and then taken back still counts as having paid", async () => {
    const buyer = await enquirer();
    const payment = await pay(buyer.id, 500_00);
    ok(await world.owner.post(`/api/v1/payments/${payment.id}/reverse`).send({ amountMinor: 500_00, reason: "The bank took it back" }));
    expect(await removalOf(world, buyer.id)).toMatchObject({ blockers: [], keepUntil: expect.any(String) });
  });
});

describe("who may, and how it is confirmed", () => {
  it("the Owner only: a rep is refused, and another company finds nothing", async () => {
    const buyer = await enquirer();
    const at = `/api/v1/buyers/${buyer.id}/removal`;
    const { version } = await removalOf(world, buyer.id);
    const body = { name: buyer.name, version };
    expect([(await world.rep.get(at)).status, (await world.rep.post(at).send(body)).status]).toEqual([403, 403]);
    expect([(await world.outsider.get(at)).status, (await world.outsider.post(at).send(body)).status]).toEqual([404, 404]);
    ok(await world.owner.get(`/api/v1/buyers/${buyer.id}`));
  });

  it("the name must be typed as shown; capitals and spaces are forgiven", async () => {
    const buyer = await enquirer();
    expect((await removeBuyer(world, buyer.id, { name: "Someone Else" })).status).toBe(400);
    expect((await removeBuyer(world, buyer.id, { name: "" })).status).toBe(400);
    ok(await removeBuyer(world, buyer.id, { name: `  ${buyer.name.toUpperCase()} ` }), 201);
  });

  it("a buyer changed since the page was opened is looked at again first", async () => {
    const buyer = await enquirer();
    const { version } = await removalOf(world, buyer.id);
    ok(await world.rep.patch(`/api/v1/buyers/${buyer.id}`).send({ name: buyer.name, phone: buyer.phoneE164, source: buyer.source, city: "Enugu" }));
    expect((await removeBuyer(world, buyer.id, { version })).status).toBe(409);
    ok(await removeBuyer(world, buyer.id), 201);
  });

  it("two people at once: one removal", async () => {
    const buyer = await enquirer();
    const { version } = await removalOf(world, buyer.id);
    const once = () => world.owner.post(`/api/v1/buyers/${buyer.id}/removal`).send({ name: buyer.name, version });
    const statuses = (await Promise.all([once(), once(), once()])).map((res) => res.status).sort();
    expect(statuses[0]).toBe(201);
    for (const status of statuses.slice(1)) expect([404, 409]).toContain(status);
    expect(await world.inOrg(() => BuyerRemoval.countDocuments({ buyerId: buyer.id }))).toBe(1);
  });

  it("a payment recorded at the same moment: never a removed buyer whose money nobody looked at", async () => {
    for (let round = 0; round < 4; round++) {
      const buyer = await enquirer();
      const { version } = await removalOf(world, buyer.id);
      const [removed, paid] = await Promise.all([
        world.owner.post(`/api/v1/buyers/${buyer.id}/removal`).send({ name: buyer.name, version }),
        world.owner.post("/api/v1/payments").send({ method: "bank_transfer", buyerId: buyer.id, amountMinor: 700_00, paidAt: today(), senderName: "Racer Person" }),
      ]);
      // One of them won. Both would leave a payment on somebody nobody can open.
      expect([removed.status, paid.status].filter((status) => status === 201), `${removed.status} ${paid.status}`).toHaveLength(1);
    }
  });

  it("a visit booked, or a place on a group day given, at the same moment: one of the two", async () => {
    const { day } = ok(await world.owner.post("/api/v1/inspection-days").send({ estateId: world.estateId, startsAt: new Date(Date.now() + 5 * DAY_MS).toISOString(), meetingPoint: "Gate", inChargeUserId: world.repId }));
    for (let round = 0; round < 6; round++) {
      // Already past Enquiry, so booking doesn't move their stage.
      const buyer = await enquirer();
      ok(await world.rep.patch(`/api/v1/buyers/${buyer.id}/stage`).send({ stage: "negotiation" }));
      const { version } = await removalOf(world, buyer.id);
      const [removed] = await Promise.all([
        world.owner.post(`/api/v1/buyers/${buyer.id}/removal`).send({ name: buyer.name, version }),
        round % 2
          ? world.owner.post(`/api/v1/inspection-days/${day.id}/buyers`).send({ buyers: [{ buyerId: buyer.id }] })
          : world.rep.post("/api/v1/inspections").send({ buyerId: buyer.id, estateId: world.estateId, type: "physical", scheduledAt: new Date(Date.now() + DAY_MS).toISOString() }),
      ]);
      const ahead = await mongoose.connection.db!.collection("inspections").countDocuments({ buyerId: new Types.ObjectId(buyer.id) });
      expect([removed.status === 201, ahead > 0].filter(Boolean), `round ${round}: ${removed.status}, ${ahead}`).toHaveLength(1);
    }
  });

  it("a buyer already hidden with \"Remove buyer\" can have their details removed too, and stays out of the figures", async () => {
    const buyer = await enquirer();
    ok(await world.owner.delete(`/api/v1/buyers/${buyer.id}`));
    ok(await removeBuyer(world, buyer.id), 201);
    const row = await world.inOrg(() => Buyer.findOne({ _id: buyer.id }).setOptions({ withDeleted: true }).lean());
    expect(row).toMatchObject({ name: REMOVED_NAME, isDeleted: true, removedAt: expect.any(Date) });
  });

  it("a note about the whole group day that names them is shown first, and isn't changed", async () => {
    const buyer = await enquirer({ name: "Ngozichukwu Balarabe" });
    const { day } = ok(await world.owner.post("/api/v1/inspection-days").send({ estateId: world.estateId, startsAt: new Date(Date.now() - 2 * DAY_MS).toISOString(), meetingPoint: "Gate", note: "Pick up Ngozichukwu at the junction", inChargeUserId: world.repId }));
    ok(await world.owner.post(`/api/v1/inspection-days/${day.id}/buyers`).send({ buyers: [{ buyerId: buyer.id }] }));
    expect((await removalOf(world, buyer.id)).dayNotes).toEqual([{ inspectionDayId: day.id, startsAt: expect.any(String), note: "Pick up Ngozichukwu at the junction" }]);
  });
});

// The two kinds of buyer, each filled in every place, removed once; every
// line of the table in 18 §E4a is read afterwards.
describe("a removed buyer isn't a deleted buyer (18 §E4a)", () => {
  let mine: IRemovalWorld;
  let paid: IFullBuyer;
  let enquired: IFullBuyer;
  let before: { money: string; figures: Json; list: number; sales: Json[]; collections: Json; statement: Json };
  let photo: string;

  const MONEY = ["payments", "paymentstates", "paymentevents", "ledgerentries", "sales", "saleaccounts", "instalments", "scheduleversions", "issuedreceipts"];
  const money = async () => {
    const rows: Json = {};
    for (const name of MONEY) rows[name] = await mongoose.connection.db!.collection(name).find({ organizationId: new Types.ObjectId(mine.orgId) }).sort({ _id: 1 }).toArray();
    expect(rows.payments.length * rows.sales.length * rows.ledgerentries.length * rows.issuedreceipts.length).toBeGreaterThan(0);
    return JSON.stringify(rows);
  };
  const period = () => ({ from: "2026-07-01", to: today() });
  // "Overdue follow-ups" counts what waits now, so it may change; nothing else.
  const steady = (value: any): any => {
    if (Array.isArray(value)) return value.map(steady);
    if (!value || typeof value !== "object") return value;
    return Object.fromEntries(Object.entries(value).filter(([key]) => !/^(overdueFollowUps|at)$/.test(key)).map(([key, inner]) => [key, steady(inner)]));
  };
  const figures = async () => {
    const all: Json = {};
    for (const [who, agent] of [["owner", mine.owner], ["rep", mine.rep]] as const) {
      for (const page of who === "owner" ? ["sales", "collections", "reps", "sources", "ai"] : ["sales", "collections"]) all[`${who} ${page}`] = steady(ok(await agent.get(`/api/v1/metrics/${page}`).query(period())));
      for (const metric of Object.values(MetricKey).filter((key) => key !== MetricKey.OverdueFollowUps)) {
        const res = await agent.get("/api/v1/metrics/rows").query({ ...period(), metric });
        // A rate has no records behind it.
        all[`${who} rows ${metric}`] = res.status === 200 ? { count: res.body.data.count, totalMinor: res.body.data.totalMinor, rows: res.body.data.rows.length } : res.status;
      }
    }
    return all;
  };
  const mentions = (body: unknown, buyer: IFullBuyer) => {
    const text = JSON.stringify(body);
    return [...(buyer.id === "-" ? [] : [buyer.id]), ...buyer.name.split(" "), buyer.phone.slice(1), ...Object.values(buyer.words)].filter((word) => text.includes(word));
  };

  beforeAll(async () => {
    mine = await removalWorld();
    paid = await fullBuyer(mine, true);
    enquired = await fullBuyer(mine, false);
    photo = `/api/v1/files/receipts/${paid.photos[0]}`;
    expect((await mine.owner.get(photo)).status).toBe(200);
    before = {
      money: await money(),
      figures: await figures(),
      list: ok(await mine.owner.get("/api/v1/buyers")).buyers.length,
      sales: ok(await mine.owner.get("/api/v1/sales").query({ buyerId: paid.id })).sales,
      collections: ok(await mine.owner.get("/api/v1/collections")),
      statement: ok(await mine.owner.get(`/api/v1/buyers/${paid.id}/statement`).query({ asOf: today() })).statement,
    };
    ok(await removeBuyer(mine, paid.id), 201);
    ok(await removeBuyer(mine, enquired.id), 201);
    // The whole of it, both looks: what is read below is what stays.
    await buyerRemovalJobs.drain();
    await buyerRemovalJobs.drain(() => new Date(Date.now() + config.buyerRemoval.leaseMs + 1000));
  }, 120_000);

  it("the money record is the same, to the byte", async () => {
    expect(await money()).toBe(before.money);
  });

  it("every Phase 7 figure, and the count of records behind it, is the same for the Owner and the rep", async () => {
    const counted = Object.values(before.figures).filter((value: any) => value?.count > 0);
    expect(counted.length).toBeGreaterThan(5);
    expect(await figures()).toEqual(before.figures);
  });

  it("isDeleted isn't touched; only removedAt says it", async () => {
    const rows = await mine.inOrg(() => Buyer.find({ _id: { $in: [paid.id, enquired.id] } }).setOptions({ withRemoved: true }).lean());
    expect(rows.map((row) => [row.name, Boolean(row.isDeleted), row.removedAt instanceof Date])).toEqual([[REMOVED_NAME, false, true], [REMOVED_NAME, false, true]]);
  });

  it("not shown: Buyers and its counts, Today, the dashboard, search, pickers and the buyers download", async () => {
    for (const agent of [mine.owner, mine.rep]) {
      const answers = [
        ok(await agent.get("/api/v1/buyers")),
        ok(await agent.get("/api/v1/buyers").query({ search: paid.name.split(" ")[0] })),
        ok(await agent.get("/api/v1/buyers").query({ search: "Removed" })),
        ok(await agent.get("/api/v1/daily-list")),
        ok(await agent.get("/api/v1/dashboard")),
        ok(await agent.get("/api/v1/search").query({ q: paid.name })),
        ok(await agent.get("/api/v1/search").query({ q: paid.phone })),
        ok(await agent.get("/api/v1/search").query({ q: enquired.name })),
        (await agent.get("/api/v1/exports/buyers")).text,
      ];
      for (const [index, answer] of answers.entries()) for (const buyer of [paid, enquired]) expect(mentions(answer, buyer).filter((word) => index !== 4 || word !== buyer.id), `answer ${index}`).toEqual([]);
      expect(ok(await agent.get("/api/v1/search").query({ q: "Removed buyer" })).buyers).toEqual([]);
    }
    expect(ok(await mine.owner.get("/api/v1/buyers")).buyers).toHaveLength(before.list - 2);
  });

  it("not offered: a new sale, inspection, group day, message, draft, payment on no sale, or anything on their page", async () => {
    const { owner, rep, estateId } = mine;
    const unit = ok(await owner.post("/api/v1/units").send({ estateId, label: "NEW-1", type: "plot", size: { value: 500, unit: "sqm" }, priceMinor: 100_00 })).unit;
    const { day } = ok(await owner.post("/api/v1/inspection-days").send({ estateId, startsAt: new Date(Date.now() + DAY_MS).toISOString(), meetingPoint: "Gate", inChargeUserId: mine.repId }));
    for (const { id } of [paid, enquired]) {
      const at = `/api/v1/buyers/${id}`;
      const tries = [
        await owner.get(at), await rep.get(at), await owner.get(`${at}/timeline`), await owner.get(`${at}/chat-imports`), await owner.get(`${at}/imported-messages`), await owner.get(`${at}/removal`),
        await owner.get("/api/v1/inspections").query({ buyerId: id }), await owner.get(`/api/v1/daily-list/buyers/${id}`),
        await rep.post(`${at}/notes`).send({ body: "x" }), await rep.patch(at).send({ name: "Back Again", phone: "08031234567", source: "referral" }), await rep.patch(`${at}/stage`).send({ stage: "contacted" }),
        await rep.post(`${at}/message-drafts`).send({}),
        await rep.post(`${at}/messages/opened`).send({ key: crypto.randomUUID(), purpose: "follow_up", channel: "whatsapp", words: "Hello", source: "template", edited: false }),
        await rep.post("/api/v1/inspections").send({ buyerId: id, estateId, type: "physical", scheduledAt: new Date(Date.now() + DAY_MS).toISOString() }),
        await owner.post("/api/v1/sales").send({ unitId: unit.id, buyerId: id, saleDate: today(), firstDueDate: today(), terms: TERMS }),
        await owner.post("/api/v1/payments").send({ method: "cash", buyerId: id, amountMinor: 100_00, paidAt: today() }),
        await owner.delete(at),
      ];
      // A search for a buyer's inspections answers with none.
      expect(tries.map((res) => (res.status === 200 ? (res.body.data.inspections?.length ?? "shown") : res.status))).toEqual(tries.map((_, index) => (index === 6 ? expect.toBeOneOf([0, 404]) : 404)));
      const added = await owner.post(`/api/v1/inspection-days/${day.id}/buyers`).send({ buyers: [{ buyerId: id }] });
      expect(JSON.stringify(ok(await owner.get(`/api/v1/inspection-days/${day.id}`)))).not.toContain(id);
      expect(mentions(added.body, { ...paid, id: "-" })).toEqual([]);
    }
    expect((await rep.get(`/api/v1/inspections/${paid.inspectionId}`)).status).toBe(404);
    expect((await rep.get(`/api/v1/chat-imports/${paid.chatImportId}`)).status).toBe(404);
  });

  it("no reminder can ever be due to them", async () => {
    const buyer = await mine.inOrg(() => Buyer.findOne({ _id: paid.id }).setOptions({ withRemoved: true }).lean());
    expect(buyer).toMatchObject({ paymentReminders: false, salesAutomation: false });
    const owing = { isActive: true, isFullyPaid: false, instalments: [{ instalmentId: new Types.ObjectId(), sequence: 1, dueDate: "2026-01-01", amountDueMinor: 100, paidMinor: 0 }] };
    const asked = reminderEligibility({ buyer: buyer!, account: owing, pending: [], now: new Date(), timeZone: "Africa/Lagos" } as unknown as Parameters<typeof reminderEligibility>[0]);
    expect(asked).toMatchObject({ stop: ReminderStop.RemindersOff, instalments: [] });
  });

  it("sales, payments, Collections and the money downloads say \"Removed buyer\", with nothing to contact them by", async () => {
    const ref = { id: paid.id, name: REMOVED_NAME, isRemoved: true };
    // The list of one buyer's sales belongs to the buyer's own page.
    expect((await mine.owner.get("/api/v1/sales").query({ buyerId: paid.id })).status).toBe(404);
    const { sale } = ok(await mine.owner.get(`/api/v1/sales/${paid.saleId}`));
    expect(sale.buyer).toEqual(ref);
    for (const key of Object.keys(before.sales[0]).filter((key) => key !== "buyer")) expect(sale[key], key).toEqual(before.sales[0][key]);
    const answers: Json[] = [
      { sale },
      ok(await mine.owner.get(`/api/v1/sales/${paid.saleId}`)),
      ok(await mine.owner.get(`/api/v1/sales/${paid.saleId}/payments`)),
      ok(await mine.owner.get(`/api/v1/payments/${paid.paymentId}`)),
      ok(await mine.owner.get("/api/v1/collections")),
    ];
    expect(JSON.stringify(answers[1])).toContain(REMOVED_NAME);
    expect(JSON.stringify(answers[3])).toContain(REMOVED_NAME);
    for (const path of ["sales", "payments"]) {
      const csv = (await mine.owner.get(`/api/v1/exports/${path}`)).text;
      expect(csv).toContain(REMOVED_NAME);
      answers.push({ csv });
    }
    for (const [index, answer] of answers.entries()) expect(mentions(answer, { ...paid, id: "-" }), `answer ${index}`).toEqual([]);
  });

  it("a past group day still counts them, as \"Removed buyer\", and asks nobody to write to them", async () => {
    const page = ok(await mine.owner.get(`/api/v1/inspection-days/${paid.dayId}`));
    expect(page.buyers.map((row: Json) => row.buyer)).toEqual([{ id: paid.id, name: REMOVED_NAME, isRemoved: true, optedOut: false }]);
    expect(mentions(page, { ...paid, id: "-" })).toEqual([]);
    expect((await mine.owner.get(`/api/v1/inspection-days/${paid.dayId}/buyers/${paid.id}/message`).query({ purpose: "reminder" })).status).toBeGreaterThanOrEqual(400);
  });

  it("the activity log says who removed whom, by id, and never the name", async () => {
    const events = await mine.inOrg(() => AuditEvent.find({ action: AuditAction.BuyerDetailsRemoved }).lean());
    expect(events).toHaveLength(2);
    const log = ok(await mine.owner.get("/api/v1/audit-events"));
    expect(JSON.stringify(log)).toContain("buyer.details_removed");
    for (const buyer of [paid, enquired]) expect(mentions(log, { ...buyer, id: "-" })).toEqual([]);
  });

  it("an issued receipt is found by its number and prints without the name; no new one is made", async () => {
    const receipt = ok(await mine.owner.get(`/api/v1/issued-receipts/${paid.receiptId}`));
    expect(mentions(receipt, { ...paid, id: "-" })).toEqual([]);
    const number = JSON.stringify(receipt).match(/"number":"([^"]+)"/)![1];
    const found = ok(await mine.owner.get("/api/v1/search").query({ q: number }));
    expect(found.receipts).toHaveLength(1);
    expect(mentions(found, { ...paid, id: "-" })).toEqual([]);
    const file = await mine.owner.get(`/api/v1/issued-receipts/${paid.receiptId}/file`).buffer(true).parse((res, done) => {
      const parts: Buffer[] = [];
      res.on("data", (part: Buffer) => parts.push(part));
      res.on("end", () => done(null, Buffer.concat(parts)));
    });
    expect(file.status).toBe(200);
    const text = await pdfText(file.body);
    expect(text).toContain(REMOVED_NAME_ON_PAPER);
    expect(mentions(text, { ...paid, id: "-" })).toEqual([]);
    expect((await mine.owner.post(`/api/v1/payments/${paid.paymentId}/issued-receipts`).send({})).status).toBeGreaterThanOrEqual(400);
  });

  it("their statement still adds up, without the name, and there is nobody to send it to", async () => {
    const after = ok(await mine.owner.get(`/api/v1/buyers/${paid.id}/statement`).query({ asOf: today() })).statement;
    expect(after.buyer).toEqual({ id: paid.id, name: REMOVED_NAME, isRemoved: true });
    const made = ok(await mine.owner.post(`/api/v1/buyers/${paid.id}/statements`).send({ asOf: today() }), 201).statement;
    expect(made.message).toBeUndefined();
    expect(mentions(made, { ...paid, id: "-" })).toEqual([]);
    expect(after.paper.totals).toEqual(before.statement.paper.totals);
    expect(JSON.stringify(after.paper)).toContain(REMOVED_NAME_ON_PAPER);
    expect(mentions(after, { ...paid, id: "-" })).toEqual([]);
  });

  it("their receipt photo can't be opened", async () => {
    for (const agent of [mine.owner, mine.rep]) expect((await agent.get(photo)).status).toBe(410);
    expect((await mine.outsider.get(photo)).status).toBe(404);
  });

  it("their number is free for a new buyer, and nothing joins the two", async () => {
    const again = ok(await mine.owner.post("/api/v1/buyers").send({ name: "Newly Come", phone: paid.phone, source: "walk_in" })).buyer;
    expect(again.id).not.toBe(paid.id);
    expect(ok(await mine.owner.get("/api/v1/sales").query({ buyerId: again.id })).sales).toEqual([]);
  });

  it("a payment taken back afterwards: Collections shows the debt, nobody is offered to call, and paying it back works", async () => {
    ok(await mine.owner.post(`/api/v1/payments/${paid.paymentId}/reverse`).send({ amountMinor: 2_000_000_00, reason: "The bank took it back" }));
    const { overdue } = ok(await mine.owner.get("/api/v1/collections"));
    const row = (overdue.items as Json[]).find((one) => one.saleId === paid.saleId)!;
    expect(row.buyer).toEqual({ id: paid.id, name: REMOVED_NAME, isRemoved: true });
    expect(JSON.stringify(ok(await mine.owner.get("/api/v1/daily-list")))).not.toContain(paid.id);

    await mine.inOrg(() => BuyerRemoval.updateOne({ buyerId: paid.id }, { $set: { step: RemovalStep.SharedFiles, finishedAt: new Date() }, $unset: { dueAt: 1 } }));
    const { payment } = ok(await mine.owner.post("/api/v1/payments").send({ method: "cash", buyerId: paid.id, saleId: paid.saleId, amountMinor: 2_000_000_00, paidAt: today(), senderName: "New Sender", reference: "SECOND-1" }));
    ok(await mine.owner.post(`/api/v1/payments/${payment.id}/confirm`).send({}));
    expect(ok(await mine.owner.get(`/api/v1/sales/${paid.saleId}`)).sale.figures.balanceMinor).toBe(0);
    // The new sender's name must go too: the worker starts again.
    const removal = await mine.inOrg(() => BuyerRemoval.findOne({ buyerId: paid.id }).lean());
    expect(removal).toMatchObject({ step: RemovalStep.Records, dueAt: expect.any(Date) });
    expect(removal!.finishedAt).toBeUndefined();
  });
});
