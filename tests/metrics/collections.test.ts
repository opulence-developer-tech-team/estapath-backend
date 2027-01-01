import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Types } from "mongoose";
import { naira, realTime } from "../helpers/ledger";
import { BuyerSource } from "../../src/buyer/enum";
import { collectionsService } from "../../src/collections/service";
import { HistoryView } from "../../src/ledger/enum";
import { ledgerHistory } from "../../src/ledger/history";
import { readSaleBooks } from "../../src/ledger/positions";
import { LedgerEntry } from "../../src/ledgerEntry/entity";
import { ComparisonBasis, MetricKey } from "../../src/metrics/enum";
import { metricsService } from "../../src/metrics/service";
import { rangeOf } from "../../src/metrics/period";
import { Sale } from "../../src/sale/entity";
import { SaleAccount } from "../../src/saleAccount/entity";
import { MessageDirection, MessagePurpose } from "../../src/timeline/enum";
import { IUser } from "../../src/user/interface";
import { buildDataset, buildMoved, Dataset, World } from "./dataset";
import { AUGUST, AUGUST_AGAINST_JULY, EARLY_JULY, IExpected, IRange, JULY, JUNE, LATE_JULY, MOVED, NOW, WAITING_NOW, Who } from "./expected";
import { companyOf, ownerOf, repUser, userIdFor } from "./helpers";

// 16 §6 and §13: the money, exact, for the company and for each rep.
const LAGOS = "Africa/Lagos";
const now = new Date(NOW);
let data: Dataset;
let company: Awaited<ReturnType<typeof companyOf>>;
beforeAll(async () => {
  data = await buildDataset();
  company = await companyOf(data.world.organizationId);
}, 120_000);
afterAll(realTime);

const readFor = (world: World, org: typeof company, range: { from: string; to: string }, at: Date, userId?: string) =>
  world.inOrg(() => metricsService.collections(ownerOf(world), org, { from: range.from, to: range.to, userId }, at));
const read = (range: { from: string; to: string }, userId?: string, at = now) => readFor(data.world, company, range, at, userId);

const shown = (metrics: Awaited<ReturnType<typeof read>>) => {
  const value = (key: MetricKey) => metrics.figures[key]?.value;
  return {
    collected: value(MetricKey.Collected),
    refunded: value(MetricKey.Refunded),
    kept: value(MetricKey.KeptAfterRefunds),
    outstanding: value(MetricKey.Outstanding),
    overdue: value(MetricKey.Overdue),
    overdueBuyers: value(MetricKey.OverdueBuyers),
    reminded: value(MetricKey.Reminded),
    paidAfter: value(MetricKey.PaidAfterReminder),
  };
};
const expected = (row: IExpected) => ({
  collected: naira(row.collected), refunded: naira(row.refunded), kept: naira(row.collected - row.refunded), outstanding: naira(row.outstanding),
  overdue: naira(row.overdue), overdueBuyers: row.overdueBuyers, reminded: row.reminded, paidAfter: row.paidAfter,
});

const RANGES: [string, IRange][] = [["June", JUNE], ["July", JULY], ["1-20 August", AUGUST]];

describe.each(RANGES)("%s, by hand", (_name, range) => {
  it.each(Object.values(Who))("%s", async (who) => {
    expect(shown(await read(range, userIdFor(data, who)))).toEqual(expected(range.expected[who]));
  });

  it("every figure adds up to the company's", async () => {
    const [everyone, ...each] = await Promise.all(Object.values(Who).map((who) => read(range, userIdFor(data, who)).then(shown)));
    for (const key of Object.keys(everyone) as (keyof typeof everyone)[]) expect(each.reduce((sum, one) => sum + one[key]!, 0), key).toBe(everyone[key]);
  });
});

it("1-20 July, by hand; with 21-31 July it makes July", async () => {
  const [first, second, whole] = [shown(await read(EARLY_JULY)), shown(await read(LATE_JULY)), shown(await read(JULY))];
  expect(first).toEqual(expected(EARLY_JULY.company));
  for (const key of ["collected", "refunded"] as const) {
    expect(second[key], key).toBe(naira(LATE_JULY.company[key]));
    expect(first[key]! + second[key]!, key).toBe(whole[key]);
  }
});

it("compares 1-20 August with 1-20 July, but not answers to a reminder still inside its 14 days", async () => {
  const { figures, period, reminders } = await read(AUGUST);
  expect(period.comparison).toMatchObject({ from: "2026-07-01", to: "2026-07-20", basis: ComparisonBasis.Measured });
  const difference = (key: MetricKey) => figures[key]?.difference;
  expect(difference(MetricKey.Collected)).toBe(naira(AUGUST_AGAINST_JULY.collected));
  expect(difference(MetricKey.Outstanding)).toBe(naira(AUGUST_AGAINST_JULY.outstanding));
  expect(difference(MetricKey.Overdue)).toBe(naira(AUGUST_AGAINST_JULY.overdue));
  // Amaka's of 18 August has until 1 September.
  expect(reminders).toEqual({ stillOpen: 1, isCompared: false });
  expect(figures[MetricKey.PaidAfterReminder]).toEqual({ value: 0 });
});

it("the same dates read again once the 14 days are over are compared (3.5)", async () => {
  const at = (when: string) => new Date(`${when}T12:00:00+01:00`);
  expect((await read(AUGUST, undefined, at("2026-09-01"))).reminders.isCompared).toBe(false);
  const later = await read(AUGUST, undefined, at("2026-09-02"));
  expect(later.reminders).toEqual({ stillOpen: 0, isCompared: true });
  // 1-20 August is now any other twenty days: against 12-31 July, with Amaka's of 17 July.
  expect(later.period.comparison).toMatchObject({ from: "2026-07-12", to: "2026-07-31" });
  expect(later.figures[MetricKey.PaidAfterReminder]).toEqual({ value: 0, earlier: 1, difference: -1 });
});

it("waiting to be verified, now, whatever the dates", async () => {
  for (const range of [JUNE, AUGUST]) expect((await read(range)).now).toEqual({ at: now, waitingMinor: naira(WAITING_NOW), waitingCount: 1 });
});

it("a sale is nothing before its own date (3.4)", async () => {
  const outstanding = await data.world.inOrg(() => metricsService.rows(ownerOf(data.world), company, { from: JUNE.from, to: JUNE.to, metric: MetricKey.Outstanding, page: 1 }, now));
  expect(outstanding.rows.map((row) => row.sale!.id).sort()).toEqual([data.sales.s1, data.sales.s4].map(String).sort());
});

describe("the same money everywhere", () => {
  it("many sales at once equal the ledger's own history, sale by sale", async () => {
    await data.world.inOrg(async () => {
      const sales = await Sale.find().lean();
      expect(sales).toHaveLength(4);
      const owedOn = await readSaleBooks(sales, now);
      let compared = 0;
      for (const asOf of ["2026-06-15", "2026-06-30", "2026-07-14", "2026-07-20", "2026-07-31", "2026-08-05", "2026-08-12", "2026-08-19"]) {
        const { end } = rangeOf(asOf, asOf, LAGOS);
        for (const sale of sales.filter((row) => row.saleDate <= asOf)) {
          const history = await ledgerHistory.salePosition(sale._id, asOf, HistoryView.AsCorrected);
          const isOver = sale.cancelledAt && sale.cancelledAt < end;
          expect(owedOn(sale, asOf, end), `${sale._id} on ${asOf}`).toEqual({ balanceMinor: isOver ? 0 : history.balanceMinor, overdueMinor: history.overdueMinor });
          compared += 1;
        }
      }
      expect(compared).toBeGreaterThan(20);
    });
  });

  it("today equals the sales' own accounts and Collections, for the Owner and each rep", async () => {
    const accounts = await data.world.inOrg(() => SaleAccount.find({ isActive: true }).lean());
    expect((await read(AUGUST)).figures[MetricKey.Outstanding]?.value).toBe(accounts.reduce((sum, account) => sum + account.balanceMinor, 0));
    for (const user of [ownerOf(data.world), repUser(data.users.ada), repUser(data.users.bayo)]) {
      const mine = await data.world.inOrg(() => metricsService.collections(user, company, {}, now));
      const { totals } = await data.world.inOrg(() => collectionsService.summary(user as IUser, LAGOS, "NGN", 5, now));
      expect([mine.figures.collected?.value, mine.collectedCount, mine.figures.overdue?.value, mine.figures.overdue_buyers?.value, mine.coveredMinor, mine.coveredSales]).toEqual([
        totals.collectedMinor, totals.collectedCount, totals.overdueMinor, totals.overdueBuyers, totals.coveredMinor, totals.coveredSales,
      ]);
      expect(mine.now.waitingMinor).toBe(totals.pendingMinor);
    }
  });

  // 1 January 2027: on the first of a month Collections forgot what was still
  // waiting from the month before (walkthrough step 90.13).
  it("on the first of the next month, money still waiting is the same on both, and not nothing", async () => {
    const first = new Date("2026-09-01T09:00:00Z");
    for (const user of [ownerOf(data.world), repUser(data.users.ada), repUser(data.users.bayo)]) {
      const mine = await data.world.inOrg(() => metricsService.collections(user, company, {}, first));
      const { totals } = await data.world.inOrg(() => collectionsService.summary(user as IUser, LAGOS, "NGN", 5, first));
      expect(totals.pendingMinor).toBe(mine.now.waitingMinor);
      expect(totals.collectedMinor).toBe(0);
      if (user.role === ownerOf(data.world).role) expect(totals.pendingMinor).toBeGreaterThan(0);
    }
  });
});

describe.each(RANGES)("the list behind each figure, %s", (_name, range) => {
  const AMOUNTS = [MetricKey.Collected, MetricKey.Refunded, MetricKey.Outstanding, MetricKey.Overdue];
  it.each(Object.values(Who))("%s", async (who) => {
    const metrics = await read(range, userIdFor(data, who));
    const list = (metric: MetricKey) => data.world.inOrg(() => metricsService.rows(ownerOf(data.world), company, { from: range.from, to: range.to, userId: userIdFor(data, who), metric, page: 1 }, now));
    for (const metric of AMOUNTS) {
      const { rows, totalMinor } = await list(metric);
      expect(totalMinor, metric).toBe(metrics.figures[metric]!.value);
      expect(rows.reduce((sum, row) => sum + row.amountMinor!, 0), metric).toBe(totalMinor);
      for (const row of rows) expect(row.sale?.id, metric).toBeTruthy();
    }
    expect((await list(MetricKey.Collected)).count).toBe(metrics.collectedCount);
    for (const metric of [MetricKey.OverdueBuyers, MetricKey.Reminded, MetricKey.PaidAfterReminder]) {
      const { rows, count } = await list(metric);
      expect([rows.length, count], metric).toEqual([metrics.figures[metric]!.value, metrics.figures[metric]!.value]);
    }
    const waiting = await list(MetricKey.WaitingToBeVerified);
    expect([waiting.count, waiting.totalMinor]).toEqual([metrics.now.waitingCount, metrics.now.waitingMinor]);
  });
});

it("a rep's own money is that of §13.5, past months of a buyer they were given included", async () => {
  const mine = (user: Types.ObjectId, range: IRange) => data.world.inOrg(() => metricsService.collections(repUser(user), company, range, now)).then(shown);
  expect(await mine(data.users.ada, JULY)).toEqual(expected(JULY.expected[Who.Ada]));
  expect(await mine(data.users.bayo, JULY)).toEqual(expected(JULY.expected[Who.Bayo]));
});

it("a record in another currency is an error, never a wrong total (16 §6.6)", async () => {
  await data.world.inOrg(() => expect(metricsService.collections(ownerOf(data.world), { ...company, currency: "USD" }, JUNE, now)).rejects.toThrow("another currency"));
});

it("the money moves with the buyer; the enquiry and the sale don't (§13.6)", async () => {
  const moved = await buildMoved();
  const org = await companyOf(moved.world.organizationId);
  const check = async (at: string, months: typeof MOVED.before.june, from: string, to: string) => {
    for (const [who, hand] of Object.entries(months)) {
      const userId = who === "company" ? undefined : String(moved.users[who as "emeka" | "zainab"]);
      const query = { from, to, userId };
      const money = (await readFor(moved.world, org, query, new Date(at), userId)).figures;
      const sales = (await moved.world.inOrg(() => metricsService.sales(ownerOf(moved.world), org, query, new Date(at)))).figures;
      expect(
        { enquiries: sales.enquiries?.value, purchases: sales.purchases?.value, value: sales.sales_value?.value, collected: money.collected?.value, outstanding: money.outstanding?.value },
        `${who}, ${from}, read ${at}`
      ).toEqual({ ...hand, value: naira(hand.value), collected: naira(hand.collected), outstanding: naira(hand.outstanding) });
    }
  };
  await check(MOVED.before.now, MOVED.before.june, "2026-06-01", "2026-06-30");
  await check(MOVED.before.now, MOVED.before.july, "2026-07-01", "2026-07-04");
  await moved.move();
  await check(MOVED.after.now, MOVED.after.june, "2026-06-01", "2026-06-30");
  await check(MOVED.after.now, MOVED.after.july, "2026-07-01", "2026-07-31");
}, 60_000);

it("examples 1 to 8 of the ledger's design, period by period (16 §6.2)", async () => {
  const w = await World.create("QA Worked Homes", "2026-01-02 09:00");
  const buyer = await w.buyer({ name: "Worked", source: BuyerSource.Referral, on: "2026-01-03 09:00" });
  const sale = await w.sale({ buyer, on: "2026-01-15 09:00", saleDate: "2026-01-15", price: 5_000_000, deposit: 1_000_000, instalments: 4, firstDue: "2026-02-01" });
  await w.pay(buyer, sale, "2026-01-15 11:00", "2026-01-15", 600_000);
  const p2 = await w.pay(buyer, sale, "2026-02-04 10:00", "2026-02-03", 2_400_000);
  const p3 = await w.pay(buyer, sale, "2026-03-21 10:00", "2026-03-20", 2_300_000);
  await w.refund(p3, 100_000, "2026-03-25 13:00", "2026-03-25", false);
  await w.refund(p3, 50_000, "2026-03-28 13:00", "2026-03-28", false);
  await w.reverse(p2, 500_000, "2026-04-05 11:00");
  const p4 = await w.pay(buyer, sale, "2026-04-09 10:00", "2026-04-08", 350_000);
  await w.reverse(p4, 350_000, "2026-04-20 11:00");
  await w.pay(buyer, sale, "2026-04-25 10:00", "2026-04-22", 350_000);
  realTime();
  const org = await companyOf(w.organizationId);
  let kept = 0;
  for (const [from, to, collected, refunded, paidSoFar] of [
    ["2026-01-01", "2026-01-31", 600_000, 0, undefined],
    ["2026-02-01", "2026-02-28", 1_900_000, 0, undefined],
    ["2026-03-01", "2026-03-31", 2_300_000, 150_000, undefined],
    ["2026-04-01", "2026-04-10", 0, 0, 4_650_000],
    ["2026-04-11", "2026-04-24", 350_000, 0, 5_000_000],
  ] as const) {
    const { figures } = await readFor(w, org, { from, to }, new Date("2026-05-10T10:00:00.000Z"));
    expect([figures.collected?.value, figures.refunded?.value], from).toEqual([naira(collected), naira(refunded)]);
    kept += figures.kept_after_refunds!.value!;
    if (paidSoFar) {
      expect(kept, to).toBe(naira(paidSoFar));
      expect(figures.outstanding?.value, to).toBe(naira(5_000_000 - paidSoFar));
    }
  }
}, 60_000);

describe("payments being checked (16 §6.4)", () => {
  let w: World;
  let org: typeof company;
  const at = new Date("2026-08-20T11:00:00.000Z");
  beforeAll(async () => {
    w = await World.create("QA Checked Homes", "2026-06-01 09:00");
    const rep = await w.person("Ife");
    // Each owes 1,000,000 since 1 July. Covered's 1,000,000 waits; Short's is 1 naira short.
    for (const [name, waiting] of [["Covered", 1_000_000], ["Short", 999_999]] as const) {
      const buyer = await w.buyer({ name, source: BuyerSource.Referral, rep, on: "2026-06-02 09:00" });
      const sale = await w.sale({ buyer, on: "2026-07-01 09:00", saleDate: "2026-07-01", price: 2_000_000, deposit: 1_000_000, instalments: 1, firstDue: "2026-12-01" });
      await w.pay(buyer, sale, "2026-08-19 09:00", "2026-08-19", waiting, false);
    }
    realTime();
    org = await companyOf(w.organizationId);
  }, 60_000);

  it("today: left out as Collections leaves them out, said beneath, and counted on both sides of the comparison", async () => {
    const metrics = await readFor(w, org, { from: "2026-08-01", to: "2026-08-20" }, at);
    const { totals } = await w.inOrg(() => collectionsService.summary(ownerOf(w) as IUser, LAGOS, "NGN", 5, at));
    expect(metrics.figures.overdue).toEqual({ value: naira(1_000_000), earlier: naira(2_000_000), difference: 0 });
    expect(metrics.figures.overdue_buyers).toEqual({ value: 1, earlier: 2, difference: 0 });
    expect([metrics.coveredMinor, metrics.coveredSales]).toEqual([naira(1_000_000), 1]);
    expect([totals.overdueMinor, totals.overdueBuyers, totals.coveredMinor]).toEqual([naira(1_000_000), 1, naira(1_000_000)]);
    const list = await w.inOrg(() => metricsService.rows(ownerOf(w), org, { from: "2026-08-01", to: "2026-08-20", metric: MetricKey.Overdue, page: 1 }, at));
    expect([list.count, list.totalMinor]).toEqual([1, naira(1_000_000)]);
  });

  it("a past date: everything overdue", async () => {
    const metrics = await readFor(w, org, { from: "2026-07-01", to: "2026-07-31" }, at);
    expect([metrics.figures.overdue?.value, metrics.figures.overdue_buyers?.value, metrics.coveredMinor]).toEqual([naira(2_000_000), 2, 0]);
  });
});

describe("overdue buyers who paid after a reminder (16 §6.5)", () => {
  let w: World;
  let org: typeof company;
  let rep: Types.ObjectId;
  // Everybody's sale is of 1 June; 1,000,000 was due that day. Reminded on
  // 10 June unless it says otherwise.
  beforeAll(async () => {
    w = await World.create("QA Reminded Homes", "2026-05-28 09:00");
    rep = await w.person("Uche");
    const other = await w.person("Second");
    const person = async (name: string, paidFirst = false) => {
      const buyer = await w.buyer({ name, source: BuyerSource.Referral, rep, on: "2026-06-01 09:00" });
      const sale = await w.sale({ buyer, on: "2026-06-01 10:00", saleDate: "2026-06-01", price: 2_000_000, deposit: 1_000_000, instalments: 1, firstDue: "2026-12-01" });
      if (paidFirst) await w.pay(buyer, sale, "2026-06-01 11:00", "2026-06-01", 1_000_000);
      return { buyer, sale };
    };
    const remind = (who: { buyer: Types.ObjectId; sale: Types.ObjectId }, on = "2026-06-10 10:00", by = rep, purpose = MessagePurpose.InstalmentOverdue) => w.message(who.buyer, by, on, purpose, who.sale);
    const pays = (who: { buyer: Types.ObjectId; sale: Types.ObjectId }, on: string, amount = 100_000, confirmed = true) => w.pay(who.buyer, who.sale, `${on} 15:00`, on, amount, confirmed);

    const everyone = new Map<string, Awaited<ReturnType<typeof person>>>();
    for (const name of ["Same day", "Next day", "Day 14", "Day 15", "Twice", "Reversed", "Partly reversed", "Pending", "Not sent", "Due soon", "Wrote to us"]) everyone.set(name, await person(name));
    everyone.set("Not overdue", await person("Not overdue", true));
    const of = (name: string) => everyone.get(name)!;
    for (const name of ["Same day", "Next day", "Day 14", "Day 15", "Twice", "Reversed", "Partly reversed", "Pending", "Not overdue"]) await remind(of(name));
    const unsent = await remind(of("Not sent"));
    await w.notSent(of("Not sent").buyer, unsent, "2026-06-10 10:05");
    await remind(of("Due soon"), "2026-06-10 10:00", rep, MessagePurpose.InstalmentDueSoon);
    // Their message, not ours, and they paid: we reminded nobody.
    await w.message(of("Wrote to us").buyer, rep, "2026-06-10 10:00", MessagePurpose.InstalmentOverdue, of("Wrote to us").sale, MessageDirection.Inbound);
    await pays(of("Wrote to us"), "2026-06-13");
    await pays(of("Same day"), "2026-06-10");
    await pays(of("Next day"), "2026-06-11");
    await remind(of("Twice"), "2026-06-12 10:00", other);
    await pays(of("Twice"), "2026-06-13");
    const recalled = await pays(of("Reversed"), "2026-06-13");
    await w.reverse(recalled, 100_000, "2026-06-20 10:00");
    const partly = await pays(of("Partly reversed"), "2026-06-13");
    await w.reverse(partly, 60_000, "2026-06-20 11:00");
    await pays(of("Pending"), "2026-06-13", 100_000, false);
    await pays(of("Not sent"), "2026-06-13");
    await pays(of("Not overdue"), "2026-06-13");
    await pays(of("Day 14"), "2026-06-24");
    await pays(of("Day 15"), "2026-06-25");
    realTime();
    org = await companyOf(w.organizationId);
  }, 60_000);

  const JUNE_DATES = { from: "2026-06-01", to: "2026-06-30" };
  const names = async (metric: MetricKey) =>
    (await w.inOrg(() => metricsService.rows(ownerOf(w), org, { ...JUNE_DATES, metric, page: 1 }, new Date("2026-07-20T10:00:00.000Z")))).rows.map((row) => row.buyer!.name).sort();

  it("who was reminded: really sent, about something overdue, and once each", async () => {
    expect(await names(MetricKey.Reminded)).toEqual(["Day 14", "Day 15", "Next day", "Partly reversed", "Pending", "Reversed", "Same day", "Twice"]);
  });

  it("who paid: from the day after to the 14th day, confirmed, with something left of it", async () => {
    expect(await names(MetricKey.PaidAfterReminder)).toEqual(["Day 14", "Next day", "Partly reversed", "Twice"]);
  });

  it("counts for whoever sent the first", async () => {
    const mine = await readFor(w, org, JUNE_DATES, new Date("2026-07-20T10:00:00.000Z"), String(rep));
    expect([mine.figures.reminded?.value, mine.figures.paid_after_reminder?.value]).toEqual([8, 4]);
  });

  it("still inside the 14 days: only those who haven't paid, and it ends with the 14th day", async () => {
    const dates = { from: "2026-06-01", to: "2026-06-11" };
    expect((await readFor(w, org, dates, new Date("2026-06-24T22:00:00.000Z"))).reminders.stillOpen).toBeGreaterThan(0);
    expect((await readFor(w, org, dates, new Date("2026-06-24T23:00:00.000Z"))).reminders.stillOpen).toBe(0);
  });
});

it("no refund is counted twice when it came from several places in the ledger", async () => {
  const entries = await data.world.inOrg(() => LedgerEntry.countDocuments({ paymentId: data.payments.p5 }));
  expect(entries).toBeGreaterThan(1);
  const list = await data.world.inOrg(() => metricsService.rows(ownerOf(data.world), company, { from: AUGUST.from, to: AUGUST.to, metric: MetricKey.Refunded, page: 1 }, now));
  expect(list.rows).toHaveLength(1);
});
