import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createLedgerWorld, ILedgerWorld, realTime } from "../helpers/ledger";
import { EXPECTED, IDatasetIds, runDataset } from "./fixtures/handCalculatedDataset";
import { ledgerHistory } from "../../src/ledger/history";
import { ledgerService } from "../../src/ledger/service";
import { HistoryView } from "../../src/ledger/enum";
import { SaleAccount } from "../../src/saleAccount/entity";
import { PaymentState } from "../../src/paymentState/entity";
import { Sale } from "../../src/sale/entity";
import { Buyer } from "../../src/buyer/entity";
import { BuyerStage } from "../../src/buyer/enum";
import { Unit } from "../../src/unit/entity";
import { UnitStatus } from "../../src/unit/enum";
import { LedgerEntry } from "../../src/ledgerEntry/entity";
import { LedgerEntryType } from "../../src/ledgerEntry/enum";
import { Payment } from "../../src/payment/entity";

// Spec §13 Phase 4 "done when": the hand-calculated dataset (fixture file,
// figures worked out by hand in its comments) matches exactly, today and as
// of past dates; and the caches rebuilt from the ledger are identical.

let w: ILedgerWorld;
let ids: IDatasetIds;
const naira = (minor: number) => minor / 100;

beforeAll(async () => {
  w = await createLedgerWorld();
  ids = await runDataset(w);
  realTime();
});

afterAll(realTime);

describe("the hand-calculated dataset", () => {
  it("covers every kind of ledger entry", async () => {
    const types = await w.inOrg(() => LedgerEntry.distinct("entryType"));
    expect([...types].sort()).toEqual(Object.values(LedgerEntryType).sort());
  });

  it("the sale's figures today match the hand calculation", async () => {
    const account = await w.inOrg(() => SaleAccount.findOne({ saleId: ids.sale }).lean());
    expect({
      instalments: account?.instalments.map((row) => [row.sequence, row.dueDate, naira(row.amountDueMinor), naira(row.paidMinor)]),
      paid: naira(account!.paidMinor),
      balance: naira(account!.balanceMinor),
      credit: naira(account!.creditMinor),
      reversed: naira(account!.reversedMinor),
      refunded: naira(account!.refundedMinor),
      isFullyPaid: account?.isFullyPaid,
      isActive: account?.isActive,
      nextDueDate: account?.nextDueDate,
    }).toEqual(EXPECTED.sale);
    // Cancelled (step 22): the unit is available again and Kemi is back in
    // Negotiation with reminders off.
    expect((await w.inOrg(() => Sale.findById(ids.sale).lean()))?.isActive).toBe(false);
    expect((await w.inOrg(() => Unit.findById(ids.unit).lean()))?.status).toBe(UnitStatus.Available);
    expect(await w.inOrg(() => Buyer.findById(ids.kemi).lean())).toMatchObject({ stage: BuyerStage.Negotiation, hasSale: false, paymentReminders: false });
  });

  it("each payment's figures match, and confirmed = applied + credit + unapplied + reversed + refunded", async () => {
    for (const [name, expected] of Object.entries(EXPECTED.payments)) {
      const id = ids.payments[name as keyof IDatasetIds["payments"]];
      const state = await w.inOrg(() => PaymentState.findOne({ paymentId: id }).lean());
      const payment = await w.inOrg(() => Payment.findById(id).lean());
      const figures = {
        status: state?.verificationStatus,
        applied: naira(state!.appliedMinor),
        credit: naira(state!.creditMinor),
        unapplied: naira(state!.unappliedMinor),
        reversed: naira(state!.reversedMinor),
        refunded: naira(state!.refundedMinor),
      };
      expect({ name, ...figures }).toEqual({ name, ...expected });
      const confirmed = expected.status === "confirmed" ? naira(payment!.amountMinor) : 0;
      expect(figures.applied + figures.credit + figures.unapplied + figures.reversed + figures.refunded).toBe(confirmed);
    }
    expect((await w.inOrg(() => PaymentState.findOne({ paymentId: ids.payments.T1 }).lean()))?.currentBuyerId).toEqual(ids.tayo);
  });

  for (const expected of EXPECTED.positions) {
    for (const view of [HistoryView.AsRecorded, HistoryView.AsCorrected]) {
      it(`the sale as of ${expected.asOf}, ${view.replace("_", " ")}`, async () => {
        const position = await w.inOrg(() => ledgerHistory.salePosition(ids.sale, expected.asOf, view));
        expect({
          instalments: position.instalments.map((row) => naira(row.paidMinor)),
          paid: naira(position.paidMinor),
          balance: naira(position.balanceMinor),
          credit: naira(position.creditMinor),
          overdue: naira(position.overdueMinor),
          reversed: naira(position.reversedMinor),
          refunded: naira(position.refundedMinor),
        }).toEqual(view === HistoryView.AsRecorded ? expected.asRecorded : expected.asCorrected);
      });
    }
  }

  for (const expected of EXPECTED.statements) {
    it(`${expected.buyer}'s statement as of ${expected.asOf}, ${expected.view.replace("_", " ")}`, async () => {
      const buyerId = expected.buyer === "kemi" ? ids.kemi : ids.tayo;
      const statement = await w.inOrg(() => ledgerHistory.buyerStatement(buyerId, expected.asOf, expected.view as HistoryView));
      const { buyer, asOf, view, ...figures } = expected;
      expect({
        received: naira(statement.receivedMinor),
        applied: naira(statement.appliedMinor),
        credit: naira(statement.creditMinor),
        unapplied: naira(statement.unappliedMinor),
        reversed: naira(statement.reversedMinor),
        refunded: naira(statement.refundedMinor),
        sales: statement.sales.length,
      }).toEqual(figures);
      expect({ buyer, asOf, view }).toEqual({ buyer: expected.buyer, asOf: statement.asOf, view: statement.view });
    });
  }

  // Rebuild test: delete every SaleAccount and PaymentState, rebuild them
  // from the ledger, and get identical figures.
  it("rebuilding the caches from the ledger gives identical figures", async () => {
    // Everything but identity, lock and bookkeeping fields.
    const omit = (row: object) => {
      const { _id, version, lastOperationId, rebuiltAt, createdAt, updatedAt, __v, ...rest } = JSON.parse(JSON.stringify(row));
      return rest;
    };
    const accounts = await w.inOrg(() => SaleAccount.find().sort({ saleId: 1 }).lean());
    const states = await w.inOrg(() => PaymentState.find().sort({ paymentId: 1 }).lean());
    expect(accounts.length).toBeGreaterThan(0);
    expect(states.length).toBe(9);

    // The application can't delete a cache (neverDeletedPlugin), so the test
    // removes them with the driver.
    await expect(w.inOrg(() => SaleAccount.deleteMany({}))).rejects.toThrow("never deleted");
    await SaleAccount.collection.deleteMany({ organizationId: w.organizationId });
    await PaymentState.collection.deleteMany({ organizationId: w.organizationId });
    expect(await w.inOrg(() => SaleAccount.countDocuments())).toBe(0);

    for (const account of accounts) await w.inOrg(() => ledgerService.rebuildSaleAccount(account.saleId));
    for (const state of states) await w.inOrg(() => ledgerService.rebuildPaymentState(state.paymentId));

    const rebuiltAccounts = await w.inOrg(() => SaleAccount.find().sort({ saleId: 1 }).lean());
    const rebuiltStates = await w.inOrg(() => PaymentState.find().sort({ paymentId: 1 }).lean());
    expect(rebuiltAccounts.map(omit)).toEqual(accounts.map(omit));
    expect(rebuiltStates.map(omit)).toEqual(states.map(omit));
    expect(rebuiltStates.map((row) => row.lastSequence)).toEqual(states.map((row) => row.lastSequence));
    expect(rebuiltAccounts.every((row) => row.rebuiltAt)).toBe(true);

    // Rebuilding an existing cache is also identical (and bumps its version).
    await w.inOrg(() => ledgerService.rebuildSaleAccount(ids.sale));
    const again = await w.inOrg(() => SaleAccount.findOne({ saleId: ids.sale }).lean());
    expect(omit(again!)).toEqual(omit(accounts.find((row) => String(row.saleId) === String(ids.sale))!));
  });
});
