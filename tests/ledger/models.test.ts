import fs from "fs";
import path from "path";
import { beforeAll, describe, expect, it } from "vitest";
import { Model, Types } from "mongoose";
import { createLedgerWorld, equalTerms, ILedgerWorld, naira } from "../helpers/ledger";
import { ledgerService } from "../../src/ledger/service";
import { PaymentMethod, PaymentSource } from "../../src/payment/enum";
import { Payment } from "../../src/payment/entity";
import { PaymentEvent } from "../../src/paymentEvent/entity";
import { PaymentEventType, PaymentActorType } from "../../src/paymentEvent/enum";
import { LedgerEntry } from "../../src/ledgerEntry/entity";
import { LedgerEntryType } from "../../src/ledgerEntry/enum";
import { Instalment } from "../../src/instalment/entity";
import { ScheduleVersion } from "../../src/scheduleVersion/entity";
import { SaleAccount } from "../../src/saleAccount/entity";
import { PaymentState } from "../../src/paymentState/entity";
import { PaymentParty } from "../../src/paymentParty/entity";
import { StoredFile } from "../../src/storedFile/entity";
import { storedFileService } from "../../src/storedFile/service";
import { Sale } from "../../src/sale/entity";
import { AppendOnlyViolationError } from "../../src/utils/error";

// Spec §8a.2 and §13: Payment, PaymentEvent, LedgerEntry, Instalment and
// ScheduleVersion are append-only in the data layer; no financial record is
// ever hard-deleted (the caches and the sender details included).

let w: ILedgerWorld;
const docs: Record<string, Types.ObjectId> = {};

beforeAll(async () => {
  w = await createLedgerWorld();
  const buyer = await w.newBuyer("Model Buyer", w.rep._id);
  const unit = await w.newUnit("M-1", naira(1_000_000));
  const today = new Date().toISOString().slice(0, 10);
  const { sale } = await w.inOrg(() => ledgerService.createSale(w.owner, { buyerId: String(buyer), unitId: String(unit), terms: equalTerms(naira(100_000), 3), saleDate: today, firstDueDate: today }));
  const payment = await w.inOrg(() =>
    ledgerService.recordPayment(w.rep, { amountMinor: naira(200_000), paidAt: new Date(Date.now() - 86_400_000), method: PaymentMethod.Cash, buyerId: String(buyer), saleId: String(sale._id), senderName: "Ola" })
  );
  await w.inOrg(() => ledgerService.confirm(w.owner, { paymentId: String(payment._id) }));
  docs.sale = sale._id;
  docs.payment = payment._id;
  docs.buyer = buyer;
  docs.receipt = new Types.ObjectId((await w.inOrg(() => storedFileService.saveReceipt({ _id: w.owner._id, role: w.owner.role } as never, Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3])))).file.id);
});

// Loosely typed: the same checks run on every model.
type LooseModel = Model<Record<string, unknown>>;

const APPEND_ONLY: [string, LooseModel, () => Record<string, unknown>][] = [
  ["Payment", Payment as unknown as LooseModel, () => ({ _id: docs.payment })],
  ["PaymentEvent", PaymentEvent as unknown as LooseModel, () => ({ paymentId: docs.payment })],
  ["LedgerEntry", LedgerEntry as unknown as LooseModel, () => ({ paymentId: docs.payment })],
  ["Instalment", Instalment as unknown as LooseModel, () => ({ saleId: docs.sale })],
  ["ScheduleVersion", ScheduleVersion as unknown as LooseModel, () => ({ saleId: docs.sale })],
];

const NEVER_DELETED: [string, LooseModel, () => Record<string, unknown>][] = [
  ...APPEND_ONLY,
  ["SaleAccount", SaleAccount as unknown as LooseModel, () => ({ saleId: docs.sale })],
  ["PaymentState", PaymentState as unknown as LooseModel, () => ({ paymentId: docs.payment })],
  ["PaymentParty", PaymentParty as unknown as LooseModel, () => ({ paymentId: docs.payment })],
  ["Sale", Sale as unknown as LooseModel, () => ({ _id: docs.sale })],
  ["StoredFile", StoredFile as unknown as LooseModel, () => ({ _id: docs.receipt })],
];

describe("append-only financial history (model level)", () => {
  for (const [name, model, filter] of APPEND_ONLY) {
    it(`${name}: every update, replace and save of an existing document is refused`, async () => {
      const refused = (run: () => PromiseLike<unknown>) => expect(w.inOrg(run)).rejects.toBeInstanceOf(AppendOnlyViolationError);
      const before = await w.inOrg(() => model.find(filter()).lean());
      expect(before.length).toBeGreaterThan(0);
      await refused(() => model.updateOne(filter(), { $set: { createdAt: new Date(0) } }).exec());
      await refused(() => model.updateMany(filter(), { $set: { createdAt: new Date(0) } }).exec());
      await refused(() => model.findOneAndUpdate(filter(), { $set: { createdAt: new Date(0) } }).exec());
      await refused(() => model.replaceOne(filter(), {}).exec());
      await refused(() => model.findOneAndReplace(filter(), {}).exec());
      await refused(() => model.bulkWrite([{ updateOne: { filter: filter(), update: { $set: { createdAt: new Date(0) } } } }] as never));
      const document = await w.inOrg(() => model.findOne(filter()));
      (document as unknown as { set: (key: string, value: unknown) => void }).set("createdAt", new Date(0));
      await refused(() => (document as unknown as { save: () => Promise<unknown> }).save());
      expect(await w.inOrg(() => model.find(filter()).lean())).toEqual(before);
    });
  }
});

describe("no financial record is ever hard-deleted", () => {
  for (const [name, model, filter] of NEVER_DELETED) {
    it(`${name}: deleteOne, deleteMany, findOneAndDelete and document.deleteOne are refused`, async () => {
      const count = () => w.inOrg(() => model.countDocuments(filter()).setOptions({ withDeleted: true } as never));
      const before = await count();
      expect(before).toBeGreaterThan(0);
      await expect(w.inOrg(() => model.deleteOne(filter()).exec())).rejects.toThrow();
      await expect(w.inOrg(() => model.deleteMany(filter()).exec())).rejects.toThrow();
      await expect(w.inOrg(() => model.findOneAndDelete(filter()).exec())).rejects.toThrow();
      await expect(w.inOrg(() => model.bulkWrite([{ deleteOne: { filter: filter() } }] as never))).rejects.toThrow();
      const document = await w.inOrg(() => model.findOne(filter()));
      await expect(w.inOrg(() => (document as unknown as { deleteOne: () => Promise<unknown> }).deleteOne())).rejects.toThrow();
      expect(await count()).toBe(before);
    });
  }

  // Application code never even tries: no delete call on a financial model
  // anywhere in src/.
  it("no source file calls a delete on a financial model", () => {
    const SRC = path.resolve(__dirname, "../../src");
    const files = (dir: string): string[] =>
      fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? files(path.join(dir, entry.name)) : entry.name.endsWith(".ts") ? [path.join(dir, entry.name)] : []));
    const pattern = /\b(Payment|PaymentEvent|PaymentState|PaymentParty|LedgerEntry|Instalment|ScheduleVersion|SaleAccount|Sale|StoredFile)\.(deleteOne|deleteMany|findOneAndDelete|findByIdAndDelete)\s*\(/;
    const offenders = files(SRC).flatMap((file) =>
      fs
        .readFileSync(file, "utf8")
        .split("\n")
        .map((line, index) => (pattern.test(line) ? `${path.relative(SRC, file)}:${index + 1}` : null))
        .filter(Boolean)
    );
    expect(offenders).toEqual([]);
  });
});

describe("model rules", () => {
  const entry = (fields: Record<string, unknown>) =>
    w.inOrg(() =>
      LedgerEntry.create({
        buyerId: docs.buyer,
        paymentId: docs.payment,
        operationId: "test",
        currency: "NGN",
        effectiveAt: new Date(),
        createdBy: w.owner._id,
        paymentEventId: new Types.ObjectId(),
        ...fields,
      })
    );

  it("ledger entries: amounts are positive whole minor units; unapplied entries have no sale; adjustments name their lot; instalment entries name the instalment", async () => {
    await expect(entry({ saleId: docs.sale, entryType: LedgerEntryType.CreditCreated, amountMinor: 0 })).rejects.toThrow();
    await expect(entry({ saleId: docs.sale, entryType: LedgerEntryType.CreditCreated, amountMinor: 10.5 })).rejects.toThrow();
    await expect(entry({ saleId: docs.sale, entryType: LedgerEntryType.UnappliedRefunded, amountMinor: 100 })).rejects.toThrow(/unapplied money has none/);
    await expect(entry({ entryType: LedgerEntryType.Allocation, amountMinor: 100, instalmentId: new Types.ObjectId() })).rejects.toThrow(/name the sale/);
    await expect(entry({ saleId: docs.sale, entryType: LedgerEntryType.CreditRefunded, amountMinor: 100 })).rejects.toThrow(/names its lot/);
    await expect(entry({ saleId: docs.sale, entryType: LedgerEntryType.Allocation, amountMinor: 100 })).rejects.toThrow(/name the instalment/);
    await expect(entry({ saleId: docs.sale, entryType: LedgerEntryType.CreditCreated, amountMinor: 100, paymentEventId: undefined })).rejects.toThrow(/what caused it/);
  });

  it("payment events: chain keys only on match and verification events; refunds carry payout details; rejections, reversals, refunds and corrections need a reason", async () => {
    const event = (fields: Record<string, unknown>) =>
      w.inOrg(() => PaymentEvent.create({ paymentId: docs.payment, sequence: 50 + Math.floor(Math.random() * 1000), effectiveAt: new Date(), actorType: PaymentActorType.User, ...fields }));
    await expect(event({ type: PaymentEventType.Reversed, amountMinor: 100, reason: "x", chainKey: "verify:root" })).rejects.toThrow(/chain key/);
    await expect(event({ type: PaymentEventType.VerificationRejected, chainKey: "verify:x" })).rejects.toThrow(/reason/);
    await expect(event({ type: PaymentEventType.Refunded, amountMinor: 100, reason: "x" })).rejects.toThrow(/payout details/);
    await expect(event({ type: PaymentEventType.Reversed, reason: "x" })).rejects.toThrow(/amount/);
  });

  it("payments are whole minor units above zero; a sale's deposit can't exceed its price", async () => {
    await expect(w.inOrg(() => Payment.create({ amountMinor: 0, currency: "NGN", paidAt: new Date(), method: PaymentMethod.Cash, source: PaymentSource.Manual, createdBy: w.owner._id }))).rejects.toThrow();
    const sale = await w.inOrg(() => Sale.findById(docs.sale));
    sale!.depositMinor = sale!.priceMinor + 1;
    await expect(w.inOrg(() => sale!.validate())).rejects.toThrow(/deposit can't be more than the price/);
  });
});
