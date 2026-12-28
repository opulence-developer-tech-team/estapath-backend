import { Types } from "mongoose";
import { World } from "../metrics/dataset";
import { at, day, equalTerms, naira } from "../helpers/ledger";
import { BuyerSource, LostReason } from "../../src/buyer/enum";
import { ledgerService } from "../../src/ledger/service";
import { PaymentMethod } from "../../src/payment/enum";
import { PaymentEvent } from "../../src/paymentEvent/entity";
import { PaymentEventType } from "../../src/paymentEvent/enum";
import { CancelBuyerStage } from "../../src/sale/enum";
import { NOW, ReceiptKey, RECEIPTS } from "./expected";

// The company of docs/architecture/17 §C4.1 and §C4.2, built by doing what
// the app does, at the minute it was done. Times are Lagos time (UTC+1).
// There is no P3.

export const lagos = (when: string) => new Date(`${when.replace(" ", "T")}:00.000+01:00`);

export interface IReceiptsData {
  world: World;
  other: World;
  reps: { ada: Types.ObjectId; bayo: Types.ObjectId };
  buyers: Record<string, Types.ObjectId>;
  sales: Record<string, Types.ObjectId>;
  payments: Record<string, Types.ObjectId>;
}

// Called at the minute each receipt was made, and at any other minute asked
// for, with the company as it stood then.
export type OnReceipt = (key: ReceiptKey, data: IReceiptsData) => Promise<unknown>;
export type OnMoment = Record<string, (data: IReceiptsData) => Promise<unknown>>;

interface IStep {
  on: string;
  run: () => Promise<unknown>;
}

const PLOT_PRICES: Record<string, number> = { "Plot 4": 10_000_000, "Plot 9": 3_000_000, "Plot 2": 3_000_000, "Plot 7": 6_000_000 };

export const buildReceiptsWorld = async (onReceipt: OnReceipt = async () => undefined, moments: OnMoment = {}): Promise<IReceiptsData> => {
  const world = await World.create("Palm Homes Ltd", "2026-05-01 09:00");
  const other = await World.create("QA Second Homes", "2026-05-01 09:30");
  at(lagos("2026-05-02 09:00").toISOString());
  const reps = { ada: await world.person("Ada"), bayo: await world.person("Bayo") };
  const buyers: Record<string, Types.ObjectId> = {
    amaka: await world.buyer({ name: "Amaka Obi", source: BuyerSource.Referral, rep: reps.ada, on: "2026-05-02 10:00" }),
    sade: await world.buyer({ name: "Ṣadé Adéọlá", source: BuyerSource.Referral, rep: reps.ada, on: "2026-05-02 10:01" }),
    chike: await world.buyer({ name: "Chike Eze", source: BuyerSource.Referral, rep: reps.bayo, on: "2026-05-02 10:02" }),
    dami: await world.buyer({ name: "Dami Ojo", source: BuyerSource.Referral, rep: reps.ada, on: "2026-05-02 10:03" }),
  };
  const units = new Map<string, Types.ObjectId>();
  for (const [label, price] of Object.entries(PLOT_PRICES)) units.set(label, await world.unit(label, price));
  const data: IReceiptsData = { world, other, reps, buyers, sales: {}, payments: {} };
  const { actor, inOrg } = world;

  const sell = (key: string, buyer: string, plot: string, saleDate: string, deposit: number, count: number, firstDueDate: string, extra: { applyUnapplied?: boolean; importBatchId?: Types.ObjectId } = {}) => async () => {
    const { sale } = await inOrg(() =>
      ledgerService.createSale(actor, { buyerId: String(buyers[buyer]), unitId: String(units.get(plot)), saleDate, firstDueDate, terms: equalTerms(naira(deposit), count), ...extra })
    );
    data.sales[key] = sale._id;
  };
  const record = (key: string, buyer: string, amount: number, paidAt: Date, sale?: string, extra: { importBatchId?: Types.ObjectId } = {}) => async () => {
    const payment = await inOrg(() =>
      ledgerService.recordPayment(actor, {
        amountMinor: naira(amount), paidAt, method: PaymentMethod.BankTransfer, reference: `REF ${key}`, buyerId: String(buyers[buyer]), ...(sale && { saleId: String(data.sales[sale]) }), ...extra,
      })
    );
    data.payments[key] = payment._id;
  };
  const tip = (key: string, types: PaymentEventType[]) => inOrg(async () => (await PaymentEvent.findOne({ paymentId: data.payments[key], type: { $in: types } }).sort({ sequence: -1 }).lean())!._id);
  const confirm = (key: string) => () => inOrg(() => ledgerService.confirm(actor, { paymentId: String(data.payments[key]) }));
  const reject = (key: string, reason: string, corrects = false) => async () => {
    const supersedesEventId = corrects ? String(await tip(key, [PaymentEventType.VerificationConfirmed])) : undefined;
    return inOrg(() => ledgerService.reject(actor, { paymentId: String(data.payments[key]), reason, supersedesEventId }));
  };
  const reverse = (key: string, amount: number, reason: string) => () => inOrg(() => ledgerService.reverse(actor, { paymentId: String(data.payments[key]), amountMinor: naira(amount), reason }));
  const refund = (key: string, amount: number, paidOut: string) => () =>
    inOrg(() =>
      ledgerService.refund(actor, { paymentId: String(data.payments[key]), amountMinor: naira(amount), method: PaymentMethod.BankTransfer, payoutReference: `OUT ${key}`, paidOutAt: day(paidOut), reason: "Money returned", fromInstalments: true })
    );
  const batch = new Types.ObjectId();

  const steps: IStep[] = [
    // S4 and P9 were imported: a sale of 10 May.
    { on: "2026-05-10 10:00", run: sell("S4", "chike", "Plot 7", "2026-05-10", 2_000_000, 2, "2026-08-10", { importBatchId: batch }) },
    { on: "2026-05-10 10:01", run: record("P9", "chike", 2_000_000, day("2026-05-10"), "S4", { importBatchId: batch }) },
    { on: "2026-05-10 10:02", run: confirm("P9") },
    { on: "2026-06-01 10:00", run: record("P7", "sade", 500_000, day("2026-06-01")) },
    { on: "2026-06-02 10:00", run: confirm("P7") },
    { on: "2026-06-05 10:00", run: refund("P7", 100_000, "2026-06-05") },
    // The 400,000 held is put towards the plot as the sale is made.
    { on: "2026-06-10 10:00", run: sell("S3", "sade", "Plot 2", "2026-06-10", 600_000, 1, "2026-12-10", { applyUnapplied: true }) },
    { on: "2026-06-15 10:00", run: sell("S1", "amaka", "Plot 4", "2026-06-15", 4_000_000, 3, "2026-07-15") },
    { on: "2026-06-15 10:30", run: record("P1", "amaka", 1_500_000, day("2026-06-15"), "S1") },
    { on: "2026-06-15 11:00", run: confirm("P1") },
    { on: "2026-07-01 09:00", run: record("P10", "dami", 2_000_000, lagos("2026-06-30 23:50")) },
    { on: "2026-07-01 10:00", run: confirm("P10") },
    { on: "2026-07-01 11:00", run: record("P11", "chike", 500_000, lagos("2026-07-01 00:10"), "S4") },
    { on: "2026-07-02 10:00", run: confirm("P11") },
    {
      on: "2026-07-03 10:00",
      run: async () => {
        const supersedesEventId = String(await tip("P10", [PaymentEventType.Matched]));
        return inOrg(() => ledgerService.match(actor, { paymentId: String(data.payments.P10), buyerId: String(buyers.chike), saleId: String(data.sales.S4), supersedesEventId, reason: "Matched to the wrong buyer" }));
      },
    },
    { on: "2026-07-10 10:00", run: record("P2", "amaka", 5_500_000, day("2026-07-10"), "S1") },
    { on: "2026-07-10 11:00", run: confirm("P2") },
    { on: "2026-07-15 10:00", run: record("P8", "sade", 3_000_000, day("2026-07-15"), "S3") },
    { on: "2026-07-15 11:00", run: confirm("P8") },
    { on: "2026-07-20 10:00", run: sell("S2", "amaka", "Plot 9", "2026-07-20", 1_000_000, 1, "2026-08-20") },
    { on: "2026-07-20 10:30", run: record("P4", "amaka", 1_000_000, day("2026-07-20"), "S2") },
    { on: "2026-07-20 11:00", run: confirm("P4") },
    // Comes off the latest instalment first: 15 August's.
    { on: "2026-08-05 10:00", run: reverse("P2", 1_000_000, "Bank recall") },
    { on: "2026-08-05 11:00", run: record("P12", "dami", 300_000, day("2026-08-05")) },
    { on: "2026-08-05 12:00", run: confirm("P12") },
    { on: "2026-08-08 10:00", run: record("P13", "dami", 200_000, day("2026-08-08")) },
    { on: "2026-08-09 10:00", run: confirm("P13") },
    // Not their only sale, so the buyer stays where they are.
    { on: "2026-08-10 10:00", run: () => inOrg(() => ledgerService.cancelSale(actor, { saleId: String(data.sales.S2), reason: "Changed their mind", buyerStage: CancelBuyerStage.Lost, lostReason: Object.values(LostReason)[0] })) },
    { on: "2026-08-10 11:00", run: record("P14", "dami", 100_000, day("2026-08-10")) },
    { on: "2026-08-11 10:00", run: confirm("P14") },
    { on: "2026-08-12 10:00", run: refund("P4", 600_000, "2026-08-12") },
    { on: "2026-08-13 10:00", run: reject("P14", "Fake receipt", true) },
    { on: "2026-08-14 10:00", run: reverse("P13", 200_000, "Typed twice") },
    { on: "2026-08-18 10:00", run: record("P6", "amaka", 250_000, day("2026-08-18"), "S1") },
    { on: "2026-08-18 11:00", run: reject("P6", "Not in the bank") },
    { on: "2026-08-19 10:00", run: record("P5", "amaka", 750_000, day("2026-08-19"), "S1") },
    ...Object.entries(RECEIPTS).map(([key, { made }]) => ({ on: made, run: () => onReceipt(key as ReceiptKey, data) })),
    ...Object.entries(moments).map(([on, run]) => ({ on, run: () => run(data) })),
  ];
  for (const step of steps.sort((a, b) => a.on.localeCompare(b.on))) {
    at(lagos(step.on).toISOString());
    await step.run();
  }

  // The second company: payments of 77,777,777 on the same days.
  const theirs = await other.buyer({ name: "Amaka Obi", source: BuyerSource.Referral, on: "2026-05-02 11:00" });
  const theirSale = await other.sale({ buyer: theirs, on: "2026-06-01 10:00", saleDate: "2026-06-01", price: 400_000_000, deposit: 100_000_000, instalments: 3, firstDue: "2026-07-01" });
  for (const on of ["2026-06-15", "2026-07-10", "2026-08-19"]) await other.pay(theirs, theirSale, `${on} 12:00`, on, 77_777_777);
  at(lagos(NOW).toISOString());
  return data;
};
