import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ledgerHistory } from "../../src/ledger/history";
import { HistoryView } from "../../src/ledger/enum";
import { PaymentState } from "../../src/paymentState/entity";
import { Sale } from "../../src/sale/entity";
import { realTime } from "../helpers/ledger";
import { buildReceiptsWorld, IReceiptsData } from "./dataset";
import { CROSS_CHECK, NO_STATEMENT, RECEIPTS, ReceiptKey, STATEMENTS } from "./expected";

// The company of 17 §C4, read by the ledger that is already there: the
// builder made what the document says, before any Phase 7b code exists.
const naira = (minor: number) => minor / 100;
const PLOTS: Record<string, string> = { S1: "Plot 4", S2: "Plot 9", S3: "Plot 2", S4: "Plot 7" };

let data: IReceiptsData;
const made: ReceiptKey[] = [];
let matchOfP7: { buyer: string; sale?: string } | undefined;

beforeAll(async () => {
  data = await buildReceiptsWorld(async (key) => made.push(key), {
    "2026-06-10 12:00": async ({ world, payments }) => {
      const state = await world.inOrg(() => PaymentState.findOne({ paymentId: payments.P7 }).lean());
      matchOfP7 = { buyer: String(state!.currentBuyerId), sale: state!.currentSaleId && String(state!.currentSaleId) };
    },
  });
  realTime();
}, 60_000);
afterAll(realTime);

const statement = (buyer: string, asOf: string) => data.world.inOrg(() => ledgerHistory.buyerStatement(data.buyers[buyer], asOf, HistoryView.AsCorrected));

describe("the ledger agrees with the hand-worked statements (17 §C4.4)", () => {
  for (const expected of STATEMENTS) {
    it(`${expected.buyer}, ${expected.asOf}`, async () => {
      const found = await statement(expected.buyer, expected.asOf);
      expect([naira(found.receivedMinor - found.reversedMinor), naira(found.refundedMinor)]).toEqual([expected.paid, expected.paidBack]);
      const plotOf = (saleId: string) => PLOTS[Object.keys(data.sales).find((key) => String(data.sales[key]) === saleId)!];
      const cancelled = new Set((await data.world.inOrg(() => Sale.find({ isActive: false }).lean())).map((sale) => String(sale._id)));
      expect(
        found.sales.filter((sale) => !cancelled.has(sale.saleId) || expected.asOf < "2026-08-10").map((sale) => {
          const next = sale.instalments.find((row) => row.owedMinor > 0 && row.dueDate >= expected.asOf);
          return {
            plot: plotOf(sale.saleId), paid: naira(sale.paidMinor), left: naira(sale.balanceMinor),
            ...(sale.overdueMinor && { overdue: { amount: naira(sale.overdueMinor), since: sale.overdueSince } }),
            ...(next && { next: { amount: naira(next.owedMinor), on: next.dueDate } }),
          };
        })
      ).toEqual(expected.sales.filter((sale) => sale.left !== null));
    });
  }

  it("Dami has nothing on the two past days", async () => {
    for (const { buyer, asOf } of NO_STATEMENT) expect((await statement(buyer, asOf)).payments, asOf).toEqual([]);
  });
});

it("every receipt has its moment, in order, and the receipts in force add up to each sale", async () => {
  expect([...made].sort()).toEqual(Object.values(ReceiptKey).sort());
  for (const { plot, receipts, paidBack, saleSays } of CROSS_CHECK) {
    expect(receipts.reduce((sum, key) => sum + RECEIPTS[key].amount, 0) - paidBack, plot).toBe(saleSays);
    const saleId = data.sales[Object.keys(PLOTS).find((key) => PLOTS[key] === plot)!];
    const position = await data.world.inOrg(() => ledgerHistory.salePosition(saleId, "2026-08-20", HistoryView.AsCorrected));
    expect(naira(position.paidMinor + position.creditMinor), plot).toBe(saleSays);
  }
});

// Found on 28 December 2026: putting held money towards a plot writes a new
// match, so "the match is unchanged" can't be the test of a receipt (A2).
it("P7's match names the sale from 10 June, though its receipt of 6 June said it was held", () => {
  expect(matchOfP7).toEqual({ buyer: String(data.buyers.sade), sale: String(data.sales.S3) });
});
