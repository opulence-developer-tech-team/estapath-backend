import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Types } from "mongoose";
import { at, createLedgerWorld, day, equalTerms, ILedgerWorld, naira, realTime } from "../helpers/ledger";
import { ledgerService } from "../../src/ledger/service";
import { ledgerHistory } from "../../src/ledger/history";
import { HistoryView } from "../../src/ledger/enum";
import { Payment } from "../../src/payment/entity";
import { PaymentMethod, PaymentSource } from "../../src/payment/enum";
import { PaymentParty } from "../../src/paymentParty/entity";
import { PaymentEvent } from "../../src/paymentEvent/entity";
import { PaymentActorType, PaymentEventType } from "../../src/paymentEvent/enum";
import { PaymentState } from "../../src/paymentState/entity";
import { VerificationStatus } from "../../src/paymentState/enum";
import { LedgerEntry } from "../../src/ledgerEntry/entity";
import { LedgerEntryType } from "../../src/ledgerEntry/enum";
import { ILedgerEntry } from "../../src/ledgerEntry/interface";
import { SaleAccount } from "../../src/saleAccount/entity";
import { Sale } from "../../src/sale/entity";
import { Instalment } from "../../src/instalment/entity";
import { Buyer } from "../../src/buyer/entity";
import { BuyerStage } from "../../src/buyer/enum";
import { Unit } from "../../src/unit/entity";
import { UnitStatus } from "../../src/unit/enum";
import { AuditEvent } from "../../src/auditEvent/entity";
import { AuditAction } from "../../src/auditEvent/enum";

// 04 §4: each worked example is its own test, with exactly the documents,
// amounts, effectiveAt values and transaction boundaries the document shows
// (amounts in kobo). One sale tells the whole story, so the tests run in
// order and example 8 reconstructs what examples 1–7 wrote.

let w: ILedgerWorld;
const ids: Record<string, Types.ObjectId> = {};
// The ledger entries by their names in 04 (L1 … L19).
const L: Record<string, ILedgerEntry> = {};
// The payment events by their names in 04 (E1 … E23).
const E: Record<string, Types.ObjectId> = {};

const iso = (value?: Date) => value?.toISOString();
const str = (value?: Types.ObjectId | string) => (value ? String(value) : undefined);

const entriesOf = (operationId: string) => w.inOrg(() => LedgerEntry.find({ operationId }).sort({ _id: 1 }).lean<ILedgerEntry[]>());
const eventsOf = (paymentId: Types.ObjectId) => w.inOrg(() => PaymentEvent.find({ paymentId }).sort({ sequence: 1 }).lean());
const account = (saleId: Types.ObjectId) => w.inOrg(() => SaleAccount.findOne({ saleId }).lean());
const state = (paymentId: Types.ObjectId) => w.inOrg(() => PaymentState.findOne({ paymentId }).lean());
const instalmentsOf = (saleId: Types.ObjectId) => w.inOrg(() => Instalment.find({ saleId }).sort({ sequence: 1 }).lean());
// The entries an operation wrote: every operation's entries share its operationId.
const lastOperationEntries = async (saleOrPaymentAccount: { lastOperationId: string } | null) => entriesOf(saleOrPaymentAccount!.lastOperationId);

const record = (actor: ILedgerWorld["rep"], amount: number, paidAt: string, buyer?: Types.ObjectId, sale?: Types.ObjectId, extra = {}) =>
  w.inOrg(() =>
    ledgerService.recordPayment(actor, {
      amountMinor: naira(amount),
      paidAt: day(paidAt),
      method: PaymentMethod.BankTransfer,
      buyerId: buyer ? String(buyer) : undefined,
      saleId: sale ? String(sale) : undefined,
      ...extra,
    })
  );

const confirm = (paymentId: Types.ObjectId, extra = {}) => w.inOrg(() => ledgerService.confirm(w.admin, { paymentId: String(paymentId), ...extra }));

// What an entry should be, field by field.
const expectEntry = (
  entry: ILedgerEntry,
  expected: {
    entryType: LedgerEntryType;
    amount: number;
    payment: Types.ObjectId;
    sale?: Types.ObjectId;
    buyer: Types.ObjectId;
    instalment?: Types.ObjectId;
    adjusts?: ILedgerEntry;
    event?: Types.ObjectId;
    effectiveAt: string;
    createdAt: string;
  }
) => {
  expect({
    entryType: entry.entryType,
    amountMinor: entry.amountMinor,
    currency: entry.currency,
    paymentId: str(entry.paymentId),
    saleId: str(entry.saleId),
    buyerId: str(entry.buyerId),
    instalmentId: str(entry.instalmentId),
    adjustsEntryId: str(entry.adjustsEntryId),
    paymentEventId: str(entry.paymentEventId),
    effectiveAt: iso(entry.effectiveAt),
    createdAt: iso(entry.createdAt),
  }).toEqual({
    entryType: expected.entryType,
    amountMinor: naira(expected.amount),
    currency: "NGN",
    paymentId: str(expected.payment),
    saleId: str(expected.sale),
    buyerId: str(expected.buyer),
    instalmentId: str(expected.instalment),
    adjustsEntryId: str(expected.adjusts?._id),
    paymentEventId: str(expected.event),
    effectiveAt: expected.effectiveAt,
    createdAt: expected.createdAt,
  });
};

beforeAll(async () => {
  w = await createLedgerWorld();
  ids.B1 = await w.newBuyer("Ada Nwosu", w.rep._id);
  ids.B2 = await w.newBuyer("Chinedu Okeke", w.rep._id);
  ids.B3 = await w.newBuyer("Bola Ade", w.rep._id);
  ids.unitA12 = await w.newUnit("A-12", naira(5_000_000));
  ids.unitB7 = await w.newUnit("B-7", naira(4_000_000));
  ids.unitC3 = await w.newUnit("C-3", naira(3_000_000));

  // Sale S1 (04 §4): ₦5,000,000, deposit ₦1,000,000 due 15 Jan, four monthly
  // instalments of ₦1,000,000 from 1 Feb.
  at("2026-01-15T08:00:00.000Z");
  const { sale } = await w.inOrg(() =>
    ledgerService.createSale(w.owner, {
      buyerId: String(ids.B1),
      unitId: String(ids.unitA12),
      terms: equalTerms(naira(1_000_000), 4),
      saleDate: "2026-01-15",
      firstDueDate: "2026-02-01",
    })
  );
  ids.S1 = sale._id;
  const [i0, i1, i2, i3, i4] = await instalmentsOf(ids.S1);
  Object.assign(ids, { I0: i0._id, I1: i1._id, I2: i2._id, I3: i3._id, I4: i4._id });
});

afterAll(realTime);

describe("04 worked examples", () => {
  it("Sale S1 has the schedule of 04 §4", async () => {
    const rows = await instalmentsOf(ids.S1);
    expect(rows.map((row) => [row.sequence, row.kind, row.dueDate, row.amountDueMinor])).toEqual([
      [0, "deposit", "2026-01-15", naira(1_000_000)],
      [1, "instalment", "2026-02-01", naira(1_000_000)],
      [2, "instalment", "2026-03-01", naira(1_000_000)],
      [3, "instalment", "2026-04-01", naira(1_000_000)],
      [4, "instalment", "2026-05-01", naira(1_000_000)],
    ]);
    const s1 = await account(ids.S1);
    expect({ version: s1?.version, paid: s1?.paidMinor, balance: s1?.balanceMinor, credit: s1?.creditMinor }).toEqual({ version: 0, paid: 0, balance: naira(5_000_000), credit: 0 });
    expect((await w.inOrg(() => Unit.findById(ids.unitA12).lean()))?.status).toBe(UnitStatus.Sold);
  });

  it("Example 1 — a partial payment: T1 record (pending, no entry), T2 confirm (L1 on I0, SaleAccount v0 → v1)", async () => {
    // T1 — record payment (15 Jan, rep).
    at("2026-01-15T10:02:00.000Z");
    const p1 = await record(w.rep, 600_000, "2026-01-15", ids.B1, ids.S1, { reference: "TRF-88121", senderName: "Ada N.", senderBank: "GTBank" });
    ids.P1 = p1._id;
    const payment = await w.inOrg(() => Payment.findById(ids.P1).lean());
    expect({
      organizationId: str(payment?.organizationId),
      currency: payment?.currency,
      amountMinor: payment?.amountMinor,
      paidAt: iso(payment?.paidAt),
      method: payment?.method,
      reference: payment?.reference,
      source: payment?.source,
      initialBuyerId: str(payment?.initialBuyerId),
      initialSaleId: str(payment?.initialSaleId),
      createdBy: str(payment?.createdBy),
      createdAt: iso(payment?.createdAt),
    }).toEqual({
      organizationId: str(w.organizationId),
      currency: "NGN",
      amountMinor: 60_000_000,
      paidAt: "2026-01-15T00:00:00.000Z",
      method: PaymentMethod.BankTransfer,
      reference: "TRF-88121",
      source: PaymentSource.Manual,
      initialBuyerId: str(ids.B1),
      initialSaleId: str(ids.S1),
      createdBy: str(w.rep._id),
      createdAt: "2026-01-15T10:02:00.000Z",
    });
    const party = await w.inOrg(() => PaymentParty.findOne({ paymentId: ids.P1 }).lean());
    expect({ senderName: party?.senderName, senderBank: party?.senderBank, organizationId: str(party?.organizationId) }).toEqual({
      senderName: "Ada N.",
      senderBank: "GTBank",
      organizationId: str(w.organizationId),
    });
    const [e1] = await eventsOf(ids.P1);
    E.E1 = e1._id;
    expect({ sequence: e1.sequence, type: e1.type, chainKey: e1.chainKey, buyerId: str(e1.buyerId), saleId: str(e1.saleId), expected: e1.expectedInstalmentIds, actor: str(e1.actorUserId) }).toEqual({
      sequence: 1,
      type: PaymentEventType.Matched,
      chainKey: "match:root",
      buyerId: str(ids.B1),
      saleId: str(ids.S1),
      expected: [],
      actor: str(w.rep._id),
    });
    // No ledger entry: pending verification changes no balance.
    expect(await w.inOrg(() => LedgerEntry.countDocuments({ paymentId: ids.P1 }))).toBe(0);
    expect((await state(ids.P1))?.verificationStatus).toBe(VerificationStatus.PendingVerification);
    expect((await account(ids.S1))?.version).toBe(0);

    // T2 — confirm (16 Jan, admin).
    at("2026-01-16T09:00:00.000Z");
    await confirm(ids.P1);
    const events = await eventsOf(ids.P1);
    expect(events).toHaveLength(2);
    const e2 = events[1];
    E.E2 = e2._id;
    expect({ sequence: e2.sequence, type: e2.type, chainKey: e2.chainKey, actor: str(e2.actorUserId), createdAt: iso(e2.createdAt) }).toEqual({
      sequence: 2,
      type: PaymentEventType.VerificationConfirmed,
      chainKey: "verify:root",
      actor: str(w.admin._id),
      createdAt: "2026-01-16T09:00:00.000Z",
    });
    const s1 = await account(ids.S1);
    const [l1, ...others] = await lastOperationEntries(s1);
    expect(others).toHaveLength(0);
    L.L1 = l1;
    expectEntry(l1, { entryType: LedgerEntryType.Allocation, amount: 600_000, payment: ids.P1, sale: ids.S1, buyer: ids.B1, instalment: ids.I0, event: E.E2, effectiveAt: "2026-01-15T00:00:00.000Z", createdAt: "2026-01-16T09:00:00.000Z" });
    // SaleAccount, filter { saleId: S1, version: 0 } → version 1.
    expect({ version: s1?.version, paid: s1?.paidMinor, balance: s1?.balanceMinor, credit: s1?.creditMinor }).toEqual({ version: 1, paid: 60_000_000, balance: 440_000_000, credit: 0 });
    // I0 partly paid: ₦600,000 of ₦1,000,000.
    expect(s1?.instalments[0]).toMatchObject({ sequence: 0, amountDueMinor: naira(1_000_000), paidMinor: naira(600_000) });
    expect(await w.inOrg(() => AuditEvent.countDocuments({ action: AuditAction.PaymentRecorded, entityId: ids.P1 }))).toBe(1);
    expect(await w.inOrg(() => AuditEvent.countDocuments({ action: AuditAction.PaymentConfirmed, entityId: ids.P1 }))).toBe(1);
  });

  it("Example 2 — one payment covering several instalments: L2 I0, L3 I1, L4 I2 (a prepayment), SaleAccount v1 → v2", async () => {
    at("2026-02-03T10:00:00.000Z");
    ids.P2 = (await record(w.rep, 2_400_000, "2026-02-03", ids.B1, ids.S1))._id;
    E.E3 = (await eventsOf(ids.P2))[0]._id;
    at("2026-02-04T09:00:00.000Z");
    await confirm(ids.P2);
    const [, e4] = await eventsOf(ids.P2);
    E.E4 = e4._id;
    expect({ type: e4.type, chainKey: e4.chainKey }).toEqual({ type: PaymentEventType.VerificationConfirmed, chainKey: "verify:root" });

    const s1 = await account(ids.S1);
    const [l2, l3, l4, ...others] = await lastOperationEntries(s1);
    expect(others).toHaveLength(0);
    Object.assign(L, { L2: l2, L3: l3, L4: l4 });
    const common = { entryType: LedgerEntryType.Allocation, payment: ids.P2, sale: ids.S1, buyer: ids.B1, event: E.E4, effectiveAt: "2026-02-03T00:00:00.000Z", createdAt: "2026-02-04T09:00:00.000Z" };
    expectEntry(l2, { ...common, instalment: ids.I0, amount: 400_000 });
    expectEntry(l3, { ...common, instalment: ids.I1, amount: 1_000_000 });
    expectEntry(l4, { ...common, instalment: ids.I2, amount: 1_000_000 });
    expect(s1?.version).toBe(2);
    expect(s1?.balanceMinor).toBe(naira(2_000_000));
    // Sum of P2's lots = its confirmed amount.
    expect(l2.amountMinor + l3.amountMinor + l4.amountMinor).toBe(naira(2_400_000));
    expect(await state(ids.P2)).toMatchObject({ appliedMinor: naira(2_400_000), creditMinor: 0, unappliedMinor: 0 });
  });

  it("Example 3 — overpayment creates credit: L5 I3, L6 I4, L7 credit ₦300,000; balance 0", async () => {
    at("2026-03-20T10:00:00.000Z");
    ids.P3 = (await record(w.rep, 2_300_000, "2026-03-20", ids.B1, ids.S1))._id;
    at("2026-03-21T09:00:00.000Z");
    await confirm(ids.P3);
    const e6 = (await eventsOf(ids.P3))[1]._id;
    const s1 = await account(ids.S1);
    const [l5, l6, l7, ...others] = await lastOperationEntries(s1);
    expect(others).toHaveLength(0);
    Object.assign(L, { L5: l5, L6: l6, L7: l7 });
    const common = { payment: ids.P3, sale: ids.S1, buyer: ids.B1, event: e6, effectiveAt: "2026-03-20T00:00:00.000Z", createdAt: "2026-03-21T09:00:00.000Z" };
    expectEntry(l5, { ...common, entryType: LedgerEntryType.Allocation, instalment: ids.I3, amount: 1_000_000 });
    expectEntry(l6, { ...common, entryType: LedgerEntryType.Allocation, instalment: ids.I4, amount: 1_000_000 });
    expectEntry(l7, { ...common, entryType: LedgerEntryType.CreditCreated, amount: 300_000 });
    expect({ balance: s1?.balanceMinor, credit: s1?.creditMinor, fullyPaid: s1?.isFullyPaid }).toEqual({ balance: 0, credit: naira(300_000), fullyPaid: true });
    expect((await w.inOrg(() => Buyer.findById(ids.B1).lean()))?.stage).toBe(BuyerStage.FullyPaid);
  });

  it("Example 4 — two partial refunds against one payment: L8 and L9 adjust L7; the third (₦200,000) is refused with 409 and writes nothing", async () => {
    const refund = (amount: number, paidOutAt: string, reference: string) =>
      w.inOrg(() =>
        ledgerService.refund(w.owner, { paymentId: String(ids.P3), amountMinor: naira(amount), method: PaymentMethod.BankTransfer, payoutReference: reference, paidOutAt: day(paidOutAt), reason: "credit returned" })
      );
    at("2026-03-25T12:00:00.000Z");
    await refund(100_000, "2026-03-25", "PO-1");
    at("2026-03-28T12:00:00.000Z");
    await refund(50_000, "2026-03-28", "PO-2");

    const events = await eventsOf(ids.P3);
    const [e7, e8] = events.slice(2);
    E.E7 = e7._id;
    E.E8 = e8._id;
    expect({ type: e7.type, amount: e7.amountMinor, method: e7.refund?.method, reference: e7.refund?.payoutReference, effectiveAt: iso(e7.effectiveAt), chainKey: e7.chainKey }).toEqual({
      type: PaymentEventType.Refunded,
      amount: naira(100_000),
      method: PaymentMethod.BankTransfer,
      reference: "PO-1",
      effectiveAt: "2026-03-25T00:00:00.000Z",
      chainKey: undefined,
    });
    const [l8] = await entriesOf((await w.inOrg(() => LedgerEntry.findOne({ paymentEventId: E.E7 }).lean()))!.operationId);
    const [l9] = await entriesOf((await w.inOrg(() => LedgerEntry.findOne({ paymentEventId: E.E8 }).lean()))!.operationId);
    Object.assign(L, { L8: l8, L9: l9 });
    expectEntry(l8, { entryType: LedgerEntryType.CreditRefunded, amount: 100_000, payment: ids.P3, sale: ids.S1, buyer: ids.B1, adjusts: L.L7, event: E.E7, effectiveAt: "2026-03-25T00:00:00.000Z", createdAt: "2026-03-25T12:00:00.000Z" });
    expectEntry(l9, { entryType: LedgerEntryType.CreditRefunded, amount: 50_000, payment: ids.P3, sale: ids.S1, buyer: ids.B1, adjusts: L.L7, event: E.E8, effectiveAt: "2026-03-28T00:00:00.000Z", createdAt: "2026-03-28T12:00:00.000Z" });

    // T9: ₦150,000 refundable < ₦200,000 → 409, nothing written.
    const before = { events: events.length, entries: await w.inOrg(() => LedgerEntry.countDocuments()), version: (await account(ids.S1))?.version };
    await expect(refund(200_000, "2026-03-28", "PO-3")).rejects.toMatchObject({ status: 409, data: { limitMinor: naira(150_000) } });
    expect({ events: (await eventsOf(ids.P3)).length, entries: await w.inOrg(() => LedgerEntry.countDocuments()), version: (await account(ids.S1))?.version }).toEqual(before);

    expect((await account(ids.S1))?.creditMinor).toBe(naira(150_000));
    // Received stays ₦2,300,000 for P3; refunded is reported separately.
    expect(await state(ids.P3)).toMatchObject({ amountMinor: naira(2_300_000), refundedMinor: naira(150_000), creditMinor: naira(150_000), appliedMinor: naira(2_000_000) });
  });

  it("Example 5 — 5a partial reversal (L10 adjusts L4, L11 credit applied from P3 to I2) and 5b full reversal (L13 adjusts L12)", async () => {
    // 5a — 5 Apr: ₦500,000 of P2 recalled.
    at("2026-04-05T10:00:00.000Z");
    await w.inOrg(() => ledgerService.reverse(w.owner, { paymentId: String(ids.P2), amountMinor: naira(500_000), reason: "bank recall" }));
    const e10 = (await eventsOf(ids.P2))[2];
    E.E10 = e10._id;
    expect({ type: e10.type, amount: e10.amountMinor, reason: e10.reason, effectiveAt: iso(e10.effectiveAt) }).toEqual({
      type: PaymentEventType.Reversed,
      amount: naira(500_000),
      reason: "bank recall",
      effectiveAt: "2026-02-03T00:00:00.000Z",
    });
    let s1 = await account(ids.S1);
    const [l10, l11, ...others] = await lastOperationEntries(s1);
    expect(others).toHaveLength(0);
    Object.assign(L, { L10: l10, L11: l11 });
    expectEntry(l10, { entryType: LedgerEntryType.AllocationReversed, amount: 500_000, payment: ids.P2, sale: ids.S1, buyer: ids.B1, instalment: ids.I2, adjusts: L.L4, event: E.E10, effectiveAt: "2026-02-03T00:00:00.000Z", createdAt: "2026-04-05T10:00:00.000Z" });
    // credit_applied keeps P3, the credit lot's payment (correction 7).
    expectEntry(l11, { entryType: LedgerEntryType.CreditApplied, amount: 150_000, payment: ids.P3, sale: ids.S1, buyer: ids.B1, instalment: ids.I2, adjusts: L.L7, event: E.E10, effectiveAt: "2026-04-05T10:00:00.000Z", createdAt: "2026-04-05T10:00:00.000Z" });
    expect({ paid: s1?.paidMinor, balance: s1?.balanceMinor, credit: s1?.creditMinor }).toEqual({ paid: naira(4_650_000), balance: naira(350_000), credit: 0 });
    const on5Apr = await w.inOrg(() => ledgerHistory.salePosition(ids.S1, "2026-04-05", HistoryView.AsRecorded));
    expect({ overdue: on5Apr.overdueMinor, since: on5Apr.overdueSince }).toEqual({ overdue: naira(350_000), since: "2026-03-01" });
    expect((await w.inOrg(() => Buyer.findById(ids.B1).lean()))?.stage).toBe(BuyerStage.PayingInstalments);

    // 5b — P4 ₦350,000 paid 8 Apr, confirmed 9 Apr (L12), bounced 20 Apr (L13).
    at("2026-04-08T10:00:00.000Z");
    ids.P4 = (await record(w.rep, 350_000, "2026-04-08", ids.B1, ids.S1))._id;
    at("2026-04-09T09:00:00.000Z");
    await confirm(ids.P4);
    s1 = await account(ids.S1);
    const [l12] = await lastOperationEntries(s1);
    L.L12 = l12;
    expectEntry(l12, { entryType: LedgerEntryType.Allocation, amount: 350_000, payment: ids.P4, sale: ids.S1, buyer: ids.B1, instalment: ids.I2, event: (await eventsOf(ids.P4))[1]._id, effectiveAt: "2026-04-08T00:00:00.000Z", createdAt: "2026-04-09T09:00:00.000Z" });
    expect(s1?.isFullyPaid).toBe(true);

    at("2026-04-20T10:00:00.000Z");
    await w.inOrg(() => ledgerService.reverse(w.owner, { paymentId: String(ids.P4), amountMinor: naira(350_000), reason: "transfer bounced" }));
    E.E13 = (await eventsOf(ids.P4))[2]._id;
    s1 = await account(ids.S1);
    const [l13, ...rest] = await lastOperationEntries(s1);
    expect(rest).toHaveLength(0);
    L.L13 = l13;
    expectEntry(l13, { entryType: LedgerEntryType.AllocationReversed, amount: 350_000, payment: ids.P4, sale: ids.S1, buyer: ids.B1, instalment: ids.I2, adjusts: L.L12, event: E.E13, effectiveAt: "2026-04-08T00:00:00.000Z", createdAt: "2026-04-20T10:00:00.000Z" });
    expect({ paid: s1?.paidMinor, balance: s1?.balanceMinor }).toEqual({ paid: naira(4_650_000), balance: naira(350_000) });
    expect(await state(ids.P4)).toMatchObject({ reversedMinor: naira(350_000), appliedMinor: 0, unappliedMinor: 0 });
  });

  it("Example 6 — a rejected receipt (E15, verify:root) later corrected (E16, verify:E15, L14 dated 22 Apr)", async () => {
    at("2026-04-22T15:00:00.000Z");
    ids.P5 = (await record(w.rep, 350_000, "2026-04-22", ids.B1, ids.S1))._id;
    at("2026-04-23T09:00:00.000Z");
    await w.inOrg(() => ledgerService.reject(w.admin, { paymentId: String(ids.P5), reason: "not in bank statement" }));
    const e15 = (await eventsOf(ids.P5))[1];
    E.E15 = e15._id;
    expect({ type: e15.type, chainKey: e15.chainKey, reason: e15.reason }).toEqual({ type: PaymentEventType.VerificationRejected, chainKey: "verify:root", reason: "not in bank statement" });
    expect(await w.inOrg(() => LedgerEntry.countDocuments({ paymentId: ids.P5 }))).toBe(0);

    at("2026-04-25T09:00:00.000Z");
    await confirm(ids.P5, { supersedesEventId: String(E.E15), reason: "arrived 22 Apr, late on statement" });
    const e16 = (await eventsOf(ids.P5))[2];
    E.E16 = e16._id;
    expect({ type: e16.type, supersedes: str(e16.supersedesEventId), chainKey: e16.chainKey, reason: e16.reason }).toEqual({
      type: PaymentEventType.VerificationConfirmed,
      supersedes: str(E.E15),
      chainKey: `verify:${E.E15}`,
      reason: "arrived 22 Apr, late on statement",
    });
    const s1 = await account(ids.S1);
    const [l14] = await lastOperationEntries(s1);
    L.L14 = l14;
    expectEntry(l14, { entryType: LedgerEntryType.Allocation, amount: 350_000, payment: ids.P5, sale: ids.S1, buyer: ids.B1, instalment: ids.I2, event: E.E16, effectiveAt: "2026-04-22T00:00:00.000Z", createdAt: "2026-04-25T09:00:00.000Z" });
    expect({ paid: s1?.paidMinor, credit: s1?.creditMinor, fullyPaid: s1?.isFullyPaid }).toEqual({ paid: naira(5_000_000), credit: 0, fullyPaid: true });
    // The original rejection is never edited; the current outcome is the tip.
    expect((await w.inOrg(() => PaymentEvent.findById(E.E15).lean()))?.reason).toBe("not in bank statement");
    expect((await state(ids.P5))?.currentVerificationEventId).toEqual(E.E16);

    // E15 can be corrected only once, and there is only one verify:root:
    // the index refuses a second document even if the service had a bug.
    await expect(confirm(ids.P5, { supersedesEventId: String(E.E15), reason: "again" })).rejects.toMatchObject({ status: 409 });
    const duplicate = { paymentId: ids.P5, sequence: 9, type: PaymentEventType.VerificationConfirmed, effectiveAt: new Date(), actorType: PaymentActorType.User, reason: "x" };
    await expect(w.inOrg(() => PaymentEvent.create({ ...duplicate, chainKey: `verify:${E.E15}`, supersedesEventId: E.E15 }))).rejects.toMatchObject({ code: 11000 });
    await expect(w.inOrg(() => PaymentEvent.create({ ...duplicate, chainKey: "verify:root" }))).rejects.toMatchObject({ code: 11000 });
  });

  it("Example 7 — a payment matched to the wrong buyer, then corrected in one transaction touching both sales (E19, L16 on S1, L17 on S2)", async () => {
    // Sale S2 (Chinedu): J0 due 1 Feb, J1–J3 due 1 Mar, 1 Apr, 1 May; J0–J2 already paid.
    at("2026-02-01T08:00:00.000Z");
    const { sale } = await w.inOrg(() =>
      ledgerService.createSale(w.owner, { buyerId: String(ids.B2), unitId: String(ids.unitB7), terms: equalTerms(naira(1_000_000), 3), saleDate: "2026-02-01", firstDueDate: "2026-03-01" })
    );
    ids.S2 = sale._id;
    const j = await instalmentsOf(ids.S2);
    ids.J3 = j[3]._id;
    expect(j.map((row) => row.dueDate)).toEqual(["2026-02-01", "2026-03-01", "2026-04-01", "2026-05-01"]);
    at("2026-02-01T09:00:00.000Z");
    const earlier = await record(w.rep, 3_000_000, "2026-02-01", ids.B2, ids.S2);
    at("2026-02-01T10:00:00.000Z");
    await confirm(earlier._id);
    const s2Before = await account(ids.S2);

    // 28 Apr: Chinedu pays ₦1,000,000 (P6); the rep matches it to S1 by mistake (E17).
    at("2026-04-28T11:00:00.000Z");
    ids.P6 = (await record(w.rep, 1_000_000, "2026-04-28", ids.B1, ids.S1))._id;
    const e17 = (await eventsOf(ids.P6))[0];
    E.E17 = e17._id;
    expect(e17.chainKey).toBe("match:root");
    // 29 Apr: confirmed (E18); S1 is fully paid, so it becomes credit (L15).
    at("2026-04-29T09:00:00.000Z");
    await confirm(ids.P6);
    E.E18 = (await eventsOf(ids.P6))[1]._id;
    const s1Before = await account(ids.S1);
    const [l15] = await lastOperationEntries(s1Before);
    L.L15 = l15;
    expectEntry(l15, { entryType: LedgerEntryType.CreditCreated, amount: 1_000_000, payment: ids.P6, sale: ids.S1, buyer: ids.B1, event: E.E18, effectiveAt: "2026-04-28T00:00:00.000Z", createdAt: "2026-04-29T09:00:00.000Z" });

    // T19 — 2 May: re-matched to Chinedu's S2.
    at("2026-05-02T09:00:00.000Z");
    await w.inOrg(() => ledgerService.match(w.admin, { paymentId: String(ids.P6), buyerId: String(ids.B2), saleId: String(ids.S2), supersedesEventId: String(E.E17), reason: "wrong buyer" }));
    const e19 = (await eventsOf(ids.P6))[2];
    E.E19 = e19._id;
    expect({ type: e19.type, buyerId: str(e19.buyerId), saleId: str(e19.saleId), supersedes: str(e19.supersedesEventId), chainKey: e19.chainKey, reason: e19.reason }).toEqual({
      type: PaymentEventType.Matched,
      buyerId: str(ids.B2),
      saleId: str(ids.S2),
      supersedes: str(E.E17),
      chainKey: `match:${E.E17}`,
      reason: "wrong buyer",
    });
    // One transaction: both entries share one operationId.
    const s1 = await account(ids.S1);
    const s2 = await account(ids.S2);
    expect(s1?.lastOperationId).toBe(s2?.lastOperationId);
    const [l16, l17, ...others] = await lastOperationEntries(s1);
    expect(others).toHaveLength(0);
    Object.assign(L, { L16: l16, L17: l17 });
    expectEntry(l16, { entryType: LedgerEntryType.CreditReleased, amount: 1_000_000, payment: ids.P6, sale: ids.S1, buyer: ids.B1, adjusts: L.L15, event: E.E19, effectiveAt: "2026-04-28T00:00:00.000Z", createdAt: "2026-05-02T09:00:00.000Z" });
    expectEntry(l17, { entryType: LedgerEntryType.Allocation, amount: 1_000_000, payment: ids.P6, sale: ids.S2, buyer: ids.B2, instalment: ids.J3, event: E.E19, effectiveAt: "2026-04-28T00:00:00.000Z", createdAt: "2026-05-02T09:00:00.000Z" });
    // SaleAccount S1 and S2 both bumped.
    expect(s1?.version).toBe((s1Before?.version ?? 0) + 1);
    expect(s2?.version).toBe((s2Before?.version ?? 0) + 1);
    // P6's invariant: ₦1,000,000 = applied 1,000,000 + credit 0 + unapplied 0.
    expect(await state(ids.P6)).toMatchObject({ appliedMinor: naira(1_000_000), creditMinor: 0, unappliedMinor: 0, currentBuyerId: ids.B2, currentSaleId: ids.S2 });
    expect({ s1Credit: s1?.creditMinor, s2FullyPaid: s2?.isFullyPaid }).toEqual({ s1Credit: 0, s2FullyPaid: true });
  });

  it("Example 8 — S1 reconstructed as of 15 Feb, 10 Apr and 24 Apr, as recorded and as corrected", async () => {
    // The entries on S1 with both timestamps (04 example 8's table).
    const rows = await w.inOrg(() => LedgerEntry.find({ saleId: ids.S1 }).sort({ createdAt: 1, _id: 1 }).lean());
    const date = (value: Date) => value.toISOString().slice(0, 10);
    expect(rows.map((row) => [row.entryType, row.amountMinor / 100, date(row.effectiveAt), date(row.createdAt)])).toEqual([
      ["allocation", 600_000, "2026-01-15", "2026-01-16"],
      ["allocation", 400_000, "2026-02-03", "2026-02-04"],
      ["allocation", 1_000_000, "2026-02-03", "2026-02-04"],
      ["allocation", 1_000_000, "2026-02-03", "2026-02-04"],
      ["allocation", 1_000_000, "2026-03-20", "2026-03-21"],
      ["allocation", 1_000_000, "2026-03-20", "2026-03-21"],
      ["credit_created", 300_000, "2026-03-20", "2026-03-21"],
      ["credit_refunded", 100_000, "2026-03-25", "2026-03-25"],
      ["credit_refunded", 50_000, "2026-03-28", "2026-03-28"],
      ["allocation_reversed", 500_000, "2026-02-03", "2026-04-05"],
      ["credit_applied", 150_000, "2026-04-05", "2026-04-05"],
      ["allocation", 350_000, "2026-04-08", "2026-04-09"],
      ["allocation_reversed", 350_000, "2026-04-08", "2026-04-20"],
      ["allocation", 350_000, "2026-04-22", "2026-04-25"],
      ["credit_created", 1_000_000, "2026-04-28", "2026-04-29"],
      ["credit_released", 1_000_000, "2026-04-28", "2026-05-02"],
    ]);
    expect(rows.map((row) => String(row._id))).toEqual(["L1", "L2", "L3", "L4", "L5", "L6", "L7", "L8", "L9", "L10", "L11", "L12", "L13", "L14", "L15", "L16"].map((name) => String(L[name]._id)));

    const position = async (asOf: string, view: HistoryView) => {
      const p = await w.inOrg(() => ledgerHistory.salePosition(ids.S1, asOf, view));
      const [i0, i1, i2, i3, i4] = p.instalments.map((row) => row.paidMinor / 100);
      return { i0, i1, i2, i3, i4, paid: p.paidMinor / 100, balance: p.balanceMinor / 100, credit: p.creditMinor / 100, overdue: p.overdueMinor / 100, reversed: p.reversedMinor / 100, refunded: p.refundedMinor / 100 };
    };

    // View 1: as recorded (what the books said on that day).
    expect(await position("2026-02-15", HistoryView.AsRecorded)).toEqual({ i0: 1_000_000, i1: 1_000_000, i2: 1_000_000, i3: 0, i4: 0, paid: 3_000_000, balance: 2_000_000, credit: 0, overdue: 0, reversed: 0, refunded: 0 });
    expect(await position("2026-04-10", HistoryView.AsRecorded)).toEqual({ i0: 1_000_000, i1: 1_000_000, i2: 1_000_000, i3: 1_000_000, i4: 1_000_000, paid: 5_000_000, balance: 0, credit: 0, overdue: 0, reversed: 500_000, refunded: 150_000 });
    expect(await position("2026-04-24", HistoryView.AsRecorded)).toEqual({ i0: 1_000_000, i1: 1_000_000, i2: 650_000, i3: 1_000_000, i4: 1_000_000, paid: 4_650_000, balance: 350_000, credit: 0, overdue: 350_000, reversed: 850_000, refunded: 150_000 });

    // View 2: as corrected (the true position, using everything known today).
    const corrected = async (asOf: string) => {
      const { reversed: _r, refunded: _f, ...rest } = await position(asOf, HistoryView.AsCorrected);
      return rest;
    };
    expect(await corrected("2026-02-15")).toEqual({ i0: 1_000_000, i1: 1_000_000, i2: 500_000, i3: 0, i4: 0, paid: 2_500_000, balance: 2_500_000, credit: 0, overdue: 0 });
    expect(await corrected("2026-04-10")).toEqual({ i0: 1_000_000, i1: 1_000_000, i2: 650_000, i3: 1_000_000, i4: 1_000_000, paid: 4_650_000, balance: 350_000, credit: 0, overdue: 350_000 });
    expect(await corrected("2026-04-24")).toEqual({ i0: 1_000_000, i1: 1_000_000, i2: 1_000_000, i3: 1_000_000, i4: 1_000_000, paid: 5_000_000, balance: 0, credit: 0, overdue: 0 });
  });

  it("Example 9 — reservation money with no sale: confirmed (unapplied), partly refunded (L18), then applied when S3 is created (E23, L19, P7 lastSequence 3 → 4)", async () => {
    // T20 — 1 Jun, the rep records P7 matched to Bola only.
    at("2026-06-01T10:00:00.000Z");
    ids.P7 = (await record(w.rep, 500_000, "2026-06-01", ids.B3))._id;
    const [e20] = await eventsOf(ids.P7);
    E.E20 = e20._id;
    expect({ type: e20.type, buyerId: str(e20.buyerId), saleId: e20.saleId, chainKey: e20.chainKey }).toEqual({ type: PaymentEventType.Matched, buyerId: str(ids.B3), saleId: undefined, chainKey: "match:root" });
    expect(await state(ids.P7)).toMatchObject({ verificationStatus: VerificationStatus.PendingVerification, appliedMinor: 0, unappliedMinor: 0 });

    // T21 — 2 Jun, confirmed: no entries, ₦500,000 unapplied.
    at("2026-06-02T09:00:00.000Z");
    await confirm(ids.P7);
    E.E21 = (await eventsOf(ids.P7))[1]._id;
    expect(await w.inOrg(() => LedgerEntry.countDocuments({ paymentId: ids.P7 }))).toBe(0);
    expect(await state(ids.P7)).toMatchObject({ verificationStatus: VerificationStatus.Confirmed, appliedMinor: 0, creditMinor: 0, unappliedMinor: naira(500_000), reversedMinor: 0, refundedMinor: 0 });

    // T22 — 5 Jun, ₦100,000 returned (L18: no sale, no adjusted lot).
    at("2026-06-05T12:00:00.000Z");
    await w.inOrg(() =>
      ledgerService.refund(w.owner, { paymentId: String(ids.P7), amountMinor: naira(100_000), method: PaymentMethod.BankTransfer, payoutReference: "PO-B1", paidOutAt: day("2026-06-05"), reason: "one option dropped" })
    );
    const e22 = (await eventsOf(ids.P7))[2];
    E.E22 = e22._id;
    expect({ type: e22.type, paidOutAt: iso(e22.refund?.paidOutAt), reference: e22.refund?.payoutReference }).toEqual({ type: PaymentEventType.Refunded, paidOutAt: "2026-06-05T00:00:00.000Z", reference: "PO-B1" });
    const [l18, ...none] = await w.inOrg(() => LedgerEntry.find({ paymentId: ids.P7 }).lean<ILedgerEntry[]>());
    expect(none).toHaveLength(0);
    L.L18 = l18;
    expectEntry(l18, { entryType: LedgerEntryType.UnappliedRefunded, amount: 100_000, payment: ids.P7, buyer: ids.B3, event: E.E22, effectiveAt: "2026-06-05T00:00:00.000Z", createdAt: "2026-06-05T12:00:00.000Z" });
    expect(await state(ids.P7)).toMatchObject({ unappliedMinor: naira(400_000), refundedMinor: naira(100_000), lastSequence: 3 });

    // A second refund of ₦450,000 on 6 Jun is refused (unapplied is ₦400,000).
    at("2026-06-06T12:00:00.000Z");
    await expect(
      w.inOrg(() =>
        ledgerService.refund(w.owner, { paymentId: String(ids.P7), amountMinor: naira(450_000), method: PaymentMethod.BankTransfer, payoutReference: "PO-B2", paidOutAt: day("2026-06-06"), reason: "too much" })
      )
    ).rejects.toMatchObject({ status: 409, data: { limitMinor: naira(400_000) } });

    // T23 — 10 Jun, S3 created (₦3,000,000, deposit I0 ₦600,000 due 10 Jun)
    // with "apply ₦400,000 unapplied money".
    at("2026-06-10T09:00:00.000Z");
    const { sale, appliedMinor } = await w.inOrg(() =>
      ledgerService.createSale(w.owner, {
        buyerId: String(ids.B3),
        unitId: String(ids.unitC3),
        terms: equalTerms(naira(600_000), 4),
        saleDate: "2026-06-10",
        firstDueDate: "2026-07-10",
        applyUnapplied: true,
      })
    );
    ids.S3 = sale._id;
    expect(appliedMinor).toBe(naira(400_000));
    const [k0] = await instalmentsOf(ids.S3);
    expect({ sequence: k0.sequence, dueDate: k0.dueDate, amount: k0.amountDueMinor }).toEqual({ sequence: 0, dueDate: "2026-06-10", amount: naira(600_000) });

    const e23 = (await eventsOf(ids.P7))[3];
    E.E23 = e23._id;
    expect({ sequence: e23.sequence, type: e23.type, buyerId: str(e23.buyerId), saleId: str(e23.saleId), supersedes: str(e23.supersedesEventId), chainKey: e23.chainKey, reason: e23.reason }).toEqual({
      sequence: 4,
      type: PaymentEventType.Matched,
      buyerId: str(ids.B3),
      saleId: str(ids.S3),
      supersedes: str(E.E20),
      chainKey: `match:${E.E20}`,
      reason: "applied at sale creation",
    });
    const s3 = await account(ids.S3);
    const [l19, ...others] = await lastOperationEntries(s3);
    expect(others).toHaveLength(0);
    L.L19 = l19;
    expectEntry(l19, { entryType: LedgerEntryType.Allocation, amount: 400_000, payment: ids.P7, sale: ids.S3, buyer: ids.B3, instalment: k0._id, event: E.E23, effectiveAt: "2026-06-01T00:00:00.000Z", createdAt: "2026-06-10T09:00:00.000Z" });
    // SaleAccount S3 inserted with version 1; I0 paid ₦400,000, owed ₦200,000.
    expect({ version: s3?.version, i0Paid: s3?.instalments[0].paidMinor, i0Due: s3?.instalments[0].amountDueMinor }).toEqual({ version: 1, i0Paid: naira(400_000), i0Due: naira(600_000) });
    // PaymentState P7 { lastSequence: 3 } → 4, and its invariant.
    expect(await state(ids.P7)).toMatchObject({ lastSequence: 4, appliedMinor: naira(400_000), creditMinor: 0, unappliedMinor: 0, reversedMinor: 0, refundedMinor: naira(100_000), currentSaleId: ids.S3 });
    // Same transaction: Unit sold, Sale, Buyer (hasSale, reminders on, stage).
    expect(s3?.lastOperationId).toBe(l19.operationId);
    expect((await w.inOrg(() => Unit.findById(ids.unitC3).lean()))?.status).toBe(UnitStatus.Sold);
    expect(await w.inOrg(() => Buyer.findById(ids.B3).lean())).toMatchObject({ hasSale: true, paymentReminders: true, stage: BuyerStage.PayingInstalments });
    expect((await w.inOrg(() => Sale.findById(ids.S3).lean()))?.currentScheduleVersionId).toBeDefined();

    // Reconstruction: L18 never appears in a sale's history; it is in Bola's
    // statement. In the corrected view of S3, L19 counts from 1 Jun.
    expect(await w.inOrg(() => LedgerEntry.countDocuments({ saleId: ids.S3, entryType: LedgerEntryType.UnappliedRefunded }))).toBe(0);
    const s3On1Jun = await w.inOrg(() => ledgerHistory.salePosition(ids.S3, "2026-06-01", HistoryView.AsCorrected));
    expect(s3On1Jun.instalments[0].paidMinor).toBe(naira(400_000));
    const s3On1JunRecorded = await w.inOrg(() => ledgerHistory.salePosition(ids.S3, "2026-06-01", HistoryView.AsRecorded));
    expect(s3On1JunRecorded.paidMinor).toBe(0);

    const on6Jun = await w.inOrg(() => ledgerHistory.buyerStatement(ids.B3, "2026-06-06", HistoryView.AsRecorded));
    expect({ received: on6Jun.receivedMinor, applied: on6Jun.appliedMinor, unapplied: on6Jun.unappliedMinor, refunded: on6Jun.refundedMinor, sales: on6Jun.sales.length, lines: on6Jun.lines.map((row) => row.entryId) }).toEqual({
      received: naira(500_000),
      applied: 0,
      unapplied: naira(400_000),
      refunded: naira(100_000),
      sales: 0,
      lines: [String(L.L18._id)],
    });
    const on10Jun = await w.inOrg(() => ledgerHistory.buyerStatement(ids.B3, "2026-06-10", HistoryView.AsRecorded));
    expect({ received: on10Jun.receivedMinor, applied: on10Jun.appliedMinor, unapplied: on10Jun.unappliedMinor, refunded: on10Jun.refundedMinor, sales: on10Jun.sales.map((row) => row.saleId) }).toEqual({
      received: naira(500_000),
      applied: naira(400_000),
      unapplied: 0,
      refunded: naira(100_000),
      sales: [String(ids.S3)],
    });
  });
});
