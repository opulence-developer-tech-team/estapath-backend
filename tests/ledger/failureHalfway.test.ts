import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { Model, Types } from "mongoose";
import { createLedgerWorld, equalTerms, ILedgerWorld, moneyCounts, naira } from "../helpers/ledger";
import { ledgerService } from "../../src/ledger/service";
import { PaymentMethod } from "../../src/payment/enum";
import { PaymentParty } from "../../src/paymentParty/entity";
import { PaymentState } from "../../src/paymentState/entity";
import { SaleAccount } from "../../src/saleAccount/entity";
import { LedgerEntry } from "../../src/ledgerEntry/entity";
import { Sale } from "../../src/sale/entity";
import { ScheduleVersion } from "../../src/scheduleVersion/entity";
import { Instalment } from "../../src/instalment/entity";
import { Unit } from "../../src/unit/entity";
import { Buyer } from "../../src/buyer/entity";
import { Organization } from "../../src/organization/entity";
import { CancelBuyerStage } from "../../src/sale/enum";
import { auditEventService } from "../../src/auditEvent/service";
import { AuditEvent } from "../../src/auditEvent/entity";
import { TimelineEvent } from "../../src/timeline/entity";

// Spec §8a.1: every money operation runs in one transaction, so a failure
// halfway leaves no partial money records. Each operation is run twice with
// an injected error: once right after its first write, once at its last
// write (the audit entry). Everything it touched must be exactly as before,
// and the operation must then succeed normally.

let w: ILedgerWorld;
const injected = () => new Error("injected failure");
const yesterday = () => new Date(Date.now() - 86_400_000);
const today = () => new Date().toISOString().slice(0, 10);

beforeAll(async () => {
  w = await createLedgerWorld();
});

afterEach(() => vi.restoreAllMocks());

// Everything an operation can touch, money and otherwise.
const snapshot = async () => ({
  money: await moneyCounts(w),
  rest: await w.inOrg(async () => ({
    units: (await Unit.find().lean()).map((row) => `${row._id}:${row.status}:${row.currentSaleId ?? ""}`).sort(),
    buyers: (await Buyer.find().lean()).map((row) => `${row._id}:${row.stage}:${row.hasSale}:${row.paymentReminders}`).sort(),
    sales: (await Sale.find().lean()).map((row) => `${row._id}:${row.isActive}:${row.priceMinor}:${row.currentScheduleVersionId}`).sort(),
    audit: await AuditEvent.countDocuments(),
    timeline: await TimelineEvent.countDocuments(),
    locked: Boolean((await Organization.findById(w.organizationId).lean())?.currencyLockedAt),
  })),
});

const newSale = async (price = 1_000_000, deposit = 100_000, count = 3) => {
  const buyer = await w.newBuyer("Halfway Buyer", w.rep._id);
  const unit = await w.newUnit(`H-${new Types.ObjectId().toString().slice(-8)}`, naira(price));
  const { sale } = await w.inOrg(() => ledgerService.createSale(w.owner, { buyerId: String(buyer), unitId: String(unit), terms: equalTerms(naira(deposit), count), saleDate: today(), firstDueDate: today() }));
  return { buyer, unit, sale: sale._id };
};

const record = (buyer: Types.ObjectId, amount: number, sale?: Types.ObjectId) =>
  w.inOrg(() => ledgerService.recordPayment(w.rep, { amountMinor: naira(amount), paidAt: yesterday(), method: PaymentMethod.BankTransfer, buyerId: String(buyer), saleId: sale ? String(sale) : undefined }));

const confirmed = async (buyer: Types.ObjectId, amount: number, sale?: Types.ObjectId) => {
  const payment = await record(buyer, amount, sale);
  await w.inOrg(() => ledgerService.confirm(w.owner, { paymentId: String(payment._id) }));
  return payment._id;
};

const currentEvent = async (paymentId: Types.ObjectId, field: "currentVerificationEventId" | "currentMatchEventId") =>
  String((await w.inOrg(() => PaymentState.findOne({ paymentId }).lean()))?.[field]);

interface ICase {
  name: string;
  // The model method of the operation's second write (the first one has
  // already been written when it fails).
  secondWrite: [Model<never>, string];
  // Prepares the data and returns the operation to run.
  prepare: () => Promise<() => Promise<unknown>>;
}

const CASES: ICase[] = [
  {
    name: "create sale (after the unit is marked sold)",
    secondWrite: [Sale as never, "create"],
    prepare: async () => {
      const buyer = await w.newBuyer("New Sale", w.rep._id);
      const unit = await w.newUnit(`N-${new Types.ObjectId().toString().slice(-8)}`, naira(1_000_000));
      return () => w.inOrg(() => ledgerService.createSale(w.owner, { buyerId: String(buyer), unitId: String(unit), terms: equalTerms(naira(100_000), 3), saleDate: today(), firstDueDate: today() }));
    },
  },
  {
    name: "create sale applying unapplied money (after the match event)",
    secondWrite: [LedgerEntry as never, "insertMany"],
    prepare: async () => {
      const buyer = await w.newBuyer("Reservation", w.rep._id);
      await confirmed(buyer, 200_000);
      const unit = await w.newUnit(`A-${new Types.ObjectId().toString().slice(-8)}`, naira(1_000_000));
      return () =>
        w.inOrg(() => ledgerService.createSale(w.owner, { buyerId: String(buyer), unitId: String(unit), terms: equalTerms(naira(100_000), 3), saleDate: today(), firstDueDate: today(), applyUnapplied: true }));
    },
  },
  {
    name: "record payment (after the payment)",
    secondWrite: [PaymentParty as never, "create"],
    prepare: async () => {
      const { buyer, sale } = await newSale();
      return () => record(buyer, 100_000, sale);
    },
  },
  {
    name: "confirm (after the event)",
    secondWrite: [LedgerEntry as never, "insertMany"],
    prepare: async () => {
      const { buyer, sale } = await newSale();
      const payment = await record(buyer, 250_000, sale);
      return () => w.inOrg(() => ledgerService.confirm(w.owner, { paymentId: String(payment._id) }));
    },
  },
  {
    name: "reject (after the event)",
    secondWrite: [PaymentState as never, "updateOne"],
    prepare: async () => {
      const { buyer, sale } = await newSale();
      const payment = await record(buyer, 250_000, sale);
      return () => w.inOrg(() => ledgerService.reject(w.owner, { paymentId: String(payment._id), reason: "not received" }));
    },
  },
  {
    name: "correct a verification, confirmed → rejected (after the event)",
    secondWrite: [LedgerEntry as never, "insertMany"],
    prepare: async () => {
      const { buyer, sale } = await newSale();
      const payment = await confirmed(buyer, 250_000, sale);
      const tip = await currentEvent(payment, "currentVerificationEventId");
      return () => w.inOrg(() => ledgerService.reject(w.owner, { paymentId: String(payment), supersedesEventId: tip, reason: "fake receipt" }));
    },
  },
  {
    name: "correct a verification, rejected → confirmed (after the event)",
    secondWrite: [LedgerEntry as never, "insertMany"],
    prepare: async () => {
      const { buyer, sale } = await newSale();
      const payment = await record(buyer, 250_000, sale);
      await w.inOrg(() => ledgerService.reject(w.owner, { paymentId: String(payment._id), reason: "not yet in bank" }));
      const tip = await currentEvent(payment._id, "currentVerificationEventId");
      return () => w.inOrg(() => ledgerService.confirm(w.owner, { paymentId: String(payment._id), supersedesEventId: tip, reason: "arrived late" }));
    },
  },
  {
    name: "match an unmatched payment (after the event)",
    secondWrite: [PaymentState as never, "updateOne"],
    prepare: async () => {
      const buyer = await w.newBuyer("Unmatched", w.rep._id);
      const payment = await w.inOrg(() => ledgerService.recordPayment(w.owner, { amountMinor: naira(50_000), paidAt: yesterday(), method: PaymentMethod.Cash }));
      return () => w.inOrg(() => ledgerService.match(w.owner, { paymentId: String(payment._id), buyerId: String(buyer) }));
    },
  },
  {
    name: "re-match a confirmed payment to another sale (after the event)",
    secondWrite: [LedgerEntry as never, "insertMany"],
    prepare: async () => {
      const first = await newSale();
      const second = await newSale();
      const payment = await confirmed(first.buyer, 250_000, first.sale);
      const tip = await currentEvent(payment, "currentMatchEventId");
      return () => w.inOrg(() => ledgerService.match(w.owner, { paymentId: String(payment), buyerId: String(second.buyer), saleId: String(second.sale), supersedesEventId: tip, reason: "wrong buyer" }));
    },
  },
  {
    name: "partial reversal (after the event)",
    secondWrite: [LedgerEntry as never, "insertMany"],
    prepare: async () => {
      const { buyer, sale } = await newSale();
      const payment = await confirmed(buyer, 400_000, sale);
      return () => w.inOrg(() => ledgerService.reverse(w.owner, { paymentId: String(payment), amountMinor: naira(150_000), reason: "recall" }));
    },
  },
  {
    name: "full reversal (after the event)",
    secondWrite: [LedgerEntry as never, "insertMany"],
    prepare: async () => {
      const { buyer, sale } = await newSale();
      const payment = await confirmed(buyer, 400_000, sale);
      return () => w.inOrg(() => ledgerService.reverse(w.owner, { paymentId: String(payment), amountMinor: naira(400_000), reason: "bounced" }));
    },
  },
  {
    name: "partial refund of credit (after the event)",
    secondWrite: [LedgerEntry as never, "insertMany"],
    prepare: async () => {
      const { buyer, sale } = await newSale();
      const payment = await confirmed(buyer, 1_200_000, sale);
      return () =>
        w.inOrg(() => ledgerService.refund(w.owner, { paymentId: String(payment), amountMinor: naira(50_000), method: PaymentMethod.BankTransfer, payoutReference: "P1", paidOutAt: new Date(), reason: "overpaid" }));
    },
  },
  {
    name: "refund from instalments, Q24 (after the event)",
    secondWrite: [LedgerEntry as never, "insertMany"],
    prepare: async () => {
      const { buyer, sale } = await newSale();
      const payment = await confirmed(buyer, 400_000, sale);
      return () =>
        w.inOrg(() =>
          ledgerService.refund(w.owner, { paymentId: String(payment), amountMinor: naira(100_000), method: PaymentMethod.BankTransfer, payoutReference: "P2", paidOutAt: new Date(), reason: "agreed", fromInstalments: true })
        );
    },
  },
  {
    name: "plan change (after the new instalments)",
    secondWrite: [ScheduleVersion as never, "create"],
    prepare: async () => {
      const { buyer, sale } = await newSale();
      await confirmed(buyer, 1_100_000, sale);
      return () => w.inOrg(() => ledgerService.changePlan(w.owner, { saleId: String(sale), priceMinor: naira(1_300_000), terms: equalTerms(0, 4), firstDueDate: today(), reason: "longer plan" }));
    },
  },
  {
    name: "manual re-allocation, Q28 (after the entries)",
    secondWrite: [PaymentState as never, "updateOne"],
    prepare: async () => {
      const { buyer, sale } = await newSale();
      await confirmed(buyer, 400_000, sale);
      const rows = await w.inOrg(() => Instalment.find({ saleId: sale }).sort({ sequence: 1 }).lean());
      return () =>
        w.inOrg(() => ledgerService.reallocate(w.owner, { saleId: String(sale), fromInstalmentId: String(rows[0]._id), toInstalmentId: String(rows[2]._id), amountMinor: naira(50_000), reason: "buyer's request" }));
    },
  },
  {
    name: "cancel sale (after the sale is marked cancelled)",
    secondWrite: [Unit as never, "updateOne"],
    prepare: async () => {
      const { buyer, sale } = await newSale();
      await confirmed(buyer, 100_000, sale);
      return () => w.inOrg(() => ledgerService.cancelSale(w.owner, { saleId: String(sale), reason: "changed mind", buyerStage: CancelBuyerStage.Negotiation }));
    },
  },
];

describe("a failure halfway leaves no partial money records", () => {
  for (const testCase of CASES) {
    it(testCase.name, async () => {
      const [model, method] = testCase.secondWrite;
      for (const failAt of ["second write", "last write"]) {
        const operation = await testCase.prepare();
        const before = await snapshot();
        const record = auditEventService.record.bind(auditEventService);
        const spy =
          failAt === "second write"
            ? vi.spyOn(model as unknown as Record<string, () => Promise<unknown>>, method).mockImplementationOnce(() => Promise.reject(injected()))
            : vi.spyOn(auditEventService, "record").mockImplementation((input, session) => {
                // Only the operation's own audit entry fails (stage changes come first).
                if (String(input.action).startsWith("buyer.")) return record(input, session);
                return Promise.reject(injected());
              });
        await expect(operation()).rejects.toThrow("injected failure");
        expect(spy).toHaveBeenCalled();
        vi.restoreAllMocks();
        expect(await snapshot()).toEqual(before);
        // Nothing left behind blocks the same operation afterwards.
        await operation();
        expect((await moneyCounts(w)).saleAccountVersions).not.toBeUndefined();
      }
    });
  }

  it("the account's version moves only when the operation commits", async () => {
    const { buyer, sale } = await newSale();
    const payment = await record(buyer, 250_000, sale);
    const before = await w.inOrg(() => SaleAccount.findOne({ saleId: sale }).lean());
    vi.spyOn(PaymentState, "updateOne").mockImplementationOnce((() => Promise.reject(injected())) as never);
    await expect(w.inOrg(() => ledgerService.confirm(w.owner, { paymentId: String(payment._id) }))).rejects.toThrow("injected failure");
    expect((await w.inOrg(() => SaleAccount.findOne({ saleId: sale }).lean()))?.version).toBe(before?.version);
  });
});
