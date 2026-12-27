import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { naira, realTime } from "../helpers/ledger";
import { chartMonths } from "../../src/metrics/months";
import { metricsService } from "../../src/metrics/service";
import { buildDataset, Dataset } from "./dataset";
import { AUGUST, JULY, JUNE, NOW, Who } from "./expected";
import { companyOf, ownerOf, repUser, userIdFor } from "./helpers";

// 16 §11.2: the two charts. Each bar is the figure for that month, by hand.
const now = new Date(NOW);
const MONTHS = [JUNE, JULY, AUGUST];
let data: Dataset;
let company: Awaited<ReturnType<typeof companyOf>>;
beforeAll(async () => {
  data = await buildDataset();
  company = await companyOf(data.world.organizationId);
}, 120_000);
afterAll(realTime);

describe.each(Object.values(Who))("%s", (who) => {
  it("every bar is that month's figure, whatever dates are chosen", async () => {
    const userId = userIdFor(data, who);
    const [sales, money] = await data.world.inOrg(() =>
      Promise.all([metricsService.sales(ownerOf(data.world), company, { from: "2026-07-05", to: "2026-07-06", userId }, now), metricsService.collections(ownerOf(data.world), company, { userId }, now)])
    );
    const bars = (value: (month: (typeof MONTHS)[number]) => number) => MONTHS.map((month) => ({ from: month.from, to: month.to, value: value(month), ...(month === AUGUST && { isSoFar: true }) }));
    expect(sales.months).toEqual(bars((month) => month.expected[who].enquiries));
    expect(money.months).toEqual(bars((month) => naira(month.expected[who].collected)));
  });
});

it("a rep's bars are their own", async () => {
  const id = data.users[Who.Ada];
  const { months } = await data.world.inOrg(() => metricsService.sales(repUser(id), company, {}, now));
  expect(months.map((month) => month.value)).toEqual(MONTHS.map((month) => month.expected[Who.Ada].enquiries));
});

describe("which months", () => {
  const months = (today: string, since: string) => chartMonths(today, since, "Africa/Lagos").map((month) => `${month.from} ${month.to}`);
  it("six, across a new year, the last one up to today", () => {
    expect(months("2026-02-10", "2024-01-01")).toEqual(["2025-09-01 2025-09-30", "2025-10-01 2025-10-31", "2025-11-01 2025-11-30", "2025-12-01 2025-12-31", "2026-01-01 2026-01-31", "2026-02-01 2026-02-10"]);
  });
  it("none the company wasn't here for from the first day, but always this one", () => {
    expect(months("2026-08-20", "2026-06-02")).toEqual(["2026-07-01 2026-07-31", "2026-08-01 2026-08-20"]);
    expect(months("2026-08-20", "2026-06-01")).toHaveLength(3);
    expect(months("2026-08-20", "2026-08-15")).toEqual(["2026-08-01 2026-08-20"]);
  });
  it("on the last day the month is whole", () => {
    expect(months("2026-08-31", "2026-08-01")).toEqual(["2026-08-01 2026-08-31"]);
  });
});
