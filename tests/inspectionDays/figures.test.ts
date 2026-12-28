import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { InspectionStatus } from "../../src/inspection/enum";
import { inspectionDayMarkService } from "../../src/inspectionDay/marks";
import { inspectionDayService } from "../../src/inspectionDay/service";
import { MetricKey } from "../../src/metrics/enum";
import { metricsService } from "../../src/metrics/service";
import { IUser } from "../../src/user/interface";
import { at, realTime } from "../helpers/ledger";
import { ownerOf } from "../metrics/helpers";
import { buildGroupDay, GroupDay } from "./dataset";
import { DAY_PAGE, FIGURES, NOW, PEOPLE_WHO_CAME, PERIOD, Rep, STEPS } from "./expected";

// 17 §C4.5, exact: the seats after every step, the day's own page, and
// Phase 7's figures, for the company and for each rep.
const now = new Date(`${NOW.replace(" ", "T")}:00.000+01:00`);
let data: GroupDay;
beforeAll(async () => {
  data = await buildGroupDay();
}, 120_000);
afterAll(realTime);

const sales = async (rep?: Rep) => {
  const metrics = await data.world.inOrg(() => metricsService.sales(ownerOf(data.world), data.company, { ...PERIOD, userId: rep && String(data.reps[rep]) }, now));
  const value = (key: MetricKey) => metrics.figures[key]?.value;
  return {
    booked: value(MetricKey.InspectionsBooked),
    completed: value(MetricKey.InspectionsCompleted),
    noShows: value(MetricKey.NoShows),
    purchases: value(MetricKey.Purchases),
    value: value(MetricKey.SalesValue)! / 100,
    cancelled: value(MetricKey.SalesCancelled),
    cancelledValue: metrics.cancelledValueMinor! / 100,
  };
};
const page = (user: IUser) => data.world.inOrg(() => inspectionDayService.page(user, data.dayId));

describe("the hand-worked group day", () => {
  it("has the seats after each step, Rotimi's refused move included (correction 14)", () => {
    expect(data.seats).toEqual(STEPS.filter((step) => step.taken !== undefined).map(({ on, step, buyer, taken }) => ({ step: `${on} ${step} ${buyer}`, taken })));
  });

  it("gives Phase 7's figures, for the company and each rep", async () => {
    expect(await sales()).toEqual(FIGURES.company);
    expect(await sales(Rep.Ada)).toEqual(FIGURES[Rep.Ada]);
    expect(await sales(Rep.Bayo)).toEqual(FIGURES[Rep.Bayo]);
  });

  it("gives the day's own page, for the Owner and each rep", async () => {
    const [company, ada, bayo] = [await page(data.owner), await page(data.userFor(Rep.Ada)), await page(data.userFor(Rep.Bayo))];
    expect(company.figures).toMatchObject(DAY_PAGE.company);
    expect(ada.figures).toMatchObject(DAY_PAGE[Rep.Ada]);
    expect(bayo.figures).toMatchObject(DAY_PAGE[Rep.Bayo]);
    expect(company.figures.peopleWhoCame).toBe(PEOPLE_WHO_CAME);
  });

  // Last: it changes the day. Peju was added by mistake (correction 12).
  it("an arrival undone counts in no figure, Inspections booked included", async () => {
    at("2026-08-15T09:30:00.000Z");
    const peju = String(data.buyers.get("peju"));
    const qualified = async () => JSON.stringify(await data.world.inOrg(() => metricsService.rows(ownerOf(data.world), data.company, { ...PERIOD, metric: MetricKey.Qualified, page: 1 }, now)));
    expect(await qualified()).toContain(peju);
    expect((await data.world.inOrg(() => inspectionDayMarkService.undo(data.userFor(Rep.Bayo), data.dayId, peju, InspectionStatus.Completed))).removed).toBe(true);
    const less = { booked: -1, completed: -1 };
    for (const [who, expected] of [[undefined, FIGURES.company], [Rep.Bayo, FIGURES[Rep.Bayo]]] as const) {
      expect(await sales(who)).toEqual({ ...expected, booked: expected.booked + less.booked, completed: expected.completed + less.completed });
    }
    const { figures, day } = await page(data.owner);
    expect(figures).toMatchObject({ came: 4, arrivedUnbooked: 0, cancelled: 1, peopleWhoCame: 7 });
    expect(day.seatsTaken).toBe(9);
    // The stage move the arrival caused never was one: Peju never qualified.
    expect(await qualified()).not.toContain(peju);
  });
});
