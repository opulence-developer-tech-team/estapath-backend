import crypto from "crypto";
import { beforeAll, describe, expect, it } from "vitest";
import TestAgent from "supertest/lib/agent";
import { Types } from "mongoose";
import { inviteSalesRep, signUpVerified } from "../helpers/api";
import { requestContext } from "../../src/utils/requestContext";
import { zonedTime } from "../../src/utils/zonedTime";
import { scheduleGenerator } from "../../src/ledger/schedule";
import { ledgerService } from "../../src/ledger/service";
import { ILedgerActor } from "../../src/ledger/interface";
import { PaymentMethod } from "../../src/payment/enum";
import { Permission, Role } from "../../src/user/enum";
import { Sale } from "../../src/sale/entity";
import { Unit } from "../../src/unit/entity";
import { AuditEvent } from "../../src/auditEvent/entity";
import { AuditAction, AuditEntity } from "../../src/auditEvent/enum";
import { IdempotencyRecord } from "../../src/idempotency/entity";

// P4-S2: sales on the buyer's page. An Owner/Admin previews and records a
// sale (a unit of an active estate, a plan or custom terms, the sale and
// first due dates); the buyer becomes Purchased, payment reminders turn on,
// the unit is sold. The sale shows its schedule with each instalment's paid,
// owed and overdue state, the balance, credit and next due date. Plan change
// and cancellation are Owner/Admin only, with a reason. Money POSTs carry an
// Idempotency-Key.

const NAIRA = 100;
const PRICE = 10_000_000 * NAIRA;
const SCRIPT = "<img src=x onerror=alert(1)>";

let owner: TestAgent;
let ownerActor: ILedgerActor;
let orgId: string;
let rep: TestAgent;
let repId: string;
let payingRep: TestAgent;
let outsider: TestAgent;
let outsiderBuyerId: string;
let outsiderUnitId: string;
let estateId: string;
let otherEstateId: string;
let archivedEstateId: string;
let planId: string;
let otherEstatePlanId: string;
let stoppedPlanId: string;
let unitCounter = 0;
let phoneCounter = 4_100_000;

const today = () => zonedTime.calendarDate(new Date(), "Africa/Lagos");
const months = (count: number) => scheduleGenerator.addMonths(today(), count);
const key = (): string => crypto.randomUUID();
const inOrg = <T>(fn: () => PromiseLike<T>) => requestContext.runInOrganization(new Types.ObjectId(orgId), async () => await fn());

const addBuyer = async (agent: TestAgent, body: Record<string, unknown> = {}) => {
  const res = await agent.post("/api/v1/buyers").send({ name: `Sale Buyer ${++phoneCounter}`, phone: `0806${phoneCounter}`, source: "referral", ...body });
  expect(res.status, res.body.description).toBe(201);
  return res.body.data.buyer.id as string;
};
const addUnit = async (agent: TestAgent, estate = estateId, priceMinor = PRICE) => {
  const res = await agent.post("/api/v1/units").send({ estateId: estate, label: `S-${++unitCounter}`, type: "plot", size: { value: 500, unit: "sqm" }, priceMinor });
  expect(res.status, res.body.description).toBe(201);
  return res.body.data.unit.id as string;
};
const customTerms = (depositMinor: number, instalmentCount: number) => ({ depositType: "fixed", depositMinor, instalmentCount, instalmentAmountRule: "equal_split" });
const saleBody = (buyerId: string, unitId: string, extra: Record<string, unknown> = {}) => ({
  buyerId,
  unitId,
  saleDate: today(),
  firstDueDate: months(1),
  terms: customTerms(2_000_000 * NAIRA, 4),
  ...extra,
});
const createSale = (agent: TestAgent, body: Record<string, unknown>, idempotencyKey: string = key()) => agent.post("/api/v1/sales").set("Idempotency-Key", idempotencyKey).send(body);
const newSale = async (body: Record<string, unknown>) => {
  const res = await createSale(owner, body);
  expect(res.status, res.body.description).toBe(201);
  return res.body.data.sale as Record<string, any>;
};
const postWithKey = (agent: TestAgent, url: string, body: Record<string, unknown>) => agent.post(url).set("Idempotency-Key", key()).send(body);

// Payments are recorded through the ledger here; their routes come in P4-S3.
const pay = async (buyerId: string, saleId: string | undefined, amountMinor: number, paidAt = new Date()) => {
  const payment = await inOrg(() =>
    ledgerService.recordPayment(ownerActor, { amountMinor, paidAt, method: PaymentMethod.BankTransfer, buyerId, saleId, senderName: "Payer" })
  );
  await inOrg(() => ledgerService.confirm(ownerActor, { paymentId: String(payment._id) }));
  return payment;
};

beforeAll(async () => {
  const account = await signUpVerified();
  owner = account.agent;
  orgId = account.organization.id;
  ownerActor = { _id: new Types.ObjectId(account.user.id), role: Role.OwnerAdmin, permissions: [] };
  const invited = await inviteSalesRep(owner);
  rep = invited.agent;
  repId = invited.user.id;
  payingRep = (await inviteSalesRep(owner, [Permission.RecordPayments, Permission.VerifyPayments])).agent;
  estateId = (await owner.post("/api/v1/estates").send({ name: "Lekki Gardens" })).body.data.estate.id;
  otherEstateId = (await owner.post("/api/v1/estates").send({ name: "Epe Fields" })).body.data.estate.id;
  archivedEstateId = (await owner.post("/api/v1/estates").send({ name: "Closed Estate" })).body.data.estate.id;
  const plan = { name: "12 months", depositType: "percent", depositBasisPoints: 2_000, instalmentCount: 12, instalmentAmountRule: "equal_split" };
  planId = (await owner.post("/api/v1/payment-plans").send({ estateId, ...plan })).body.data.paymentPlan.id;
  otherEstatePlanId = (await owner.post("/api/v1/payment-plans").send({ estateId: otherEstateId, ...plan })).body.data.paymentPlan.id;
  stoppedPlanId = (await owner.post("/api/v1/payment-plans").send({ estateId, ...plan, name: "Old plan" })).body.data.paymentPlan.id;
  await owner.patch(`/api/v1/payment-plans/${stoppedPlanId}/active`).send({ isActive: false });

  const outside = await signUpVerified();
  outsider = outside.agent;
  outsiderBuyerId = await addBuyer(outsider);
  const outsideEstate = (await outsider.post("/api/v1/estates").send({ name: "Outside Estate" })).body.data.estate.id;
  outsiderUnitId = await addUnit(outsider, outsideEstate);
});

describe("recording a sale", () => {
  it("the preview shows the schedule and saves nothing", async () => {
    const buyerId = await addBuyer(owner);
    const unitId = await addUnit(owner);
    const res = await owner.post("/api/v1/sales/preview").send(saleBody(buyerId, unitId, { terms: undefined, paymentPlanId: planId }));
    expect(res.status, res.body.description).toBe(200);
    const { preview } = res.body.data;
    expect(preview).toMatchObject({ priceMinor: PRICE, depositMinor: 2_000_000 * NAIRA, currency: "NGN", unappliedMinor: 0, unit: { id: unitId }, estate: { name: "Lekki Gardens" } });
    expect(preview.terms).toMatchObject({ name: "12 months", paymentPlanId: planId, instalmentCount: 12 });
    expect(preview.instalments).toHaveLength(13);
    expect(preview.instalments[0]).toEqual({ sequence: 0, kind: "deposit", dueDate: today(), amountDueMinor: 2_000_000 * NAIRA });
    expect(preview.instalments[1]).toMatchObject({ sequence: 1, dueDate: months(1) });
    expect(preview.instalments.reduce((total: number, row: { amountDueMinor: number }) => total + row.amountDueMinor, 0)).toBe(PRICE);

    expect(await inOrg(() => Sale.countDocuments({ unitId }))).toBe(0);
    expect((await inOrg(() => Unit.findById(unitId).lean()))?.status).toBe("available");
  });

  it("records the sale: the unit is sold, the buyer is Purchased with payment reminders on, the sale is on the timeline and in the activity log", async () => {
    const buyerId = await addBuyer(owner, { stage: "negotiation" });
    const unitId = await addUnit(owner);
    const res = await createSale(owner, saleBody(buyerId, unitId));
    expect(res.status, res.body.description).toBe(201);
    const sale = res.body.data.sale;
    expect(sale).toMatchObject({
      buyer: { id: buyerId },
      unit: { id: unitId, label: expect.stringMatching(/^S-/) },
      estate: { id: estateId, name: "Lekki Gardens" },
      priceMinor: PRICE,
      depositMinor: 2_000_000 * NAIRA,
      currency: "NGN",
      saleDate: today(),
      status: "on_track",
      isActive: true,
      plan: { name: "Custom terms", instalmentCount: 4, firstDueDate: months(1) },
      figures: { dueMinor: PRICE, paidMinor: 0, balanceMinor: PRICE, creditMinor: 0, overdueMinor: 0, overdueCount: 0, nextDueDate: today(), nextDueMinor: 2_000_000 * NAIRA, isFullyPaid: false },
    });
    expect(sale.instalments.map((row: { state: string }) => row.state)).toEqual(["upcoming", "upcoming", "upcoming", "upcoming", "upcoming"]);
    expect(sale.instalments.map((row: { amountDueMinor: number }) => row.amountDueMinor)).toEqual([2_000_000, 2_000_000, 2_000_000, 2_000_000, 2_000_000].map((naira) => naira * NAIRA));
    expect(res.body.data).toMatchObject({ appliedMinor: 0, unappliedMinor: 0 });

    const buyer = (await owner.get(`/api/v1/buyers/${buyerId}`)).body.data.buyer;
    expect(buyer).toMatchObject({ stage: "purchased", hasSale: true, paymentReminders: true });
    expect((await inOrg(() => Unit.findById(unitId).lean()))).toMatchObject({ status: "sold", currentSaleId: new Types.ObjectId(sale.id) });
    const timeline = (await owner.get(`/api/v1/buyers/${buyerId}/timeline`)).body.data.events as { eventType: string; data: Record<string, unknown> }[];
    expect(timeline.find((event) => event.eventType === "sale_created")?.data).toMatchObject({ priceMinor: PRICE, plan: "Custom terms", instalments: 5 });
    expect(timeline.find((event) => event.eventType === "stage_changed")?.data).toMatchObject({ from: "negotiation", to: "purchased" });
    const audits = await inOrg(() => AuditEvent.find({ entity: AuditEntity.Sale, entityId: new Types.ObjectId(sale.id) }).lean());
    expect(audits.map((audit) => audit.action)).toEqual(["sale.created"]);

    // The sale page and the buyer's list read the same figures.
    const detail = (await owner.get(`/api/v1/sales/${sale.id}`)).body.data;
    expect(detail.sale).toEqual(sale);
    const list = (await owner.get(`/api/v1/sales?buyerId=${buyerId}`)).body.data;
    expect(list.sales).toEqual([sale]);
  });

  it("from a payment plan of the unit's estate; another estate's plan, a plan no longer offered, both or neither are refused", async () => {
    const buyerId = await addBuyer(owner);
    const unitId = await addUnit(owner);
    const body = (extra: Record<string, unknown>) => saleBody(buyerId, unitId, { terms: undefined, ...extra });
    expect((await createSale(owner, body({ paymentPlanId: otherEstatePlanId }))).status).toBe(404);
    expect((await createSale(owner, body({ paymentPlanId: stoppedPlanId }))).status).toBe(409);
    const neither = await createSale(owner, body({}));
    expect(neither.status).toBe(400);
    expect(neither.body.description).toBe("Choose a payment plan or enter custom terms.");
    expect((await createSale(owner, body({ paymentPlanId: planId, terms: customTerms(0, 2) }))).status).toBe(400);
    const sale = await newSale(body({ paymentPlanId: planId }));
    expect(sale.plan).toMatchObject({ name: "12 months", paymentPlanId: planId, depositBasisPoints: 2_000 });
    expect(sale.instalments).toHaveLength(13);
  });

  it("an agreed price different from the unit's list price; fixed amounts that reach the price early are refused", async () => {
    const buyerId = await addBuyer(owner);
    const unitId = await addUnit(owner);
    const early = await owner
      .post("/api/v1/sales/preview")
      .send(saleBody(buyerId, unitId, { terms: { depositType: "fixed", depositMinor: 0, instalmentCount: 4, instalmentAmountRule: "fixed_amount", instalmentAmountMinor: 4_000_000 * NAIRA } }));
    expect(early.status).toBe(400);
    expect(early.body.description).toMatch(/Use custom terms/);
    const sale = await newSale(saleBody(buyerId, unitId, { priceMinor: 9_000_000 * NAIRA }));
    expect(sale).toMatchObject({ priceMinor: 9_000_000 * NAIRA, figures: { balanceMinor: 9_000_000 * NAIRA } });
  });

  it("only an available unit of an active estate; one live sale per unit; dates must make sense", async () => {
    const buyerId = await addBuyer(owner);
    const unitId = await addUnit(owner);
    await newSale(saleBody(buyerId, unitId));
    const again = await createSale(owner, saleBody(await addBuyer(owner), unitId));
    expect(again.status).toBe(409);
    expect(again.body.description).toBe("This unit is no longer available.");

    const reserved = await addUnit(owner);
    await owner.patch(`/api/v1/units/${reserved}/status`).send({ status: "reserved" });
    expect((await createSale(owner, saleBody(buyerId, reserved))).status).toBe(409);

    const archivedUnit = await addUnit(owner, archivedEstateId);
    await owner.patch(`/api/v1/estates/${archivedEstateId}/archive`);
    const archived = await createSale(owner, saleBody(buyerId, archivedUnit));
    expect(archived.status).toBe(409);
    expect(archived.body.description).toBe("This unit's estate is archived.");

    const fresh = await addUnit(owner);
    const backwards = await createSale(owner, saleBody(buyerId, fresh, { firstDueDate: scheduleGenerator.addMonths(today(), -1) }));
    expect(backwards.status).toBe(400);
    expect(backwards.body.description).toBe("The first due date can't be before the sale date.");
    expect((await createSale(owner, saleBody(buyerId, fresh, { saleDate: "15/01/2026" }))).status).toBe(400);
    expect((await createSale(owner, saleBody(buyerId, fresh, { priceMinor: 0 }))).status).toBe(400);
    expect((await createSale(owner, saleBody(buyerId, fresh, { priceMinor: 10.5 }))).status).toBe(400);
  });

  it("two sales of one unit at the same moment: exactly one succeeds", async () => {
    const unitId = await addUnit(owner);
    const [first, second] = await Promise.all([createSale(owner, saleBody(await addBuyer(owner), unitId)), createSale(owner, saleBody(await addBuyer(owner), unitId))]);
    expect([first.status, second.status].sort()).toEqual([201, 409]);
    expect(await inOrg(() => Sale.countDocuments({ unitId }))).toBe(1);
  });
});

describe("Idempotency-Key on money POSTs", () => {
  it("a retry with the same key and request returns the first answer and records nothing twice", async () => {
    const buyerId = await addBuyer(owner);
    const unitId = await addUnit(owner);
    const idempotencyKey = key();
    const first = await createSale(owner, saleBody(buyerId, unitId), idempotencyKey);
    expect(first.status).toBe(201);
    const retry = await createSale(owner, saleBody(buyerId, unitId), idempotencyKey);
    expect(retry.status).toBe(201);
    expect(retry.headers["idempotent-replayed"]).toBe("true");
    expect(retry.body).toEqual(first.body);
    expect(await inOrg(() => Sale.countDocuments({ unitId }))).toBe(1);
  });

  it("the same key for a different request is refused; no key, or a malformed one, is refused", async () => {
    const buyerId = await addBuyer(owner);
    const unitId = await addUnit(owner);
    const idempotencyKey = key();
    expect((await createSale(owner, saleBody(buyerId, unitId), idempotencyKey)).status).toBe(201);
    const other = await createSale(owner, saleBody(buyerId, await addUnit(owner)), idempotencyKey);
    expect(other.status).toBe(422);
    expect(other.body.description).toBe("This Idempotency-Key was already used for a different request.");

    const fresh = await addUnit(owner);
    const missing = await owner.post("/api/v1/sales").unset("Idempotency-Key").send(saleBody(buyerId, fresh));
    expect(missing.status).toBe(400);
    expect(missing.body.description).toMatch(/Idempotency-Key/);
    expect((await createSale(owner, saleBody(buyerId, fresh), "short")).status).toBe(400);
    expect((await createSale(owner, saleBody(buyerId, fresh), "x".repeat(16) + "$ne")).status).toBe(400);
    expect(await inOrg(() => Sale.countDocuments({ unitId: fresh }))).toBe(0);
  });

  it("a failed request is forgotten, so the same key can be tried again", async () => {
    const buyerId = await addBuyer(owner);
    const unitId = await addUnit(owner);
    await owner.patch(`/api/v1/units/${unitId}/status`).send({ status: "reserved" });
    const idempotencyKey = key();
    expect((await createSale(owner, saleBody(buyerId, unitId), idempotencyKey)).status).toBe(409);
    await owner.patch(`/api/v1/units/${unitId}/status`).send({ status: "available" });
    expect((await createSale(owner, saleBody(buyerId, unitId), idempotencyKey)).status).toBe(201);
  });

  it("two requests with one key at the same moment: one sale; the other waits for it or is told it's in progress", async () => {
    const buyerId = await addBuyer(owner);
    const unitId = await addUnit(owner);
    const idempotencyKey = key();
    const answers = await Promise.all([createSale(owner, saleBody(buyerId, unitId), idempotencyKey), createSale(owner, saleBody(buyerId, unitId), idempotencyKey)]);
    expect(answers.map((res) => res.status).sort()).toEqual(answers.some((res) => res.status === 409) ? [201, 409] : [201, 201]);
    expect(await inOrg(() => Sale.countDocuments({ unitId }))).toBe(1);
  });

  it("keys belong to their user and organisation, and expire after 48 hours", async () => {
    const idempotencyKey = key();
    expect((await createSale(owner, saleBody(await addBuyer(owner), await addUnit(owner)), idempotencyKey)).status).toBe(201);
    // Another organisation's owner may use the same key for their own sale.
    const outsideEstate = (await outsider.post("/api/v1/estates").send({ name: "Outside Two" })).body.data.estate.id;
    expect((await createSale(outsider, saleBody(outsiderBuyerId, await addUnit(outsider, outsideEstate)), idempotencyKey)).status).toBe(201);
    // Each organisation sees only its own record of the key.
    expect(await inOrg(() => IdempotencyRecord.countDocuments({ key: idempotencyKey }))).toBe(1);
    expect(await IdempotencyRecord.collection.countDocuments({ key: idempotencyKey })).toBe(2);
    const indexes = await IdempotencyRecord.collection.indexes();
    expect(indexes.find((index) => index.name === "idempotency_ttl")?.expireAfterSeconds).toBe(48 * 60 * 60);
    expect(indexes.some((index) => index.unique && JSON.stringify(index.key) === JSON.stringify({ organizationId: 1, userId: 1, key: 1 }))).toBe(true);
  });
});

describe("the schedule's state from the ledger", () => {
  it("paid, part paid and overdue instalments; balance, next due date; the buyer moves to Paying instalments and Fully paid", async () => {
    const buyerId = await addBuyer(owner);
    const unitId = await addUnit(owner, estateId, 4_000_000 * NAIRA);
    // Sold three months ago: the deposit and two instalments are overdue, the
    // third falls due today.
    const sale = await newSale(saleBody(buyerId, unitId, { saleDate: months(-3), firstDueDate: months(-2), terms: customTerms(1_000_000 * NAIRA, 3) }));
    expect(sale.status).toBe("overdue");
    expect(sale.instalments.map((row: { state: string }) => row.state)).toEqual(["overdue", "overdue", "overdue", "upcoming"]);
    expect(sale.figures).toMatchObject({ overdueMinor: 3_000_000 * NAIRA, overdueCount: 3, overdueSince: months(-3), nextDueDate: today() });

    // ₦1,500,000 pays the deposit and half of instalment 1.
    await pay(buyerId, sale.id, 1_500_000 * NAIRA);
    const part = (await owner.get(`/api/v1/sales/${sale.id}`)).body.data.sale;
    expect(part.instalments.map((row: { state: string }) => row.state)).toEqual(["paid", "overdue", "overdue", "upcoming"]);
    expect(part.instalments[1]).toMatchObject({ paidMinor: 500_000 * NAIRA, owedMinor: 500_000 * NAIRA });
    expect(part.figures).toMatchObject({ paidMinor: 1_500_000 * NAIRA, balanceMinor: 2_500_000 * NAIRA, overdueMinor: 1_500_000 * NAIRA, overdueSince: months(-2) });
    expect((await owner.get(`/api/v1/buyers/${buyerId}`)).body.data.buyer.stage).toBe("paying_instalments");

    // Catching up: the instalments due so far, and part of the next one.
    await pay(buyerId, sale.id, 2_000_000 * NAIRA);
    const caught = (await owner.get(`/api/v1/sales/${sale.id}`)).body.data.sale;
    expect(caught.status).toBe("on_track");
    expect(caught.instalments.map((row: { state: string }) => row.state)).toEqual(["paid", "paid", "paid", "part_paid"]);
    expect(caught.figures).toMatchObject({ overdueMinor: 0, nextDueDate: today(), nextDueMinor: 500_000 * NAIRA });

    // ₦700,000 more: ₦200,000 over the price is held as credit.
    await pay(buyerId, sale.id, 700_000 * NAIRA);
    const paid = (await owner.get(`/api/v1/sales/${sale.id}`)).body.data.sale;
    expect(paid).toMatchObject({ status: "fully_paid", figures: { balanceMinor: 0, creditMinor: 200_000 * NAIRA, isFullyPaid: true } });
    expect(paid.figures.nextDueDate).toBeUndefined();
    expect((await owner.get(`/api/v1/buyers/${buyerId}`)).body.data.buyer.stage).toBe("fully_paid");
  });
});

describe("changing the plan", () => {
  it("preview, then change with a reason: paid instalments are kept, the rest rescheduled; on the timeline and in the activity log", async () => {
    const buyerId = await addBuyer(owner);
    const sale = await newSale(saleBody(buyerId, await addUnit(owner)));
    await pay(buyerId, sale.id, 2_000_000 * NAIRA);

    const change = { priceMinor: 11_000_000 * NAIRA, firstDueDate: months(2), terms: customTerms(0, 3) };
    const preview = await owner.post(`/api/v1/sales/${sale.id}/plan-change/preview`).send(change);
    expect(preview.status, preview.body.description).toBe(200);
    expect(preview.body.data.preview).toMatchObject({ priceMinor: 11_000_000 * NAIRA, depositMinor: 2_000_000 * NAIRA, keptDueMinor: 2_000_000 * NAIRA, creditMinor: 0 });
    expect(preview.body.data.preview.kept).toEqual([{ sequence: 0, dueDate: today(), amountDueMinor: 2_000_000 * NAIRA, paidMinor: 2_000_000 * NAIRA }]);
    expect(preview.body.data.preview.instalments.map((row: { amountDueMinor: number }) => row.amountDueMinor)).toEqual([3_000_000, 3_000_000, 3_000_000].map((naira) => naira * NAIRA));
    expect((await owner.get(`/api/v1/sales/${sale.id}`)).body.data.sale.priceMinor).toBe(PRICE);

    const noReason = await postWithKey(owner, `/api/v1/sales/${sale.id}/plan-change`, change);
    expect(noReason.status).toBe(400);
    expect(noReason.body.description).toBe("Please say why the plan is changing.");
    const res = await postWithKey(owner, `/api/v1/sales/${sale.id}/plan-change`, { ...change, reason: `Corner plot premium ${SCRIPT}` });
    expect(res.status, res.body.description).toBe(200);
    const changed = res.body.data.sale;
    expect(changed).toMatchObject({ priceMinor: 11_000_000 * NAIRA, figures: { paidMinor: 2_000_000 * NAIRA, balanceMinor: 9_000_000 * NAIRA } });
    expect(changed.instalments.map((row: { sequence: number; state: string }) => [row.sequence, row.state])).toEqual([
      [0, "paid"],
      [1, "upcoming"],
      [2, "upcoming"],
      [3, "upcoming"],
    ]);
    const timeline = (await owner.get(`/api/v1/buyers/${buyerId}/timeline`)).body.data.events as { eventType: string; data: Record<string, unknown> }[];
    // Plain text, as typed.
    expect(timeline.find((event) => event.eventType === "sale_plan_changed")?.data).toMatchObject({ reason: `Corner plot premium ${SCRIPT}` });
    const audits = await inOrg(() => AuditEvent.find({ entity: AuditEntity.Sale, entityId: new Types.ObjectId(sale.id) }).sort({ createdAt: 1 }).lean());
    expect(audits.map((audit) => audit.action)).toEqual(["sale.created", "sale.plan_changed"]);
  });

  it("refuses a price below what is already paid on instalments, and a cancelled sale", async () => {
    const buyerId = await addBuyer(owner);
    const sale = await newSale(saleBody(buyerId, await addUnit(owner)));
    await pay(buyerId, sale.id, 2_000_000 * NAIRA);
    const below = await owner.post(`/api/v1/sales/${sale.id}/plan-change/preview`).send({ priceMinor: 1_000_000 * NAIRA, firstDueDate: months(1), terms: customTerms(0, 2) });
    expect(below.status).toBe(400);
    expect(below.body.description).toBe("The new price can't be less than the instalments that already have money on them.");
  });
});

describe("cancelling a sale", () => {
  it("needs a reason; for the buyer's only sale, where the buyer goes (Lost needs a reason); the unit is available again", async () => {
    const buyerId = await addBuyer(owner);
    const unitId = await addUnit(owner);
    const sale = await newSale(saleBody(buyerId, unitId));
    await pay(buyerId, sale.id, 500_000 * NAIRA);
    const url = `/api/v1/sales/${sale.id}/cancel`;

    expect((await postWithKey(owner, url, { buyerStage: "negotiation" })).body.description).toBe("Please say why the sale is cancelled.");
    const noStage = await postWithKey(owner, url, { reason: "Buyer withdrew" });
    expect(noStage.status).toBe(400);
    expect(noStage.body.description).toBe("This is the buyer's only sale: choose where they go, Negotiation or Lost.");
    expect((await postWithKey(owner, url, { reason: "Buyer withdrew", buyerStage: "lost" })).status).toBe(400);
    expect((await postWithKey(owner, url, { reason: "Buyer withdrew", buyerStage: "negotiation", lostReason: "price" })).status).toBe(400);
    expect((await inOrg(() => Sale.findById(sale.id).lean()))?.isActive).toBe(true);

    const res = await postWithKey(owner, url, { reason: "Buyer withdrew", buyerStage: "lost", lostReason: "price" });
    expect(res.status, res.body.description).toBe(200);
    // The money paid stays on record for the refund screen.
    expect(res.body.data.sale).toMatchObject({ status: "cancelled", isActive: false, cancelReason: "Buyer withdrew", figures: { paidMinor: 500_000 * NAIRA } });
    expect((await owner.get(`/api/v1/buyers/${buyerId}`)).body.data.buyer).toMatchObject({ stage: "lost", lostReason: "price", hasSale: false, paymentReminders: false });
    expect((await inOrg(() => Unit.findById(unitId).lean()))?.status).toBe("available");
    expect((await inOrg(() => Unit.findById(unitId).lean()))?.currentSaleId).toBeUndefined();

    const twice = await postWithKey(owner, url, { reason: "Again", buyerStage: "negotiation" });
    expect(twice.status).toBe(409);
    expect(twice.body.description).toBe("This sale is already cancelled.");
    // The unit can be sold again.
    await newSale(saleBody(await addBuyer(owner), unitId));
  });

  it("with another active sale the buyer keeps their sale stage, and no stage is asked for", async () => {
    const buyerId = await addBuyer(owner);
    const first = await newSale(saleBody(buyerId, await addUnit(owner)));
    await newSale(saleBody(buyerId, await addUnit(owner)));
    const res = await postWithKey(owner, `/api/v1/sales/${first.id}/cancel`, { reason: "Swapped plots" });
    expect(res.status, res.body.description).toBe(200);
    expect((await owner.get(`/api/v1/buyers/${buyerId}`)).body.data.buyer).toMatchObject({ stage: "purchased", hasSale: true });
    const list = (await owner.get(`/api/v1/sales?buyerId=${buyerId}`)).body.data.sales as { status: string }[];
    expect(list.map((row) => row.status)).toEqual(["on_track", "cancelled"]);
  });

  it("nothing on a cancelled sale is overdue or due next, today or in the past view after it was cancelled (P4-S5)", async () => {
    // Sold 3 months ago with instalments from 2 months ago and nothing paid:
    // the deposit and the first instalments are overdue until it is cancelled.
    const buyerId = await addBuyer(owner);
    const sale = await newSale(saleBody(buyerId, await addUnit(owner), { saleDate: months(-3), firstDueDate: months(-2) }));
    const before = (await owner.get(`/api/v1/sales/${sale.id}`)).body.data.sale;
    expect(before.status).toBe("overdue");
    expect(before.figures.overdueMinor).toBeGreaterThan(0);

    const res = await postWithKey(owner, `/api/v1/sales/${sale.id}/cancel`, { reason: "Buyer withdrew", buyerStage: "negotiation" });
    expect(res.status, res.body.description).toBe(200);
    const after = (await owner.get(`/api/v1/sales/${sale.id}`)).body.data.sale;
    expect(after.status).toBe("cancelled");
    expect(after.figures).toMatchObject({ overdueMinor: 0, overdueCount: 0, balanceMinor: PRICE });
    expect(after.figures.overdueSince).toBeUndefined();
    expect(after.figures.nextDueDate).toBeUndefined();
    expect(after.figures.nextDueMinor).toBeUndefined();
    expect((after.instalments as { state: string }[]).map((row) => row.state)).not.toContain("overdue");

    // As of today it was already cancelled; as of yesterday it was still active and overdue.
    const position = async (asOf: string) => (await owner.get(`/api/v1/sales/${sale.id}/position?asOf=${asOf}`)).body.data.position;
    const now = await position(today());
    expect(now).toMatchObject({ overdueMinor: 0 });
    expect(now.nextDueDate).toBeUndefined();
    expect((now.instalments as { isOverdue: boolean }[]).some((row) => row.isOverdue)).toBe(false);
    const yesterday = await position(zonedTime.addCalendarDays(today(), -1));
    expect(yesterday.overdueMinor).toBe(before.figures.overdueMinor);
  });
});

describe("unapplied money (Q23)", () => {
  it("money held on a buyer with no sale is offered when the sale is made, and applied if chosen", async () => {
    const buyerId = await addBuyer(owner);
    await pay(buyerId, undefined, 2_500_000 * NAIRA);
    const unitId = await addUnit(owner);
    const preview = (await owner.post("/api/v1/sales/preview").send(saleBody(buyerId, unitId))).body.data.preview;
    expect(preview.unappliedMinor).toBe(2_500_000 * NAIRA);
    const res = await createSale(owner, saleBody(buyerId, unitId, { applyUnapplied: true }));
    expect(res.status, res.body.description).toBe(201);
    expect(res.body.data).toMatchObject({ appliedMinor: 2_500_000 * NAIRA, unappliedMinor: 0 });
    expect(res.body.data.sale.figures).toMatchObject({ paidMinor: 2_500_000 * NAIRA, balanceMinor: 7_500_000 * NAIRA });
    expect((await owner.get(`/api/v1/buyers/${buyerId}`)).body.data.buyer.stage).toBe("paying_instalments");
  });

  it("the buyer's sales list names the payments holding money on the buyer, for the buyer page", async () => {
    const buyerId = await addBuyer(owner, { assignedUserId: repId });
    const first = await pay(buyerId, undefined, 600_000 * NAIRA);
    const second = await pay(buyerId, undefined, 400_000 * NAIRA);
    const list = (await owner.get(`/api/v1/sales?buyerId=${buyerId}`)).body.data;
    expect(list.sales).toEqual([]);
    expect(list.unappliedMinor).toBe(1_000_000 * NAIRA);
    const held = list.heldPayments as { id: string; unappliedMinor: number; paidAt: string }[];
    expect(held.map((row) => row.id).sort()).toEqual([String(first._id), String(second._id)].sort());
    expect(held.map((row) => row.unappliedMinor).sort((a, b) => a - b)).toEqual([400_000 * NAIRA, 600_000 * NAIRA]);
    expect(held.every((row) => typeof row.paidAt === "string")).toBe(true);
    // The rep the buyer is assigned to sees the same; another company sees nothing.
    expect((await rep.get(`/api/v1/sales?buyerId=${buyerId}`)).body.data.heldPayments).toHaveLength(2);
    expect((await outsider.get(`/api/v1/sales?buyerId=${buyerId}`)).status).toBe(404);
    // Once applied to a sale, nothing is held.
    await createSale(owner, saleBody(buyerId, await addUnit(owner), { applyUnapplied: true }));
    const after = (await owner.get(`/api/v1/sales?buyerId=${buyerId}`)).body.data;
    expect(after).toMatchObject({ unappliedMinor: 0, heldPayments: [] });
  });

  it("left on the buyer at sale creation, it can be applied to the sale later, by an Owner/Admin, for the amount they saw", async () => {
    const buyerId = await addBuyer(owner, { assignedUserId: repId });
    await pay(buyerId, undefined, 1_000_000 * NAIRA);
    const sale = await newSale(saleBody(buyerId, await addUnit(owner)));
    const detail = (await owner.get(`/api/v1/sales/${sale.id}`)).body.data;
    expect(detail).toMatchObject({ unappliedMinor: 1_000_000 * NAIRA, sale: { figures: { paidMinor: 0 } } });

    const url = `/api/v1/sales/${sale.id}/apply-unapplied`;
    expect((await postWithKey(rep, url, { expectedMinor: 1_000_000 * NAIRA })).status).toBe(403);
    const stale = await postWithKey(owner, url, { expectedMinor: 900_000 * NAIRA });
    expect(stale.status).toBe(409);
    expect(stale.body.description).toBe("The buyer's unapplied money has changed. Reload to see the new amount.");
    const res = await postWithKey(owner, url, { expectedMinor: 1_000_000 * NAIRA });
    expect(res.status, res.body.description).toBe(200);
    expect(res.body.data).toMatchObject({ appliedMinor: 1_000_000 * NAIRA, unappliedMinor: 0, sale: { figures: { paidMinor: 1_000_000 * NAIRA } } });
    const timeline = (await owner.get(`/api/v1/buyers/${buyerId}/timeline`)).body.data.events as { eventType: string }[];
    expect(timeline.map((event) => event.eventType)).toContain("unapplied_applied");
    const none = await postWithKey(owner, url, { expectedMinor: 1 });
    expect(none.status).toBe(409);
    expect(none.body.description).toBe("This buyer has no unapplied money.");
  });
});

describe("who may do what", () => {
  it("sales reps, with or without payment permissions, can't preview, record, change, cancel or apply money", async () => {
    const buyerId = await addBuyer(owner, { assignedUserId: repId });
    const unitId = await addUnit(owner);
    const sale = await newSale(saleBody(buyerId, unitId));
    const change = { priceMinor: PRICE, firstDueDate: months(1), terms: customTerms(0, 2), reason: "Rep tries" };
    for (const agent of [rep, payingRep]) {
      const fresh = await addUnit(owner);
      expect((await agent.post("/api/v1/sales/preview").send(saleBody(buyerId, fresh))).status).toBe(403);
      expect((await createSale(agent, saleBody(buyerId, fresh))).status).toBe(403);
      expect((await agent.post(`/api/v1/sales/${sale.id}/plan-change/preview`).send({ ...change, reason: undefined })).status).toBe(403);
      expect((await postWithKey(agent, `/api/v1/sales/${sale.id}/plan-change`, change)).status).toBe(403);
      expect((await postWithKey(agent, `/api/v1/sales/${sale.id}/cancel`, { reason: "Rep tries", buyerStage: "negotiation" })).status).toBe(403);
    }
    expect((await inOrg(() => Sale.findById(sale.id).lean()))).toMatchObject({ isActive: true, priceMinor: PRICE });
  });

  it("a rep reads the sales of their own buyers only; another buyer's sale answers 404", async () => {
    const mine = await addBuyer(owner, { assignedUserId: repId });
    const notMine = await addBuyer(owner);
    const mySale = await newSale(saleBody(mine, await addUnit(owner)));
    const otherSale = await newSale(saleBody(notMine, await addUnit(owner)));
    expect((await rep.get(`/api/v1/sales/${mySale.id}`)).status).toBe(200);
    expect((await rep.get(`/api/v1/sales?buyerId=${mine}`)).body.data.sales).toHaveLength(1);
    const hidden = await rep.get(`/api/v1/sales/${otherSale.id}`);
    expect(hidden.status).toBe(404);
    expect(hidden.body.description).toBe("Sale not found.");
    expect((await rep.get(`/api/v1/sales?buyerId=${notMine}`)).status).toBe(404);
  });

  it("another organisation's sales, buyers, units and plans answer 404, and nothing changes", async () => {
    const buyerId = await addBuyer(owner);
    const unitId = await addUnit(owner);
    const sale = await newSale(saleBody(buyerId, unitId));
    const change = { priceMinor: PRICE, firstDueDate: months(1), terms: customTerms(0, 2), reason: "Outsider" };
    expect((await outsider.get(`/api/v1/sales/${sale.id}`)).status, "call 1").toBe(404);
    expect((await outsider.get(`/api/v1/sales?buyerId=${buyerId}`)).status, "call 2").toBe(404);
    expect((await outsider.post(`/api/v1/sales/${sale.id}/plan-change/preview`).send({ ...change, reason: undefined })).status, "call 3").toBe(404);
    expect((await postWithKey(outsider, `/api/v1/sales/${sale.id}/plan-change`, change)).status, "call 4").toBe(404);
    expect((await postWithKey(outsider, `/api/v1/sales/${sale.id}/cancel`, { reason: "Outsider", buyerStage: "negotiation" })).status, "call 5").toBe(404);
    expect((await postWithKey(outsider, `/api/v1/sales/${sale.id}/apply-unapplied`, { expectedMinor: 1 })).status, "call 6").toBe(404);
    // Their own sale with this organisation's buyer, unit or plan.
    const outsideEstate = (await outsider.post("/api/v1/estates").send({ name: "Outside Three" })).body.data.estate.id;
    const theirUnit = await addUnit(outsider, outsideEstate);
    expect((await createSale(outsider, saleBody(buyerId, theirUnit))).status, "call 7").toBe(404);
    expect((await createSale(outsider, saleBody(outsiderBuyerId, await addUnit(owner)))).status, "call 8").toBe(404);
    expect((await createSale(outsider, saleBody(outsiderBuyerId, theirUnit, { terms: undefined, paymentPlanId: planId }))).status, "call 9").toBe(404);
    // And this organisation can't use theirs.
    expect((await createSale(owner, saleBody(outsiderBuyerId, await addUnit(owner)))).status, "call 10").toBe(404);
    expect((await createSale(owner, saleBody(buyerId, outsiderUnitId))).status, "call 11").toBe(404);
    expect((await inOrg(() => Sale.findById(sale.id).lean()))).toMatchObject({ isActive: true, priceMinor: PRICE });
  });

  it("text that looks like script comes back as plain text; operators and unknown keys are refused", async () => {
    const buyerId = await addBuyer(owner);
    const sale = await newSale(saleBody(buyerId, await addUnit(owner), { terms: { ...customTerms(0, 2), name: `${SCRIPT} terms` } }));
    expect(sale.plan.name).toBe(`${SCRIPT} terms`);
    const cancelled = await postWithKey(owner, `/api/v1/sales/${sale.id}/cancel`, { reason: SCRIPT, buyerStage: "negotiation" });
    expect(cancelled.body.data.sale.cancelReason).toBe(SCRIPT);

    const unitId = await addUnit(owner);
    for (const bad of [{ buyerId: { $ne: null } }, { unitId: { $gt: "" } }, { priceMinor: { $gt: 0 } }, { saleDate: { $ne: "" } }, { terms: { $where: "1" } }, { paymentPlanId: { $ne: null }, terms: undefined }, { unexpected: 1 }]) {
      expect((await createSale(owner, saleBody(buyerId, unitId, bad))).status, JSON.stringify(bad)).toBe(400);
    }
    expect((await owner.get("/api/v1/sales?buyerId[$ne]=x")).status).toBe(400);
    expect((await owner.get("/api/v1/sales")).status).toBe(400);
    expect((await owner.get("/api/v1/sales/not-an-id")).status).toBe(400);
  });

  it("refuses signed-out requests", async () => {
    const { newAgent } = await import("../helpers/api");
    const anonymous = newAgent();
    expect((await anonymous.get(`/api/v1/sales?buyerId=${new Types.ObjectId()}`)).status).toBe(401);
    expect((await anonymous.post("/api/v1/sales").set("Idempotency-Key", key()).send({})).status).toBe(401);
  });
});

describe("moving money between instalments (Q28)", () => {
  // ₦10,000,000: deposit ₦2,000,000, then 4 × ₦2,000,000. ₦3,000,000 paid:
  // the deposit in full and ₦1,000,000 of instalment 1.
  const setUp = async () => {
    const buyerId = await addBuyer(owner, { assignedUserId: repId });
    const sale = await newSale(saleBody(buyerId, await addUnit(owner)));
    await pay(buyerId, sale.id, 3_000_000 * NAIRA);
    const ids = (sale.instalments as { id: string }[]).map((row) => row.id);
    return { buyerId, saleId: sale.id as string, ids, url: `/api/v1/sales/${sale.id}/reallocate` };
  };
  const paidOn = async (saleId: string) =>
    ((await owner.get(`/api/v1/sales/${saleId}`)).body.data.sale.instalments as { paidMinor: number }[]).map((row) => row.paidMinor / NAIRA);

  it("an Owner/Admin moves money from one instalment to another, with a reason; the timeline and audit log say so", async () => {
    const { buyerId, saleId, ids, url } = await setUp();
    expect(await paidOn(saleId)).toEqual([2_000_000, 1_000_000, 0, 0, 0]);
    const res = await postWithKey(owner, url, { fromInstalmentId: ids[0], toInstalmentId: ids[2], amountMinor: 500_000 * NAIRA, reason: "The buyer asked for it to count towards March" });
    expect(res.status, res.body.description).toBe(200);
    // Deposit ₦1,500,000 (part paid), instalment 1 ₦1,000,000, instalment 2 ₦500,000; paid and balance unchanged.
    expect((res.body.data.sale.instalments as { paidMinor: number }[]).map((row) => row.paidMinor / NAIRA)).toEqual([1_500_000, 1_000_000, 500_000, 0, 0]);
    expect(res.body.data.sale.figures).toMatchObject({ paidMinor: 3_000_000 * NAIRA, balanceMinor: 7_000_000 * NAIRA });
    const timeline = (await owner.get(`/api/v1/buyers/${buyerId}/timeline`)).body.data.events as { eventType: string; data: Record<string, unknown> }[];
    expect(timeline.find((event) => event.eventType === "sale_reallocated")?.data).toMatchObject({ fromSequence: 0, toSequence: 2, amountMinor: 500_000 * NAIRA, reason: "The buyer asked for it to count towards March" });
    const audit = await inOrg(() => AuditEvent.findOne({ entity: AuditEntity.Sale, entityId: new Types.ObjectId(saleId), action: AuditAction.SaleReallocated }).lean());
    expect(audit?.details).toMatchObject({ amountMinor: 500_000 * NAIRA });
  });

  it("refuses more than was paid on the first, more than the second still owes, the same instalment, and no reason; nothing changes", async () => {
    const { saleId, ids, url } = await setUp();
    const tooMuchFrom = await postWithKey(owner, url, { fromInstalmentId: ids[1], toInstalmentId: ids[2], amountMinor: 1_000_001 * NAIRA, reason: "Too much" });
    expect(tooMuchFrom.status).toBe(409);
    expect(tooMuchFrom.body.description).toBe("That is more than has been paid on the first instalment.");
    const tooMuchTo = await postWithKey(owner, url, { fromInstalmentId: ids[0], toInstalmentId: ids[1], amountMinor: 1_500_000 * NAIRA, reason: "Too much" });
    expect(tooMuchTo.status).toBe(409);
    expect(tooMuchTo.body.description).toBe("That is more than the second instalment still owes.");
    expect((await postWithKey(owner, url, { fromInstalmentId: ids[0], toInstalmentId: ids[0], amountMinor: NAIRA, reason: "Same" })).status).toBe(400);
    const noReason = await postWithKey(owner, url, { fromInstalmentId: ids[0], toInstalmentId: ids[2], amountMinor: NAIRA });
    expect(noReason.status).toBe(400);
    expect(noReason.body.description).toBe("Please say why the money is being moved.");
    expect(await paidOn(saleId)).toEqual([2_000_000, 1_000_000, 0, 0, 0]);
  });

  it("is for an Owner/Admin only, inside their own company; operators, unknown keys and a script are refused", async () => {
    const { saleId, ids, url } = await setUp();
    const body = { fromInstalmentId: ids[0], toInstalmentId: ids[2], amountMinor: NAIRA, reason: "Moving it" };
    expect((await postWithKey(rep, url, body)).status).toBe(403);
    expect((await postWithKey(payingRep, url, body)).status).toBe(403);
    expect((await postWithKey(outsider, url, body)).status).toBe(404);
    expect((await postWithKey(owner, url, { ...body, amountMinor: { $gt: 0 } })).status).toBe(400);
    expect((await postWithKey(owner, url, { ...body, fromInstalmentId: { $ne: null } })).status).toBe(400);
    expect((await postWithKey(owner, url, { ...body, saleId: ids[0] })).status).toBe(400);
    expect((await owner.post(url).unset("Idempotency-Key").send(body)).status).toBe(400);
    const scripted = await postWithKey(owner, url, { ...body, reason: SCRIPT });
    expect(scripted.status, scripted.body.description).toBe(200);
    expect(await paidOn(saleId)).toEqual([1_999_999, 1_000_000, 1, 0, 0]);
  });

  it("the same Idempotency-Key moves the money once", async () => {
    const { saleId, ids, url } = await setUp();
    const idempotencyKey = key();
    const body = { fromInstalmentId: ids[1], toInstalmentId: ids[3], amountMinor: 250_000 * NAIRA, reason: "Once only" };
    const [a, b] = [await owner.post(url).set("Idempotency-Key", idempotencyKey).send(body), await owner.post(url).set("Idempotency-Key", idempotencyKey).send(body)];
    expect([a.status, b.status]).toEqual([200, 200]);
    expect(await paidOn(saleId)).toEqual([2_000_000, 750_000, 0, 250_000, 0]);
  });
});
