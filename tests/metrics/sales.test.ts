import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { realTime } from "../helpers/ledger";
import { metricsService } from "../../src/metrics/service";
import { ComparisonBasis, MetricKey } from "../../src/metrics/enum";
import { buildDataset, buildMoved, Dataset } from "./dataset";
import { AUGUST, AUGUST_AGAINST_JULY, EARLY_JULY, FOLLOW_UPS_NOW, IExpected, IRange, JULY, JUNE, LATE_JULY, MOVED, NOW, Who } from "./expected";
import { companyOf, ownerOf, repUser, userIdFor } from "./helpers";

// 16 §13: the Sales section and first contact, exact, for the company and
// for each rep.
const now = new Date(NOW);
let data: Dataset;
let company: Awaited<ReturnType<typeof companyOf>>;
beforeAll(async () => {
  data = await buildDataset();
  company = await companyOf(data.world.organizationId);
}, 120_000);
afterAll(realTime);

const minor = (naira: number) => naira * 100;
const read = (range: { from: string; to: string }, userId?: string, at = now) => data.world.inOrg(() => metricsService.sales(ownerOf(data.world), company, { from: range.from, to: range.to, userId }, at));

const shown = (metrics: Awaited<ReturnType<typeof read>>) => {
  const value = (key: MetricKey) => metrics.figures[key]?.value;
  return {
    enquiries: value(MetricKey.Enquiries),
    qualified: value(MetricKey.Qualified),
    booked: value(MetricKey.InspectionsBooked),
    completed: value(MetricKey.InspectionsCompleted),
    noShows: value(MetricKey.NoShows),
    purchases: value(MetricKey.Purchases),
    value: value(MetricKey.SalesValue),
    cancelled: value(MetricKey.SalesCancelled),
    cancelledValue: metrics.cancelledValueMinor,
    average: metrics.firstContact.average.value,
    median: metrics.firstContact.median.value,
    notYetContacted: value(MetricKey.NotYetContacted),
    notTimed: value(MetricKey.NotTimed),
  };
};
const expected = (row: IExpected) => ({
  enquiries: row.enquiries, qualified: row.qualified, booked: row.booked, completed: row.completed, noShows: row.noShows, purchases: row.purchases,
  value: minor(row.value), cancelled: row.cancelled, cancelledValue: minor(row.cancelledValue), average: row.average, median: row.median,
  notYetContacted: row.notYetContacted, notTimed: row.notTimed,
});

const RANGES: [string, IRange][] = [["June", JUNE], ["July", JULY], ["1-20 August", AUGUST]];

describe.each(RANGES)("%s, by hand", (_name, range) => {
  it.each(Object.values(Who))("%s", async (who) => {
    expect(shown(await read(range, userIdFor(data, who)))).toEqual(expected(range.expected[who]));
  });

  it("every count adds up to the company's", async () => {
    const [everyone, ...each] = await Promise.all(Object.values(Who).map((who) => read(range, userIdFor(data, who)).then(shown)));
    for (const key of ["enquiries", "qualified", "booked", "completed", "noShows", "purchases", "value", "cancelled", "cancelledValue", "notYetContacted", "notTimed"] as const) {
      expect(each.reduce((sum, one) => sum + one[key]!, 0), key).toBe(everyone[key]);
    }
  });
});

it("1-20 July, by hand", async () => {
  expect(shown(await read(EARLY_JULY))).toEqual(expected(EARLY_JULY.company));
});

it("1-20 July and 21-31 July make July", async () => {
  const [first, second, whole] = [shown(await read(EARLY_JULY)), shown(await read(LATE_JULY)), shown(await read(JULY))];
  for (const key of ["enquiries", "qualified", "booked", "completed", "noShows", "purchases", "value", "cancelled", "cancelledValue"] as const) {
    expect(second[key], key).toBe(LATE_JULY.company[key as "enquiries"]);
    expect(first[key]! + second[key]!, key).toBe(whole[key]);
  }
});

it("compares 1-20 August with 1-20 July", async () => {
  const metrics = await read(AUGUST);
  expect(metrics.period.comparison).toMatchObject({ from: "2026-07-01", to: "2026-07-20", basis: ComparisonBasis.Measured });
  const difference = (key: MetricKey) => metrics.figures[key]?.difference;
  expect({
    enquiries: difference(MetricKey.Enquiries),
    qualified: difference(MetricKey.Qualified),
    booked: difference(MetricKey.InspectionsBooked),
    completed: difference(MetricKey.InspectionsCompleted),
    purchases: difference(MetricKey.Purchases),
    firstContact: metrics.firstContact.average.difference,
  }).toEqual({ enquiries: 2, qualified: 0, booked: -1, completed: 0, purchases: 0, firstContact: AUGUST_AGAINST_JULY.firstContact });
  expect(metrics.bookedThenCancelled).toBe(1);
});

it("doesn't compare June with a May Estapath never measured", async () => {
  const metrics = await read(JUNE);
  expect(metrics.period.comparison).toMatchObject({ from: "2026-05-01", to: "2026-05-31", basis: ComparisonBasis.None });
  expect(metrics.figures[MetricKey.Enquiries]).toEqual({ value: 3 });
});

it("gives no rate under 20 enquiries, only counts, without the imported buyer's sale", async () => {
  const { rates, importedPurchases } = await read(JUNE);
  expect(rates.map(({ count, of, per100 }) => [count, of, per100])).toEqual([[2, 3, undefined], [1, 3, undefined], [1, 3, undefined], [1, 3, undefined]]);
  expect(importedPurchases).toBe(1);
});

it.each(Object.values(Who))("overdue follow-ups now, %s", async (who) => {
  expect((await read(JUNE, userIdFor(data, who))).now.overdueFollowUps).toBe(FOLLOW_UPS_NOW[who]);
});

// 16 §11.3: as many rows as the figure says, for every figure with a list.
describe.each(RANGES)("the list behind each figure, %s", (_name, range) => {
  const LISTS = Object.values(MetricKey).filter((key) => ![MetricKey.Per100].includes(key));
  it.each(Object.values(Who))("%s", async (who) => {
    const metrics = await read(range, userIdFor(data, who));
    for (const metric of LISTS) {
      const list = await data.world.inOrg(() => metricsService.rows(ownerOf(data.world), company, { from: range.from, to: range.to, userId: userIdFor(data, who), metric, page: 1 }, now));
      const value = metric === MetricKey.FirstContact ? metrics.firstContact.timed : metric === MetricKey.OverdueFollowUps ? metrics.now.overdueFollowUps : metrics.figures[metric]!.value;
      if (metric === MetricKey.SalesValue) expect(list.totalMinor, metric).toBe(value);
      else expect(list.rows.length, metric).toBe(value);
      expect(list.count).toBe(list.rows.length);
      for (const row of list.rows) expect(row.buyer?.name, "the Owner sees every row").toBeTruthy();
    }
  });
});

it("a rep's own figures are those of §13.5", async () => {
  const mine = await data.world.inOrg(() => metricsService.sales(repUser(data.users.bayo), company, JUNE, now));
  expect(shown(mine)).toEqual(expected(JUNE.expected[Who.Bayo]));
});

it("a rep's list counts a buyer now with another rep and says nothing about them (3.1)", async () => {
  const list = (metric: MetricKey, range: IRange, user = repUser(data.users.bayo)) => data.world.inOrg(() => metricsService.rows(user, company, { from: range.from, to: range.to, metric, page: 1 }, now));
  // Bayo's June enquiry is Bola, now Ada's.
  for (const metric of [MetricKey.Enquiries, MetricKey.Qualified, MetricKey.FirstContact]) {
    const hidden = await list(metric, JUNE);
    expect(hidden).toMatchObject({ count: 1, rows: [{ isAnotherRep: true }] });
    expect(Object.keys(hidden.rows[0]), metric).toEqual(["isAnotherRep"]);
    expect(JSON.stringify(hidden)).not.toContain(String(data.buyers.bola));
  }
  // Chidi's August enquiry is Halima, now Bayo's.
  expect((await list(MetricKey.Enquiries, AUGUST, repUser(data.users.chidi))).rows).toEqual([{ isAnotherRep: true }]);
  // Theirs still: named.
  expect((await list(MetricKey.Enquiries, JULY)).rows[0].buyer?.name).toBe("Funmi");
});

it("the same for a rep's inspections and sales", async () => {
  const moved = await buildMoved();
  await moved.move();
  const org = await companyOf(moved.world.organizationId);
  const at = new Date(MOVED.after.now);
  const visit = await moved.world.book(moved.tunde, moved.users.emeka, "2026-07-06 10:00", "2026-07-08 10:00");
  realTime();
  for (const [metric, from, to] of [[MetricKey.Purchases, "2026-06-01", "2026-06-30"], [MetricKey.InspectionsBooked, "2026-07-01", "2026-07-31"]] as const) {
    const list = await moved.world.inOrg(() => metricsService.rows(repUser(moved.users.emeka), org, { from, to, metric, page: 1 }, at));
    expect(list.count, metric).toBe(1);
    expect(list.rows, metric).toEqual([{ isAnotherRep: true }]);
    expect(JSON.stringify(list)).not.toContain(String(visit));
  }
}, 60_000);
