import { describe, expect, it } from "vitest";
import { at } from "../helpers/ledger";
import { buildLargeCompany } from "../perf/largeCompany";
import { zonedTime } from "../../src/utils/zonedTime";
import { buildDataset } from "./dataset";
import { NOW } from "./expected";
import { expectKeptAnswers, fixIdOrder } from "./keptAnswers";
import { makeUntidy } from "./untidy";

// No figure may change when the reading gets faster (Part 8.2, fix one): every
// /metrics route, for a month and for a year, for the Owner and for reps.

describe("the answers of 5b17bb9, exactly", () => {
  it("the hand-calculated company", async () => {
    fixIdOrder();
    const { world, users, buyers, sales, payments, campaigns } = await buildDataset();
    const names = new Map(Object.entries({ ...buyers, ...sales, ...payments, ...campaigns }).map(([name, id]) => [String(id), name]));
    const asked = await expectKeptAnswers({
      file: "hand-calculated.json",
      now: new Date(NOW),
      periods: [{ name: "June", from: "2026-06-01", to: "2026-06-30" }, { name: "July", from: "2026-07-01", to: "2026-07-31" }, { name: "August so far", from: "2026-08-01", to: "2026-08-20" }, { name: "ten days", from: "2026-07-11", to: "2026-07-20" }, { name: "this year", from: "2026-01-01", to: "2026-08-20" }, { name: "a year", from: "2025-08-21", to: "2026-08-20" }],
      ownerEmail: world.ownerEmail,
      reps: [{ name: "Ada", id: users.ada, email: world.emails.get("Ada") }, { name: "Bayo", id: users.bayo, email: world.emails.get("Bayo") }, { name: "Chidi", id: users.chidi }],
      names,
      pages: 3,
    });
    expect(asked).toBeGreaterThan(500);
  }, 180_000);

  it("the large company of npm run test:speed", async () => {
    fixIdOrder();
    at("2027-01-02T12:00:00.000Z");
    const { world, reps, today } = await buildLargeCompany({ buyers: 5000, sales: 1000, reps: 30 });
    expect(today).toBe("2027-01-02");
    const on = (days: number) => zonedTime.addCalendarDays(today, days);
    const company = {
      now: new Date("2027-01-02T12:00:00.000Z"),
      periods: [{ name: "a month", from: on(-30), to: on(-1) }, { name: "a year", from: on(-365), to: today }],
      ownerEmail: world.ownerEmail,
      reps: [{ name: "Rep0", id: reps[0], email: world.emails.get("Rep0") }],
      pages: 1,
    };
    expect(await expectKeptAnswers({ ...company, file: "large.json" })).toBeGreaterThan(150);

    // The same company after years of real use, where a shortcut would show.
    await makeUntidy(world.organizationId, reps);
    const spring = { name: "April to June", from: "2026-04-01", to: "2026-06-30" };
    expect(await expectKeptAnswers({ ...company, periods: [...company.periods, spring], file: "large-untidy.json" })).toBeGreaterThan(200);
  }, 600_000);
});
