import { afterAll, beforeAll, expect, it } from "vitest";
import { realTime } from "../helpers/ledger";
import { AiSuggestion } from "../../src/aiSuggestion/entity";
import { AiSuggestionStatus } from "../../src/aiSuggestion/enum";
import { metricsService } from "../../src/metrics/service";
import { buildDataset, Dataset } from "./dataset";
import { AI_AUGUST, AUGUST, JULY, NOW } from "./expected";
import { companyOf } from "./helpers";

// 16 §10 and §13.7: what became of the AI's suggestions, by hand.
const now = new Date(NOW);
let data: Dataset;
let company: Awaited<ReturnType<typeof companyOf>>;
beforeAll(async () => {
  data = await buildDataset();
  company = await companyOf(data.world.organizationId);
}, 120_000);
afterAll(realTime);

const read = (range: { from: string; to: string }, at = now) => data.world.inOrg(() => metricsService.ai(company, { from: range.from, to: range.to }, at));

it("by kind, 1–20 August", async () => {
  const { kinds, everything } = await read(AUGUST);
  expect(Object.fromEntries(kinds.map(({ kind, ...answers }) => [kind, answers]))).toEqual(AI_AUGUST);
  // The other company's suggestions are nowhere in these.
  expect(everything).toEqual({ used: 3, changed: 2, turnedDown: 1, notAnswered: 1, waiting: 1 });
});

it("by who decided them, by name; the rest belong to no one", async () => {
  const { people, noOne, everything } = await read(AUGUST);
  expect(people.map(({ name, used, changed, turnedDown }) => ({ name: name.split(" ")[0], used, changed, turnedDown }))).toEqual([
    { name: "Ada", used: 1, changed: 2, turnedDown: 0 },
    { name: "Bayo", used: 2, changed: 0, turnedDown: 1 },
  ]);
  expect(noOne).toEqual({ notAnswered: 1, waiting: 1 });
  for (const key of ["used", "changed", "turnedDown"] as const) expect(people.reduce((sum, person) => sum + person[key], 0)).toBe(everything[key]);
});

it("one still waiting becomes not answered when its date passes, with nothing written", async () => {
  const later = new Date("2026-09-02T12:00:00.000Z");
  const { everything } = await read(AUGUST, later);
  expect(everything).toMatchObject({ notAnswered: 2, waiting: 0 });
  expect(await data.world.inOrg(() => AiSuggestion.countDocuments({ status: AiSuggestionStatus.Pending }))).toBe(2);
});

it("nothing made in the dates: no kinds and nobody, not a wall of zeros", async () => {
  const { kinds, people, noOne } = await read(JULY);
  expect({ kinds, people, noOne }).toEqual({ kinds: [], people: [], noOne: { notAnswered: 0, waiting: 0 } });
});
