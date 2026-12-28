import { expect, it } from "vitest";
import { DAY, DAY_PAGE, FIGURES, PEOPLE_WHO_CAME, Rep, Step, STEPS } from "./expected";

// The group day of 17 §C4.5 against itself: the steps give the seats and the
// totals written beside them, added up here without any app code.
const people = (step: { guests?: number }) => 1 + (step.guests ?? 0);
const added = (buyer: string) => STEPS.find((row) => row.buyer === buyer && [Step.Add, Step.Move, Step.Arrive].includes(row.step))!;
const buyersOf = (step: Step, by?: Rep) => STEPS.filter((row) => row.step === step && (!by || row.by === by)).map((row) => row.buyer);

it("the seats after each step, and no booking past the ninth seat", () => {
  let taken = 0;
  for (const row of STEPS.filter((one) => one.taken !== undefined)) {
    if ([Step.Add, Step.Move, Step.Arrive].includes(row.step)) taken += people(row);
    if (row.step === Step.TakeOff) taken -= people(added(row.buyer));
    if (row.step === Step.MoveRefused) expect(taken + people(row)).toBeGreaterThan(DAY.seats);
    if ([Step.Add, Step.Move].includes(row.step)) expect(taken).toBeLessThanOrEqual(DAY.seats);
    expect(taken, `${row.on} ${row.buyer}`).toBe(row.taken);
  }
});

it("the company's figures are the reps' together, and booked + arrived = came + didn't come + not marked", () => {
  for (const table of [FIGURES, DAY_PAGE] as Record<string, Record<string, number>>[]) {
    for (const key of Object.keys(table.company)) expect(table[Rep.Ada][key] + table[Rep.Bayo][key], key).toBe(table.company[key]);
  }
  for (const page of Object.values(DAY_PAGE)) expect(page.bookedBefore + page.arrivedUnbooked).toBe(page.came + page.didNotCome + page.notMarked);
});

it("who came, and how many people", () => {
  for (const rep of [Rep.Ada, Rep.Bayo]) expect([...buyersOf(Step.Came, rep), ...buyersOf(Step.Arrive, rep)]).toHaveLength(DAY_PAGE[rep].came);
  expect([...buyersOf(Step.Came), ...buyersOf(Step.Arrive)].reduce((sum, buyer) => sum + people(added(buyer)), 0)).toBe(PEOPLE_WHO_CAME);
});
