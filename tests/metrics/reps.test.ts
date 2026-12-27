import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { naira, realTime } from "../helpers/ledger";
import { IRepFigures } from "../../src/metrics/interface";
import { metricsService } from "../../src/metrics/service";
import { buildDataset, Dataset } from "./dataset";
import { AUGUST, IExpected, IRange, JULY, JUNE, NOW, Who } from "./expected";
import { companyOf, ownerOf, userIdFor } from "./helpers";

// 16 §13.5: the Reps table, exact, and the same as each rep's own page.
const now = new Date(NOW);
let data: Dataset;
let company: Awaited<ReturnType<typeof companyOf>>;
beforeAll(async () => {
  data = await buildDataset();
  company = await companyOf(data.world.organizationId);
}, 120_000);
afterAll(realTime);

const reps = (range: { from: string; to: string }) => data.world.inOrg(() => metricsService.reps(company, { from: range.from, to: range.to }, now));
const PEOPLE = [Who.Ada, Who.Bayo, Who.Chidi] as const;
const NAMES = { [Who.Ada]: "Ada Test", [Who.Bayo]: "Bayo Test", [Who.Chidi]: "Chidi Test" };

const expected = (row: IExpected): Omit<IRepFigures, "timed"> => ({
  enquiries: row.enquiries, qualified: row.qualified, booked: row.booked, completed: row.completed, purchases: row.purchases, valueMinor: naira(row.value),
  firstContactMinutes: row.average, collectedMinor: naira(row.collected), outstandingMinor: naira(row.outstanding), overdueMinor: naira(row.overdue),
});
const isEmpty = (row: IExpected) => Object.values(expected(row)).every((value) => !value);

describe.each([["June", JUNE], ["July", JULY], ["1-20 August", AUGUST]] as [string, IRange][])("%s", (_name, range) => {
  it("everyone first, then each person by name with their hand-worked figures, and no row with nothing in it", async () => {
    const { everyone, people, noRep } = await reps(range);
    expect(everyone).toMatchObject(expected(range.expected[Who.Company]));
    const shown = PEOPLE.filter((who) => !isEmpty(range.expected[who]));
    expect(people.map((person) => person.name)).toEqual(shown.map((who) => NAMES[who]));
    shown.forEach((who, index) => expect(people[index], who).toMatchObject(expected(range.expected[who])));
    if (isEmpty(range.expected[Who.NoRep])) expect(noRep).toBeUndefined();
    else expect(noRep).toMatchObject(expected(range.expected[Who.NoRep]));
  });

  it("every column adds up to everyone's", async () => {
    const { everyone, people, noRep } = await reps(range);
    for (const key of ["enquiries", "qualified", "booked", "completed", "purchases", "valueMinor", "timed", "collectedMinor", "outstandingMinor", "overdueMinor"] as const) {
      expect([...people, ...(noRep ? [noRep] : [])].reduce((sum, row) => sum + row[key], 0), key).toBe(everyone[key]);
    }
  });

  it("a person's row is their own page", async () => {
    const { people } = await reps(range);
    for (const who of PEOPLE) {
      const person = people.find((row) => row.name === NAMES[who]);
      if (!person) continue;
      const query = { from: range.from, to: range.to, userId: userIdFor(data, who) };
      const sales = await data.world.inOrg(() => metricsService.sales(ownerOf(data.world), company, query, now));
      const money = await data.world.inOrg(() => metricsService.collections(ownerOf(data.world), company, query, now));
      expect([person.enquiries, person.purchases, person.valueMinor, person.firstContactMinutes, person.collectedMinor, person.outstandingMinor, person.overdueMinor]).toEqual([
        sales.figures.enquiries?.value, sales.figures.purchases?.value, sales.figures.sales_value?.value, sales.firstContact.average.value, money.figures.collected?.value, money.figures.outstanding?.value, money.figures.overdue?.value,
      ]);
    }
  });
});

it("somebody who no longer has access keeps their row, marked", async () => {
  const { people } = await reps(JUNE);
  expect(people.map((person) => [person.name, person.hasAccess])).toEqual([["Ada Test", true], ["Bayo Test", true], ["Chidi Test", false]]);
});

// Nothing here ranks anybody (doc 14).
it("the order is by name whatever the figures, and no row says how it compares with another", async () => {
  for (const range of [JUNE, JULY, AUGUST]) {
    const { people } = await reps(range);
    expect(people.map((person) => person.name)).toEqual([...people.map((person) => person.name)].sort());
    for (const person of people) expect(Object.keys(person).join()).not.toMatch(/rank|best|worst|score|position|difference/i);
  }
});
