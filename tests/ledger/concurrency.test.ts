import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { Types } from "mongoose";
import { createLedgerWorld, equalTerms, ILedgerWorld, naira } from "../helpers/ledger";
import { ledgerService } from "../../src/ledger/service";
import { PaymentMethod } from "../../src/payment/enum";
import { PaymentEvent } from "../../src/paymentEvent/entity";
import { PaymentEventType } from "../../src/paymentEvent/enum";
import { PaymentState } from "../../src/paymentState/entity";
import { SaleAccount } from "../../src/saleAccount/entity";
import { LedgerEntry } from "../../src/ledgerEntry/entity";
import { LedgerEntryType } from "../../src/ledgerEntry/enum";
import { Sale } from "../../src/sale/entity";

// 04 §6: concurrent money operations, run with Promise.all against the real
// replica set. Each race is repeated, because which one wins varies.
const ROUNDS = 5;

let w: ILedgerWorld;
const yesterday = () => new Date(Date.now() - 86_400_000);
const status = (result: PromiseSettledResult<unknown>) => (result.status === "fulfilled" ? 200 : (result.reason as { status?: number }).status);

beforeAll(async () => {
  w = await createLedgerWorld();
});

afterEach(() => vi.restoreAllMocks());

// A sale for a new buyer, and a confirmed payment of `amount` on it.
const saleWithPayment = async (price: number, deposit: number, count: number) => {
  const buyer = await w.newBuyer("Race Buyer", w.rep._id);
  const unit = await w.newUnit(`R-${new Types.ObjectId().toString().slice(-8)}`, naira(price));
  const today = new Date().toISOString().slice(0, 10);
  const { sale } = await w.inOrg(() => ledgerService.createSale(w.owner, { buyerId: String(buyer), unitId: String(unit), terms: equalTerms(naira(deposit), count), saleDate: today, firstDueDate: today }));
  return { buyer, unit, sale: sale._id };
};

const record = (buyer: Types.ObjectId, amount: number, sale?: Types.ObjectId) =>
  w.inOrg(() => ledgerService.recordPayment(w.rep, { amountMinor: naira(amount), paidAt: yesterday(), method: PaymentMethod.BankTransfer, buyerId: String(buyer), saleId: sale ? String(sale) : undefined }));

describe("concurrency (04 §6)", () => {
  it("two admins confirm and reject the same payment at once: exactly one current outcome, the other gets 409", async () => {
    for (let round = 0; round < ROUNDS; round++) {
      const { buyer, sale } = await saleWithPayment(1_000_000, 100_000, 3);
      const payment = await record(buyer, 300_000, sale);
      const results = await Promise.allSettled([
        w.inOrg(() => ledgerService.confirm(w.owner, { paymentId: String(payment._id) })),
        w.inOrg(() => ledgerService.reject(w.admin, { paymentId: String(payment._id), reason: "not in the bank" })),
      ]);
      expect(results.map(status).sort()).toEqual([200, 409]);
      const outcomes = await w.inOrg(() => PaymentEvent.find({ paymentId: payment._id, type: { $in: [PaymentEventType.VerificationConfirmed, PaymentEventType.VerificationRejected] } }).lean());
      expect(outcomes).toHaveLength(1);
      expect(outcomes[0].chainKey).toBe("verify:root");
      const state = await w.inOrg(() => PaymentState.findOne({ paymentId: payment._id }).lean());
      expect(String(state?.currentVerificationEventId)).toBe(String(outcomes[0]._id));
      // The money matches the winner: allocated if confirmed, nothing if rejected.
      const allocated = await w.inOrg(() => LedgerEntry.countDocuments({ paymentId: payment._id }));
      expect(allocated > 0).toBe(outcomes[0].type === PaymentEventType.VerificationConfirmed);
      // The loser's message points at the latest state.
      const loser = results.find((result) => result.status === "rejected") as PromiseRejectedResult;
      expect(loser.reason.description).toMatch(/already has a verification outcome|changed by someone else/);
    }
  });

  it("two refunds that together exceed the refundable amount: at most one succeeds", async () => {
    for (let round = 0; round < ROUNDS; round++) {
      const buyer = await w.newBuyer("Refund Race", w.rep._id);
      const payment = await record(buyer, 500_000);
      await w.inOrg(() => ledgerService.confirm(w.owner, { paymentId: String(payment._id) }));
      const refund = (amount: number, reference: string) =>
        w.inOrg(() =>
          ledgerService.refund(w.owner, { paymentId: String(payment._id), amountMinor: naira(amount), method: PaymentMethod.BankTransfer, payoutReference: reference, paidOutAt: new Date(), reason: "returned" })
        );
      const results = await Promise.allSettled([refund(300_000, "A"), refund(300_000, "B")]);
      expect(results.map(status).sort()).toEqual([200, 409]);
      const refunded = await w.inOrg(() => LedgerEntry.find({ paymentId: payment._id, entryType: LedgerEntryType.UnappliedRefunded }).lean());
      expect(refunded.reduce((total, row) => total + row.amountMinor, 0)).toBe(naira(300_000));
      expect(await w.inOrg(() => PaymentState.findOne({ paymentId: payment._id }).lean())).toMatchObject({ refundedMinor: naira(300_000), unappliedMinor: naira(200_000) });
    }
  });

  it("a refund and 'apply unapplied money at sale creation' racing on the same payment: never both", async () => {
    for (let round = 0; round < ROUNDS; round++) {
      const buyer = await w.newBuyer("Reservation Race", w.rep._id);
      const unit = await w.newUnit(`U-${new Types.ObjectId().toString().slice(-8)}`, naira(3_000_000));
      const payment = await record(buyer, 400_000);
      await w.inOrg(() => ledgerService.confirm(w.owner, { paymentId: String(payment._id) }));
      const today = new Date().toISOString().slice(0, 10);
      const results = await Promise.allSettled([
        w.inOrg(() =>
          ledgerService.refund(w.owner, { paymentId: String(payment._id), amountMinor: naira(400_000), method: PaymentMethod.BankTransfer, payoutReference: "R", paidOutAt: new Date(), reason: "changed mind" })
        ),
        w.inOrg(() => ledgerService.createSale(w.admin, { buyerId: String(buyer), unitId: String(unit), terms: equalTerms(naira(600_000), 4), saleDate: today, firstDueDate: today, applyUnapplied: true })),
      ]);
      const entries = await w.inOrg(() => LedgerEntry.find({ paymentId: payment._id }).lean());
      const refunded = entries.filter((row) => row.entryType === LedgerEntryType.UnappliedRefunded).reduce((total, row) => total + row.amountMinor, 0);
      const applied = entries.filter((row) => row.entryType === LedgerEntryType.Allocation).reduce((total, row) => total + row.amountMinor, 0);
      // Never both: the ₦400,000 is either refunded or applied, not both.
      expect(refunded + applied).toBe(naira(400_000));
      expect(refunded === 0 || applied === 0).toBe(true);
      // The refund loses with 409 only if the sale applied the money first.
      if (applied > 0) expect(status(results[0])).toBe(409);
      // The sale itself is created either way (applying 0 if the refund won).
      expect(status(results[1])).toBe(200);
      const state = await w.inOrg(() => PaymentState.findOne({ paymentId: payment._id }).lean());
      expect(state!.appliedMinor + state!.refundedMinor + state!.unappliedMinor).toBe(naira(400_000));
    }
  });

  it("two sales for one unit: one succeeds, one 409", async () => {
    for (let round = 0; round < ROUNDS; round++) {
      const unit = await w.newUnit(`S-${new Types.ObjectId().toString().slice(-8)}`, naira(2_000_000));
      const [first, second] = [await w.newBuyer("First", w.rep._id), await w.newBuyer("Second", w.rep._id)];
      const today = new Date().toISOString().slice(0, 10);
      const sell = (buyer: Types.ObjectId, actor = w.owner) =>
        w.inOrg(() => ledgerService.createSale(actor, { buyerId: String(buyer), unitId: String(unit), terms: equalTerms(naira(500_000), 3), saleDate: today, firstDueDate: today }));
      const results = await Promise.allSettled([sell(first), sell(second, w.admin)]);
      expect(results.map(status).sort()).toEqual([200, 409]);
      expect(await w.inOrg(() => Sale.countDocuments({ unitId: unit, isActive: true }))).toBe(1);
    }
  });

  it("two payments on the same sale confirmed at once: no instalment is ever paid above its amount", async () => {
    for (let round = 0; round < ROUNDS; round++) {
      const { buyer, sale } = await saleWithPayment(1_000_000, 200_000, 2);
      const [a, b] = [await record(buyer, 700_000, sale), await record(buyer, 700_000, sale)];
      const results = await Promise.allSettled([
        w.inOrg(() => ledgerService.confirm(w.owner, { paymentId: String(a._id) })),
        w.inOrg(() => ledgerService.confirm(w.admin, { paymentId: String(b._id) })),
      ]);
      // Both succeed (one retries with fresh figures); the second overflows to credit.
      expect(results.map(status)).toEqual([200, 200]);
      const account = await w.inOrg(() => SaleAccount.findOne({ saleId: sale }).lean());
      expect(account!.instalments.every((row) => row.paidMinor <= row.amountDueMinor)).toBe(true);
      expect({ paid: account!.paidMinor, credit: account!.creditMinor }).toEqual({ paid: naira(1_000_000), credit: naira(400_000) });
    }
  });

  it("a stale version on the conditional update is retried with fresh reads, never skipped", async () => {
    const { buyer, sale } = await saleWithPayment(1_000_000, 100_000, 3);
    const payment = await record(buyer, 300_000, sale);
    const before = await w.inOrg(() => SaleAccount.findOne({ saleId: sale }).lean());
    // The first conditional update matches nothing, as if another transaction
    // had moved the version first.
    const spy = vi.spyOn(SaleAccount, "updateOne").mockImplementationOnce((() => Promise.resolve({ matchedCount: 0, modifiedCount: 0, acknowledged: true })) as never);
    await w.inOrg(() => ledgerService.confirm(w.owner, { paymentId: String(payment._id) }));
    expect(spy).toHaveBeenCalledTimes(2);
    const after = await w.inOrg(() => SaleAccount.findOne({ saleId: sale }).lean());
    expect(after?.version).toBe(before!.version + 1);
    expect(after?.paidMinor).toBe(naira(300_000));
    // The aborted attempt left nothing behind: one outcome, and the entries
    // of one operation only (deposit ₦100,000 + ₦200,000 of instalment 1).
    expect(await w.inOrg(() => PaymentEvent.countDocuments({ paymentId: payment._id }))).toBe(2);
    const entries = await w.inOrg(() => LedgerEntry.find({ paymentId: payment._id }).lean());
    expect(entries.map((row) => row.amountMinor)).toEqual([naira(100_000), naira(200_000)]);
    expect(new Set(entries.map((row) => row.operationId)).size).toBe(1);
  });

  it("a conditional update that keeps failing ends in 409, not a silent skip", async () => {
    const { buyer, sale } = await saleWithPayment(1_000_000, 100_000, 3);
    const payment = await record(buyer, 300_000, sale);
    vi.spyOn(PaymentState, "updateOne").mockImplementation((() => Promise.resolve({ matchedCount: 0, modifiedCount: 0, acknowledged: true })) as never);
    await expect(w.inOrg(() => ledgerService.confirm(w.owner, { paymentId: String(payment._id) }))).rejects.toMatchObject({ status: 409 });
    vi.restoreAllMocks();
    expect(await w.inOrg(() => PaymentEvent.countDocuments({ paymentId: payment._id }))).toBe(1);
    expect(await w.inOrg(() => LedgerEntry.countDocuments({ paymentId: payment._id }))).toBe(0);
  });
});
