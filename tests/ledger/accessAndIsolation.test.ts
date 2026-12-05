import { beforeAll, describe, expect, it } from "vitest";
import { Types } from "mongoose";
import { createLedgerWorld, equalTerms, ILedgerWorld, naira } from "../helpers/ledger";
import { ledgerService } from "../../src/ledger/service";
import { ledgerHistory } from "../../src/ledger/history";
import { HistoryView } from "../../src/ledger/enum";
import { ILedgerActor } from "../../src/ledger/interface";
import { PaymentMethod } from "../../src/payment/enum";
import { Payment } from "../../src/payment/entity";
import { PaymentEvent } from "../../src/paymentEvent/entity";
import { PaymentState } from "../../src/paymentState/entity";
import { PaymentParty } from "../../src/paymentParty/entity";
import { StoredFile } from "../../src/storedFile/entity";
import { storedFileService } from "../../src/storedFile/service";
import { LedgerEntry } from "../../src/ledgerEntry/entity";
import { LedgerEntryType } from "../../src/ledgerEntry/enum";
import { Sale } from "../../src/sale/entity";
import { SaleAccount } from "../../src/saleAccount/entity";
import { ScheduleVersion } from "../../src/scheduleVersion/entity";
import { Instalment } from "../../src/instalment/entity";
import { CancelBuyerStage } from "../../src/sale/enum";
import { Permission, Role } from "../../src/user/enum";
import { TenantViolationError } from "../../src/utils/error";

// Who may do what (Q15, Q22, Q24, Q25, Q26, Q28), and two organisations that
// can never see or touch each other's money (spec §8a.5). The HTTP routes
// arrive in P4-S2/S3 with their own security tests; these test the service
// and the data layer.

let a: ILedgerWorld;
let b: ILedgerWorld;
const A: Record<string, Types.ObjectId> = {};
const yesterday = () => new Date(Date.now() - 86_400_000);
const today = () => new Date().toISOString().slice(0, 10);
const actor = (role: Role, permissions: Permission[] = []): ILedgerActor => ({ _id: new Types.ObjectId(), role, permissions });

const saleFor = async (w: ILedgerWorld, assigned?: Types.ObjectId) => {
  const buyer = await w.newBuyer("Access Buyer", assigned);
  const unit = await w.newUnit(`P-${new Types.ObjectId().toString().slice(-8)}`, naira(1_000_000));
  const { sale } = await w.inOrg(() => ledgerService.createSale(w.owner, { buyerId: String(buyer), unitId: String(unit), terms: equalTerms(naira(100_000), 3), saleDate: today(), firstDueDate: today() }));
  return { buyer, unit, sale: sale._id };
};

const pay = (w: ILedgerWorld, who: ILedgerActor, buyer?: Types.ObjectId, sale?: Types.ObjectId, amount = 200_000) =>
  w.inOrg(() => ledgerService.recordPayment(who, { amountMinor: naira(amount), paidAt: yesterday(), method: PaymentMethod.BankTransfer, buyerId: buyer && String(buyer), saleId: sale && String(sale) }));

const status = async (promise: Promise<unknown>) => {
  try {
    await promise;
    return 200;
  } catch (error) {
    return (error as { status?: number }).status ?? 500;
  }
};

beforeAll(async () => {
  a = await createLedgerWorld();
  b = await createLedgerWorld();
  const { buyer, unit, sale } = await saleFor(a, a.rep._id);
  Object.assign(A, { buyer, unit, sale });
  const payment = await pay(a, a.rep, buyer, sale, 1_200_000);
  await a.inOrg(() => ledgerService.confirm(a.owner, { paymentId: String(payment._id) }));
  A.payment = payment._id;
  A.unsoldUnit = await a.newUnit("A-FREE", naira(1_000_000));
  A.pending = (await pay(a, a.rep, buyer, sale))._id;
});

describe("permissions", () => {
  it("recording needs record_payments; a rep records only for their own buyers", async () => {
    const plainRep = actor(Role.SalesRep);
    expect(await status(pay(a, plainRep, A.buyer, A.sale))).toBe(403);
    const otherRep = actor(Role.SalesRep, [Permission.RecordPayments]);
    expect(await status(pay(a, otherRep, A.buyer, A.sale))).toBe(404);
    expect(await status(pay(a, a.rep, A.buyer, A.sale))).toBe(200);
    // Money with no buyer yet (the unmatched queue) can be recorded by them.
    expect(await status(pay(a, otherRep))).toBe(200);
  });

  it("verifying needs verify_payments; a rep verifies only their own buyers' payments", async () => {
    const payment = await pay(a, a.rep, A.buyer, A.sale);
    expect(await status(a.inOrg(() => ledgerService.confirm(a.rep, { paymentId: String(payment._id) })))).toBe(403);
    const otherVerifier = actor(Role.SalesRep, [Permission.VerifyPayments]);
    expect(await status(a.inOrg(() => ledgerService.confirm(otherVerifier, { paymentId: String(payment._id) })))).toBe(404);
    const ownVerifier: ILedgerActor = { ...a.rep, permissions: [Permission.RecordPayments, Permission.VerifyPayments] };
    expect(await status(a.inOrg(() => ledgerService.reject(ownVerifier, { paymentId: String(payment._id), reason: "not seen" })))).toBe(200);
  });

  it("by default the person who recorded a payment may verify it (Q22)", async () => {
    const payment = await pay(a, a.owner, A.buyer, A.sale);
    expect(await status(a.inOrg(() => ledgerService.confirm(a.owner, { paymentId: String(payment._id) })))).toBe(200);
  });

  it("with 'require a different person to verify' on, the recorder can't confirm or reject; someone else can (Q22)", async () => {
    const strict = await createLedgerWorld({ requireDifferentVerifier: true });
    const { buyer, sale } = await saleFor(strict, strict.rep._id);
    const payment = await pay(strict, strict.owner, buyer, sale);
    const confirm = (who: ILedgerActor) => strict.inOrg(() => ledgerService.confirm(who, { paymentId: String(payment._id) }));
    await expect(confirm(strict.owner)).rejects.toMatchObject({ status: 403, description: "Your organisation requires a different person to verify a payment you recorded." });
    expect(await status(strict.inOrg(() => ledgerService.reject(strict.owner, { paymentId: String(payment._id), reason: "x" })))).toBe(403);
    expect(await status(confirm(strict.admin))).toBe(200);
  });

  it("sales, plan changes, re-allocation, cancellation, reversals, refunds and re-matching are Owner/Admin only", async () => {
    const rep: ILedgerActor = { ...a.rep, permissions: Object.values(Permission) };
    const instalments = await a.inOrg(() => Instalment.find({ saleId: A.sale }).sort({ sequence: 1 }).lean());
    const tip = String((await a.inOrg(() => PaymentState.findOne({ paymentId: A.payment }).lean()))?.currentMatchEventId);
    const attempts: [string, () => Promise<unknown>][] = [
      ["create sale", () => a.inOrg(() => ledgerService.createSale(rep, { buyerId: String(A.buyer), unitId: String(A.unsoldUnit), terms: equalTerms(0, 2), saleDate: today(), firstDueDate: today() }))],
      ["plan change", () => a.inOrg(() => ledgerService.changePlan(rep, { saleId: String(A.sale), priceMinor: naira(1_000_000), terms: equalTerms(0, 2), firstDueDate: today(), reason: "x" }))],
      ["re-allocate", () => a.inOrg(() => ledgerService.reallocate(rep, { saleId: String(A.sale), fromInstalmentId: String(instalments[0]._id), toInstalmentId: String(instalments[1]._id), amountMinor: 1, reason: "x" }))],
      ["cancel", () => a.inOrg(() => ledgerService.cancelSale(rep, { saleId: String(A.sale), reason: "x", buyerStage: CancelBuyerStage.Negotiation }))],
      ["reverse", () => a.inOrg(() => ledgerService.reverse(rep, { paymentId: String(A.payment), amountMinor: 1, reason: "x" }))],
      ["refund", () => a.inOrg(() => ledgerService.refund(rep, { paymentId: String(A.payment), amountMinor: 1, method: PaymentMethod.Cash, payoutReference: "x", paidOutAt: new Date(), reason: "x" }))],
      ["re-match", () => a.inOrg(() => ledgerService.match(rep, { paymentId: String(A.payment), buyerId: String(A.buyer), supersedesEventId: tip, reason: "x" }))],
    ];
    for (const [name, attempt] of attempts) expect({ name, status: await status(attempt()) }).toEqual({ name, status: 403 });
  });

  it("an unmatched payment can't be confirmed (rule 8), only matched or rejected", async () => {
    const payment = await pay(a, a.owner);
    await expect(a.inOrg(() => ledgerService.confirm(a.owner, { paymentId: String(payment._id) }))).rejects.toMatchObject({ status: 409, description: "Match this payment to a buyer before confirming it." });
    expect(await status(a.inOrg(() => ledgerService.reject(a.owner, { paymentId: String(payment._id), reason: "unknown sender" })))).toBe(200);
  });

  it("a correction must name the current outcome and give a reason (04 §6)", async () => {
    const payment = await pay(a, a.owner, A.buyer, A.sale);
    await a.inOrg(() => ledgerService.reject(a.owner, { paymentId: String(payment._id), reason: "not seen" }));
    const tip = String((await a.inOrg(() => PaymentState.findOne({ paymentId: payment._id }).lean()))?.currentVerificationEventId);
    // Names nothing while an outcome exists: a conflict, with the current outcome.
    await expect(a.inOrg(() => ledgerService.confirm(a.owner, { paymentId: String(payment._id) }))).rejects.toMatchObject({ status: 409, data: { verificationStatus: "rejected", currentVerificationEventId: tip } });
    // Names an outcome that isn't current.
    expect(await status(a.inOrg(() => ledgerService.confirm(a.owner, { paymentId: String(payment._id), supersedesEventId: String(new Types.ObjectId()), reason: "x" })))).toBe(409);
    // Doesn't flip it.
    expect(await status(a.inOrg(() => ledgerService.reject(a.owner, { paymentId: String(payment._id), supersedesEventId: tip, reason: "x" })))).toBe(409);
    // No reason.
    expect(await status(a.inOrg(() => ledgerService.confirm(a.owner, { paymentId: String(payment._id), supersedesEventId: tip })))).toBe(400);
    expect(await status(a.inOrg(() => ledgerService.confirm(a.owner, { paymentId: String(payment._id), supersedesEventId: tip, reason: "found it" })))).toBe(200);
  });

  it("a confirmed payment with a refund or reversal can't be corrected to rejected", async () => {
    const payment = await pay(a, a.owner, A.buyer, A.sale);
    await a.inOrg(() => ledgerService.confirm(a.owner, { paymentId: String(payment._id) }));
    await a.inOrg(() => ledgerService.reverse(a.owner, { paymentId: String(payment._id), amountMinor: 100, reason: "recall" }));
    const tip = String((await a.inOrg(() => PaymentState.findOne({ paymentId: payment._id }).lean()))?.currentVerificationEventId);
    await expect(a.inOrg(() => ledgerService.reject(a.owner, { paymentId: String(payment._id), supersedesEventId: tip, reason: "fake" }))).rejects.toMatchObject({
      status: 409,
      description: "This payment has a refund or reversal, so it can't be rejected now.",
    });
  });

  it("plan change: the new price can never be below what the kept instalments are due", async () => {
    const { buyer, sale } = await saleFor(a, a.rep._id);
    const payment = await pay(a, a.owner, buyer, sale, 450_000);
    await a.inOrg(() => ledgerService.confirm(a.owner, { paymentId: String(payment._id) }));
    // Deposit ₦100,000 and instalment 1 (₦300,000) full, instalment 2 has ₦50,000: ₦700,000 kept.
    await expect(a.inOrg(() => ledgerService.changePlan(a.owner, { saleId: String(sale), priceMinor: naira(699_999), terms: equalTerms(0, 1), firstDueDate: today(), reason: "x" }))).rejects.toMatchObject({
      status: 400,
      data: { keptDueMinor: naira(700_000) },
    });
    expect(await status(a.inOrg(() => ledgerService.changePlan(a.owner, { saleId: String(sale), priceMinor: naira(700_000), terms: equalTerms(0, 1), firstDueDate: today(), reason: "discount" })))).toBe(200);
    const account = await a.inOrg(() => SaleAccount.findOne({ saleId: sale }).lean());
    expect({ due: account!.instalments.reduce((t, row) => t + row.amountDueMinor, 0), count: account!.instalments.length }).toEqual({ due: naira(700_000), count: 3 });
    expect((await a.inOrg(() => Sale.findById(sale).lean()))?.priceMinor).toBe(naira(700_000));
    // Every past price stays in the history.
    expect((await a.inOrg(() => ScheduleVersion.find({ saleId: sale }).sort({ version: 1 }).lean())).map((row) => row.priceMinor)).toEqual([naira(1_000_000), naira(700_000)]);
  });
});

describe("two organisations (spec §8a.5)", () => {
  it("another organisation's ids answer 404 for every operation", async () => {
    const mine = await saleFor(b, b.rep._id);
    const myPayment = await pay(b, b.owner, mine.buyer, mine.sale);
    const instalments = await a.inOrg(() => Instalment.find({ saleId: A.sale }).lean());
    const attempts: [string, () => Promise<unknown>][] = [
      ["create sale with A's buyer", () => b.inOrg(() => ledgerService.createSale(b.owner, { buyerId: String(A.buyer), unitId: String(mine.unit), terms: equalTerms(0, 2), saleDate: today(), firstDueDate: today() }))],
      ["create sale with A's unit", () => b.inOrg(() => ledgerService.createSale(b.owner, { buyerId: String(mine.buyer), unitId: String(A.unsoldUnit), terms: equalTerms(0, 2), saleDate: today(), firstDueDate: today() }))],
      ["record on A's sale", () => pay(b, b.owner, undefined, A.sale)],
      ["record for A's buyer", () => pay(b, b.owner, A.buyer)],
      ["confirm A's payment", () => b.inOrg(() => ledgerService.confirm(b.owner, { paymentId: String(A.pending) }))],
      ["reject A's payment", () => b.inOrg(() => ledgerService.reject(b.owner, { paymentId: String(A.pending), reason: "x" }))],
      ["reverse A's payment", () => b.inOrg(() => ledgerService.reverse(b.owner, { paymentId: String(A.payment), amountMinor: 1, reason: "x" }))],
      ["refund A's payment", () => b.inOrg(() => ledgerService.refund(b.owner, { paymentId: String(A.payment), amountMinor: 1, method: PaymentMethod.Cash, payoutReference: "x", paidOutAt: new Date(), reason: "x" }))],
      ["match A's payment", () => b.inOrg(() => ledgerService.match(b.owner, { paymentId: String(A.pending), buyerId: String(mine.buyer), reason: "x" }))],
      ["match to A's buyer", () => b.inOrg(() => ledgerService.match(b.owner, { paymentId: String(myPayment._id), buyerId: String(A.buyer), reason: "x" }))],
      ["plan change on A's sale", () => b.inOrg(() => ledgerService.changePlan(b.owner, { saleId: String(A.sale), priceMinor: 1, terms: equalTerms(0, 1), firstDueDate: today(), reason: "x" }))],
      ["re-allocate on A's sale", () => b.inOrg(() => ledgerService.reallocate(b.owner, { saleId: String(A.sale), fromInstalmentId: String(instalments[0]._id), toInstalmentId: String(instalments[1]._id), amountMinor: 1, reason: "x" }))],
      ["cancel A's sale", () => b.inOrg(() => ledgerService.cancelSale(b.owner, { saleId: String(A.sale), reason: "x", buyerStage: CancelBuyerStage.Negotiation }))],
      ["A's sale as of a date", () => b.inOrg(() => ledgerHistory.salePosition(A.sale, today(), HistoryView.AsRecorded))],
      ["A's buyer's statement", () => b.inOrg(() => ledgerHistory.buyerStatement(A.buyer, today(), HistoryView.AsCorrected))],
      ["rebuild A's sale account", () => b.inOrg(() => ledgerService.rebuildSaleAccount(A.sale))],
      ["rebuild A's payment state", () => b.inOrg(() => ledgerService.rebuildPaymentState(A.payment))],
    ];
    const before = await a.inOrg(async () => ({ events: await PaymentEvent.countDocuments(), entries: await LedgerEntry.countDocuments(), version: (await SaleAccount.findOne({ saleId: A.sale }).lean())?.version }));
    for (const [name, attempt] of attempts) expect({ name, status: await status(attempt()) }).toEqual({ name, status: 404 });
    expect(await a.inOrg(async () => ({ events: await PaymentEvent.countDocuments(), entries: await LedgerEntry.countDocuments(), version: (await SaleAccount.findOne({ saleId: A.sale }).lean())?.version }))).toEqual(before);
  });

  it("finds, counts and aggregations of every new collection see only the organisation's own documents", async () => {
    const theirs = await saleFor(b, b.rep._id);
    const confirmed = await pay(b, b.owner, theirs.buyer, theirs.sale);
    await b.inOrg(() => ledgerService.confirm(b.owner, { paymentId: String(confirmed._id) }));
    for (const world of [a, b]) await world.inOrg(() => storedFileService.saveReceipt({ _id: world.owner._id, role: world.owner.role } as never, Buffer.from([0xff, 0xd8, 0xff, 0xe0, 9])));
    const models = [Sale, ScheduleVersion, Instalment, SaleAccount, Payment, PaymentParty, PaymentEvent, PaymentState, LedgerEntry, StoredFile] as unknown as {
      modelName: string;
      find: (filter: object) => { setOptions: (o: object) => { lean: () => Promise<{ organizationId: Types.ObjectId }[]> } };
      countDocuments: (filter: object) => { setOptions: (o: object) => Promise<number> };
      aggregate: (pipeline: object[]) => Promise<{ organizationId: Types.ObjectId }[]>;
    }[];
    for (const model of models) {
      const inA = await a.inOrg(() => model.find({}).setOptions({ withDeleted: true }).lean());
      const inB = await b.inOrg(() => model.find({}).setOptions({ withDeleted: true }).lean());
      expect({ model: model.modelName, a: inA.length > 0, b: inB.length > 0 }).toEqual({ model: model.modelName, a: true, b: true });
      expect(inA.every((row) => String(row.organizationId) === String(a.organizationId))).toBe(true);
      expect(inB.every((row) => String(row.organizationId) === String(b.organizationId))).toBe(true);
      expect(await b.inOrg(() => model.countDocuments({ organizationId: b.organizationId }).setOptions({ withDeleted: true }))).toBe(inB.length);
      const aggregated = await b.inOrg(() => model.aggregate([{ $match: {} }]));
      expect(aggregated.every((row) => String(row.organizationId) === String(b.organizationId))).toBe(true);
    }
  });

  it("naming another organisation in a filter, or running with no organisation, is refused", async () => {
    await expect(b.inOrg(() => LedgerEntry.find({ organizationId: a.organizationId }).lean())).rejects.toBeInstanceOf(TenantViolationError);
    await expect(LedgerEntry.find({}).lean()).rejects.toBeInstanceOf(TenantViolationError);
    await expect(PaymentState.find({}).lean()).rejects.toBeInstanceOf(TenantViolationError);
    // A document written in one organisation can't claim another.
    await expect(
      b.inOrg(() => LedgerEntry.create({ organizationId: a.organizationId, buyerId: A.buyer, paymentId: A.payment, operationId: "x", entryType: LedgerEntryType.CreditCreated, saleId: A.sale, amountMinor: 1, currency: "NGN", effectiveAt: new Date(), createdBy: b.owner._id, paymentEventId: new Types.ObjectId() }))
    ).rejects.toBeInstanceOf(TenantViolationError);
  });
});
