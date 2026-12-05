import { Types } from "mongoose";
import { at, day, equalTerms, ILedgerWorld, naira } from "../../helpers/ledger";
import { ledgerService } from "../../../src/ledger/service";
import { PaymentMethod } from "../../../src/payment/enum";
import { Instalment } from "../../../src/instalment/entity";
import { PaymentState } from "../../../src/paymentState/entity";
import { CancelBuyerStage } from "../../../src/sale/enum";

/**
 * The hand-calculated dataset (spec §13, Phase 4 "done when"). One sale, D1,
 * for Kemi, and one stray payment from Tayo, run through every allocation,
 * refund and reversal case the ledger has. Every figure below was worked
 * out by hand, step by step, before the code ran; the test compares the
 * computed figures with these exactly. Amounts in naira (× 100 = kobo).
 *
 * Sale D1, sold 10 Jan 2026: ₦1,200,000, deposit ₦200,000, 4 monthly
 * instalments of ₦250,000 from 10 Feb.
 *   D0 10 Jan 200,000 · D1 10 Feb 250,000 · D2 10 Mar 250,000
 *   D3 10 Apr 250,000 · D4 10 May 250,000
 *
 * Step                                         Entries (effective date)                     After the step
 * ---------------------------------------------------------------------------------------------------------------
 * 1  5 Jan  Q1 ₦150,000 (Kemi, no sale)        none: pending                                 Q1 pending
 * 2  6 Jan  Q1 confirmed                       none: no sale                                 Q1 unapplied 150,000
 * 3  7 Jan  reverse ₦30,000 of Q1              unapplied_reversed 30,000 (5 Jan)             Q1 unapplied 120,000
 * 4  10 Jan sale D1, apply unapplied money     Q1 re-matched; allocation D0 120,000 (5 Jan)  paid 120,000, balance 1,080,000
 * 5  21 Jan Q2 ₦380,000 paid 20 Jan            D0 80,000 · D1 250,000 · D2 50,000 (20 Jan)   paid 500,000, balance 700,000
 * 6  26 Feb Q3 ₦900,000 paid 25 Feb            D2 200,000 · D3 250,000 · D4 250,000 ·        paid 1,200,000, balance 0,
 *                                              credit_created 200,000 (25 Feb)               credit 200,000 (fully paid)
 * 7  5 Mar  refund ₦50,000 of Q3 (default)     credit_refunded 50,000 (5 Mar)                credit 150,000, refunded 50,000
 * 8  12 Mar reverse ₦300,000 of Q2             allocation_reversed D2 50,000, D1 250,000     D1 0 → credit applied 150,000:
 *           (latest instalment first)          (20 Jan); credit_applied D1 150,000           D1 150,000, D2 200,000;
 *                                              from Q3 (12 Mar, rule 2)                      paid 1,050,000, balance 150,000,
 *                                                                                            credit 0, overdue 150,000
 * 9  19 Mar T1 ₦100,000 (Tayo's) paid 18 Mar,  allocation D1 100,000 (18 Mar)                paid 1,150,000, balance 50,000
 *           matched to Kemi's D1 by mistake
 * 10 20 Mar T1 re-matched to Tayo (no sale)    allocation_released D1 100,000 (18 Mar)       paid 1,050,000; T1 unapplied 100,000
 * 11 22 Mar refund T1 ₦100,000 to Tayo         unapplied_refunded 100,000 (22 Mar)           T1 refunded 100,000
 * 12 25 Mar Q4 ₦150,000 paid 24 Mar            D1 100,000 · D2 50,000 (24 Mar)               paid 1,200,000, balance 0
 * 12a 27 Mar T2 ₦40,000 (Tayo's) paid 26 Mar,  credit_created 40,000 (26 Mar)                credit 40,000
 *           matched to Kemi's D1 by mistake
 * 12b 28 Mar T2 re-matched to Tayo (no sale)   credit_released 40,000 (26 Mar)               credit 0; T2 unapplied 40,000 on Tayo
 * 13 2 Apr  Q5 ₦80,000 paid 1 Apr              credit_created 80,000 (1 Apr)                 credit 80,000
 * 14 15 Apr plan change: price ₦1,500,000,     all of D0–D4 have money: kept (1,200,000);    due 1,500,000; paid 1,280,000,
 *           2 monthly instalments from 10 Jun  N5 10 Jun 150,000, N6 10 Jul 150,000 (no     balance 220,000, credit 0
 *                                              deposit: D0 has money); credit_applied N5
 *                                              80,000 from Q5 (15 Apr)
 * 15 20 Apr Q5 corrected to rejected           allocation_released N5 80,000, adjusting the  paid 1,200,000, balance 300,000;
 *                                              credit_applied lot (15 Apr: never before the  Q5 all zero
 *                                              lot it adjusts)
 * 16 25 Apr move ₦100,000 D4 → N5 (Q28)        allocation_released D4 100,000 + allocation   D4 150,000, N5 100,000
 *                                              N5 100,000, both Q3's (25 Apr)
 * 17 1 May  refund ₦60,000 of Q4 from          allocation_refunded D2 50,000, D1 10,000      paid 1,140,000, refunded 110,000
 *           instalments (Q24)                  (1 May)
 * 18 6 May  Q6 ₦500,000 paid 5 May             D1 10,000 · D2 50,000 · D4 100,000 ·          paid 1,500,000, balance 0,
 *                                              N5 50,000 · N6 150,000 · credit 140,000       credit 140,000
 *                                              (5 May)
 * 19 8 May  reverse ₦200,000 of Q6             credit_reversed 140,000; allocation_reversed  N6 90,000; paid 1,440,000,
 *                                              N6 60,000 (5 May)                             balance 60,000, credit 0
 * 20 9 May  Q7 ₦20,000 paid 9 May              allocation N6 20,000 (9 May)                  N6 110,000
 * 21 10 May reverse all of Q7                  allocation_reversed N6 20,000 (9 May)         N6 90,000; paid 1,440,000
 * 22 12 May cancel D1 (Kemi → Negotiation)     none; unit available again                    sale inactive
 * 23 15 May refund ₦100,000 of Q6 from         allocation_refunded N6 90,000, N5 10,000      paid 1,340,000, balance 160,000,
 *           instalments (cancelled sale:       (15 May)                                      refunded 210,000
 *           no credit re-applied)
 */

export interface IDatasetIds {
  kemi: Types.ObjectId;
  tayo: Types.ObjectId;
  unit: Types.ObjectId;
  sale: Types.ObjectId;
  payments: Record<"Q1" | "Q2" | "Q3" | "Q4" | "Q5" | "Q6" | "Q7" | "T1" | "T2", Types.ObjectId>;
}

export const runDataset = async (w: ILedgerWorld): Promise<IDatasetIds> => {
  const kemi = await w.newBuyer("Kemi Lawal", w.rep._id);
  const tayo = await w.newBuyer("Tayo Bakare", w.rep._id);
  const unit = await w.newUnit("K-1", naira(1_200_000));
  const payments = {} as IDatasetIds["payments"];
  const run = <T>(fn: () => PromiseLike<T>) => w.inOrg(fn);
  const record = async (name: keyof IDatasetIds["payments"], amount: number, paidAt: string, buyer: Types.ObjectId, sale?: Types.ObjectId) => {
    payments[name] = (
      await run(() => ledgerService.recordPayment(w.rep, { amountMinor: naira(amount), paidAt: day(paidAt), method: PaymentMethod.BankTransfer, buyerId: String(buyer), saleId: sale ? String(sale) : undefined }))
    )._id;
  };
  const confirm = (name: keyof IDatasetIds["payments"]) => run(() => ledgerService.confirm(w.admin, { paymentId: String(payments[name]) }));
  const reverse = (name: keyof IDatasetIds["payments"], amount: number) => run(() => ledgerService.reverse(w.owner, { paymentId: String(payments[name]), amountMinor: naira(amount), reason: "bank recall" }));
  const refund = (name: keyof IDatasetIds["payments"], amount: number, paidOutAt: string, fromInstalments = false) =>
    run(() =>
      ledgerService.refund(w.owner, { paymentId: String(payments[name]), amountMinor: naira(amount), method: PaymentMethod.BankTransfer, payoutReference: `PO-${name}-${paidOutAt}`, paidOutAt: day(paidOutAt), reason: "agreed with buyer", fromInstalments })
    );

  at("2026-01-05T10:00:00.000Z");
  await record("Q1", 150_000, "2026-01-05", kemi); // 1
  at("2026-01-06T09:00:00.000Z");
  await confirm("Q1"); // 2
  at("2026-01-07T09:00:00.000Z");
  await reverse("Q1", 30_000); // 3

  at("2026-01-10T09:00:00.000Z"); // 4
  const { sale } = await run(() =>
    ledgerService.createSale(w.owner, { buyerId: String(kemi), unitId: String(unit), terms: equalTerms(naira(200_000), 4), saleDate: "2026-01-10", firstDueDate: "2026-02-10", applyUnapplied: true })
  );

  at("2026-01-20T10:00:00.000Z");
  await record("Q2", 380_000, "2026-01-20", kemi, sale._id);
  at("2026-01-21T09:00:00.000Z");
  await confirm("Q2"); // 5
  at("2026-02-25T10:00:00.000Z");
  await record("Q3", 900_000, "2026-02-25", kemi, sale._id);
  at("2026-02-26T09:00:00.000Z");
  await confirm("Q3"); // 6
  at("2026-03-05T09:00:00.000Z");
  await refund("Q3", 50_000, "2026-03-05"); // 7
  at("2026-03-12T09:00:00.000Z");
  await reverse("Q2", 300_000); // 8

  at("2026-03-18T10:00:00.000Z");
  await record("T1", 100_000, "2026-03-18", kemi, sale._id);
  at("2026-03-19T09:00:00.000Z");
  await confirm("T1"); // 9
  at("2026-03-20T09:00:00.000Z"); // 10
  const t1Match = (await run(() => ledgerService.match(w.owner, { paymentId: String(payments.T1), buyerId: String(tayo), supersedesEventId: undefined, reason: "wrong buyer" }).catch((error) => error))) as { status?: number };
  if (t1Match?.status !== 409) throw new Error("A re-match without the current match must be refused.");
  const current = await run(() => PaymentState.findOne({ paymentId: payments.T1 }).lean());
  await run(() => ledgerService.match(w.owner, { paymentId: String(payments.T1), buyerId: String(tayo), supersedesEventId: String(current?.currentMatchEventId), reason: "wrong buyer" }));
  at("2026-03-22T09:00:00.000Z");
  await refund("T1", 100_000, "2026-03-22"); // 11

  at("2026-03-24T10:00:00.000Z");
  await record("Q4", 150_000, "2026-03-24", kemi, sale._id);
  at("2026-03-25T09:00:00.000Z");
  await confirm("Q4"); // 12
  at("2026-03-26T10:00:00.000Z");
  await record("T2", 40_000, "2026-03-26", kemi, sale._id);
  at("2026-03-27T09:00:00.000Z");
  await confirm("T2"); // 12a
  at("2026-03-28T09:00:00.000Z"); // 12b
  const t2 = await run(() => PaymentState.findOne({ paymentId: payments.T2 }).lean());
  await run(() => ledgerService.match(w.owner, { paymentId: String(payments.T2), buyerId: String(tayo), supersedesEventId: String(t2?.currentMatchEventId), reason: "wrong buyer" }));
  at("2026-04-01T10:00:00.000Z");
  await record("Q5", 80_000, "2026-04-01", kemi, sale._id);
  at("2026-04-02T09:00:00.000Z");
  await confirm("Q5"); // 13

  at("2026-04-15T09:00:00.000Z"); // 14
  await run(() => ledgerService.changePlan(w.owner, { saleId: String(sale._id), priceMinor: naira(1_500_000), terms: equalTerms(0, 2, "Longer plan"), firstDueDate: "2026-06-10", reason: "moved to a longer plan" }));

  at("2026-04-20T09:00:00.000Z"); // 15
  const q5 = await run(() => PaymentState.findOne({ paymentId: payments.Q5 }).lean());
  await run(() => ledgerService.reject(w.admin, { paymentId: String(payments.Q5), supersedesEventId: String(q5?.currentVerificationEventId), reason: "duplicate of Q4's receipt" }));

  at("2026-04-25T09:00:00.000Z"); // 16
  const rows = await run(() => Instalment.find({ saleId: sale._id }).lean());
  const bySequence = (sequence: number) => String(rows.find((row) => row.sequence === sequence)?._id);
  await run(() => ledgerService.reallocate(w.owner, { saleId: String(sale._id), fromInstalmentId: bySequence(4), toInstalmentId: bySequence(5), amountMinor: naira(100_000), reason: "buyer asked to clear June first" }));

  at("2026-05-01T09:00:00.000Z");
  await refund("Q4", 60_000, "2026-05-01", true); // 17
  at("2026-05-05T10:00:00.000Z");
  await record("Q6", 500_000, "2026-05-05", kemi, sale._id);
  at("2026-05-06T09:00:00.000Z");
  await confirm("Q6"); // 18
  at("2026-05-08T09:00:00.000Z");
  await reverse("Q6", 200_000); // 19
  at("2026-05-09T10:00:00.000Z");
  await record("Q7", 20_000, "2026-05-09", kemi, sale._id);
  at("2026-05-09T15:00:00.000Z");
  await confirm("Q7"); // 20
  at("2026-05-10T09:00:00.000Z");
  await reverse("Q7", 20_000); // 21
  at("2026-05-12T09:00:00.000Z"); // 22
  await run(() => ledgerService.cancelSale(w.owner, { saleId: String(sale._id), reason: "buyer relocating", buyerStage: CancelBuyerStage.Negotiation }));
  at("2026-05-15T09:00:00.000Z");
  await refund("Q6", 100_000, "2026-05-15", true); // 23

  return { kemi, tayo, unit, sale: sale._id, payments };
};

// The figures worked out by hand from the table above (naira).
export const EXPECTED = {
  // After step 23.
  sale: {
    instalments: [
      // sequence, due date, amount due, paid
      [0, "2026-01-10", 200_000, 200_000], // Q1 120,000 + Q2 80,000
      [1, "2026-02-10", 250_000, 250_000], // credit from Q3 150,000 + Q4 90,000 + Q6 10,000
      [2, "2026-03-10", 250_000, 250_000], // Q3 200,000 + Q6 50,000
      [3, "2026-04-10", 250_000, 250_000], // Q3 250,000
      [4, "2026-05-10", 250_000, 250_000], // Q3 150,000 + Q6 100,000
      [5, "2026-06-10", 150_000, 140_000], // Q3 100,000 + Q6 50,000 − 10,000 refunded
      [6, "2026-07-10", 150_000, 0], // Q6 150,000 − 60,000 reversed − 90,000 refunded
    ],
    paid: 1_340_000,
    balance: 160_000,
    credit: 0,
    // Step 8: 300,000; step 19: 140,000 + 60,000; step 21: 20,000. (Step 3
    // was unapplied money on the buyer, not on the sale.)
    reversed: 520_000,
    // Steps 7, 17, 23: 50,000 + 60,000 + 100,000. (Step 11 was Tayo's
    // unapplied money, not on the sale.)
    refunded: 210_000,
    isFullyPaid: false,
    isActive: false,
    nextDueDate: "2026-06-10",
  },
  // Each payment: confirmed = applied + credit + unapplied + reversed + refunded.
  payments: {
    Q1: { status: "confirmed", applied: 120_000, credit: 0, unapplied: 0, reversed: 30_000, refunded: 0 }, // 150,000
    Q2: { status: "confirmed", applied: 80_000, credit: 0, unapplied: 0, reversed: 300_000, refunded: 0 }, // 380,000
    Q3: { status: "confirmed", applied: 850_000, credit: 0, unapplied: 0, reversed: 0, refunded: 50_000 }, // 900,000: D2 200 + D3 250 + D4 150 + D1 150 + N5 100
    Q4: { status: "confirmed", applied: 90_000, credit: 0, unapplied: 0, reversed: 0, refunded: 60_000 }, // 150,000
    Q5: { status: "rejected", applied: 0, credit: 0, unapplied: 0, reversed: 0, refunded: 0 }, // 0 confirmed
    Q6: { status: "confirmed", applied: 200_000, credit: 0, unapplied: 0, reversed: 200_000, refunded: 100_000 }, // 500,000: D1 10 + D2 50 + D4 100 + N5 40
    Q7: { status: "confirmed", applied: 0, credit: 0, unapplied: 0, reversed: 20_000, refunded: 0 }, // 20,000
    T1: { status: "confirmed", applied: 0, credit: 0, unapplied: 0, reversed: 0, refunded: 100_000 }, // 100,000, on Tayo
    T2: { status: "confirmed", applied: 0, credit: 0, unapplied: 40_000, reversed: 0, refunded: 0 }, // 40,000 held on Tayo (no sale)
  },
  // The sale on past dates: [D0, D1, D2, D3, D4, N5, N6] paid, then totals.
  positions: [
    {
      asOf: "2026-03-12",
      // Both views: steps 1–8 only (nothing later is dated before 12 Mar).
      asRecorded: { instalments: [200_000, 150_000, 200_000, 250_000, 250_000], paid: 1_050_000, balance: 150_000, credit: 0, overdue: 150_000, reversed: 300_000, refunded: 50_000 },
      asCorrected: { instalments: [200_000, 150_000, 200_000, 250_000, 250_000], paid: 1_050_000, balance: 150_000, credit: 0, overdue: 150_000, reversed: 300_000, refunded: 50_000 },
    },
    {
      asOf: "2026-03-19",
      // Recorded: T1's wrong allocation was on the books (D1 250,000);
      // overdue only D2's 50,000.
      asRecorded: { instalments: [200_000, 250_000, 200_000, 250_000, 250_000], paid: 1_150_000, balance: 50_000, credit: 0, overdue: 50_000, reversed: 300_000, refunded: 50_000 },
      // Corrected: T1 was never Kemi's (released, dated 18 Mar).
      asCorrected: { instalments: [200_000, 150_000, 200_000, 250_000, 250_000], paid: 1_050_000, balance: 150_000, credit: 0, overdue: 150_000, reversed: 300_000, refunded: 50_000 },
    },
    {
      asOf: "2026-04-16",
      // Schedule version 2 in force (15 Apr). Recorded: Q5's credit applied
      // to N5 (80,000); nothing overdue (D4 is due 10 May).
      asRecorded: { instalments: [200_000, 250_000, 250_000, 250_000, 250_000, 80_000, 0], paid: 1_280_000, balance: 220_000, credit: 0, overdue: 0, reversed: 300_000, refunded: 50_000 },
      // Corrected: Q5 was rejected, so N5 has nothing.
      asCorrected: { instalments: [200_000, 250_000, 250_000, 250_000, 250_000, 0, 0], paid: 1_200_000, balance: 300_000, credit: 0, overdue: 0, reversed: 300_000, refunded: 50_000 },
    },
    {
      asOf: "2026-05-07",
      // Recorded: after Q6 (6 May), before its reversal (8 May): fully paid
      // with credit 140,000.
      asRecorded: { instalments: [200_000, 250_000, 250_000, 250_000, 250_000, 150_000, 150_000], paid: 1_500_000, balance: 0, credit: 140_000, overdue: 0, reversed: 300_000, refunded: 110_000 },
      // Corrected: the reversal of Q6 is dated 5 May, so its credit and
      // 60,000 of N6 are gone.
      asCorrected: { instalments: [200_000, 250_000, 250_000, 250_000, 250_000, 150_000, 90_000], paid: 1_440_000, balance: 60_000, credit: 0, overdue: 0, reversed: 500_000, refunded: 110_000 },
    },
  ],
  // Buyer statements (received = confirmed money of the payments matched to
  // the buyer on that date).
  statements: [
    // Before the sale: Q1 held on Kemi, 30,000 of it reversed.
    { buyer: "kemi", asOf: "2026-01-08", view: "as_recorded", received: 150_000, applied: 0, credit: 0, unapplied: 120_000, reversed: 30_000, refunded: 0, sales: 0 },
    // Recorded on 19 Mar, T1 was Kemi's (matched to her by mistake).
    { buyer: "kemi", asOf: "2026-03-19", view: "as_recorded", received: 1_530_000, applied: 1_150_000, credit: 0, unapplied: 0, reversed: 330_000, refunded: 50_000, sales: 1 },
    { buyer: "tayo", asOf: "2026-03-19", view: "as_recorded", received: 0, applied: 0, credit: 0, unapplied: 0, reversed: 0, refunded: 0, sales: 0 },
    // Corrected: T1 is Tayo's from 18 Mar; refunded on 22 Mar.
    { buyer: "tayo", asOf: "2026-03-21", view: "as_corrected", received: 100_000, applied: 0, credit: 0, unapplied: 100_000, reversed: 0, refunded: 0, sales: 0 },
    { buyer: "tayo", asOf: "2026-03-22", view: "as_corrected", received: 100_000, applied: 0, credit: 0, unapplied: 0, reversed: 0, refunded: 100_000, sales: 0 },
    // Today: Q1 150 + Q2 380 + Q3 900 + Q4 150 + Q6 500 + Q7 20 = 2,100,000
    // = applied 1,340,000 + reversed 550,000 + refunded 210,000.
    { buyer: "kemi", asOf: "2026-06-01", view: "as_corrected", received: 2_100_000, applied: 1_340_000, credit: 0, unapplied: 0, reversed: 550_000, refunded: 210_000, sales: 1 },
    // Recorded on 27 Mar, T2 sat on Kemi's sale as credit (T1 had already
    // moved to Tayo on 20 Mar): Q1 150 + Q2 380 + Q3 900 + Q4 150 + T2 40
    // = 1,620,000 = applied 1,200,000 + credit 40,000 + reversed 330,000 +
    // refunded 50,000.
    { buyer: "kemi", asOf: "2026-03-27", view: "as_recorded", received: 1_620_000, applied: 1_200_000, credit: 40_000, unapplied: 0, reversed: 330_000, refunded: 50_000, sales: 1 },
    // Today: T1 refunded, T2 held on Tayo (unapplied money on a buyer with no sale).
    { buyer: "tayo", asOf: "2026-06-01", view: "as_corrected", received: 140_000, applied: 0, credit: 0, unapplied: 40_000, reversed: 0, refunded: 100_000, sales: 0 },
  ],
};
