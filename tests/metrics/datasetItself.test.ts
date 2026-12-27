import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { realTime } from "../helpers/ledger";
import { Buyer } from "../../src/buyer/entity";
import { Sale } from "../../src/sale/entity";
import { SaleAccount } from "../../src/saleAccount/entity";
import { ledgerHistory } from "../../src/ledger/history";
import { HistoryView } from "../../src/ledger/enum";
import { buildDataset, buildMoved, Dataset } from "./dataset";

// The dataset is what §13 says it is, read from the ledger and not from any
// metrics code (there was none when this was written).
let data: Dataset;
beforeAll(async () => {
  data = await buildDataset();
}, 120_000);
afterAll(realTime);

const M = 100_000_000;
const { AsCorrected } = HistoryView;

describe("the hand-calculated company", () => {
  it("has 14 buyers (one removed) and 4 sales", async () => {
    await data.world.inOrg(async () => {
      expect(await Buyer.countDocuments().setOptions({ withDeleted: true })).toBe(14);
      expect(await Buyer.countDocuments()).toBe(13);
      expect(await Sale.countDocuments()).toBe(4);
    });
  });

  // §13.4, "S1 owes ... S4 overdue", in millions.
  it.each([
    ["s1", "2026-06-30", 7, 1],
    ["s1", "2026-07-20", 5, 1],
    ["s1", "2026-07-31", 4, 0],
    ["s1", "2026-08-20", 4, 2],
    ["s2", "2026-08-20", 0, 0],
    ["s3", "2026-07-20", 4, 0],
    ["s3", "2026-07-31", 4, 0],
    ["s4", "2026-06-30", 6, 0],
    ["s4", "2026-07-20", 6, 2],
    ["s4", "2026-07-31", 6, 2],
    ["s4", "2026-08-20", 6, 4],
  ] as const)("%s on %s: owes %d m, %d m overdue", async (sale, asOf, owed, overdue) => {
    const position = await data.world.inOrg(() => ledgerHistory.salePosition(data.sales[sale], asOf, AsCorrected));
    expect([position.balanceMinor / M, position.overdueMinor / M]).toEqual([owed, overdue]);
  });

  it("today's accounts agree", async () => {
    const accounts = await data.world.inOrg(() => SaleAccount.find({ isActive: true }).lean());
    expect(accounts.reduce((total, row) => total + row.balanceMinor, 0)).toBe(10 * M);
  });
});

it("the second case: Tunde owes 4 m on 30 June and 2 m on 31 July", async () => {
  const moved = await buildMoved();
  await moved.move();
  await moved.world.inOrg(async () => {
    const sale = (await Sale.findOne().lean())!;
    expect((await ledgerHistory.salePosition(sale._id, "2026-06-30", AsCorrected)).balanceMinor).toBe(4 * M);
    expect((await ledgerHistory.salePosition(sale._id, "2026-07-31", AsCorrected)).balanceMinor).toBe(2 * M);
  });
}, 60_000);
