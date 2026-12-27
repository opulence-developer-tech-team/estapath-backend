import fs from "fs";
import mongoose from "mongoose";
import { beforeAll, expect, it } from "vitest";
import { newAgent, PASSWORD } from "../helpers/api";
import { zonedTime } from "../../src/utils/zonedTime";
import { buildLargeCompany } from "./largeCompany";

// 16 §12.3 and RUNBOOK §14: each Performance route, for a month and for a
// year, at a company of 5,000 buyers and 1,000 sales. SPEED_RUNS: how many
// times each (100 when not set). SPEED_OUT: where the figures are written.
const RUNS = Number(process.env.SPEED_RUNS ?? 100);
// SPEED_ONLY: only the routes whose name has this in it.
const ONLY = process.env.SPEED_ONLY ?? "";
const LIMIT_MS = 300;
let company: Awaited<ReturnType<typeof buildLargeCompany>>;

beforeAll(async () => {
  const started = Date.now();
  company = await buildLargeCompany({ buyers: 5000, sales: 1000, reps: 30 });
  const db = mongoose.connection.db!;
  const count = (name: string) => db.collection(name).countDocuments();
  process.stdout.write(`\nBuilt in ${Math.round((Date.now() - started) / 1000)} s: ${await count("buyers")} buyers, ${await count("sales")} sales, ${await count("ledgerentries")} ledger entries, ${await count("timelineevents")} timeline events, ${await count("auditevents")} activity log events\n`);
}, 600_000);

it(`every route's p95 is under ${LIMIT_MS} ms`, async () => {
  const signIn = async (email: string) => {
    const agent = newAgent();
    expect((await agent.post("/api/v1/auth/login").send({ email, password: PASSWORD })).status).toBe(200);
    return agent;
  };
  const [owner, rep] = [await signIn(company.world.ownerEmail), await signIn(company.world.emails.get("Rep0")!)];
  const { today } = company;
  const DATES = { month: `from=${zonedTime.addCalendarDays(today, -30)}&to=${zonedTime.addCalendarDays(today, -1)}`, year: `from=${zonedTime.addCalendarDays(today, -365)}&to=${today}` };
  const routes = [
    ["sales", owner, "/metrics/sales?"], ["collections", owner, "/metrics/collections?"], ["reps", owner, "/metrics/reps?"], ["sources", owner, "/metrics/sources?"], ["ai", owner, "/metrics/ai?"],
    ["sales (rep)", rep, "/metrics/sales?"], ["collections (rep)", rep, "/metrics/collections?"],
    ["rows, enquiries", owner, "/metrics/rows?metric=enquiries&"], ["rows, outstanding", owner, "/metrics/rows?metric=outstanding&"],
  ] as const;
  const results: { route: string; dates: string; medianMs: number; p95Ms: number; runs: number }[] = [];
  for (const [route, agent, path] of routes.filter(([name]) => name.includes(ONLY))) {
    for (const [dates, query] of Object.entries(DATES)) {
      const times: number[] = [];
      for (let run = 0; run < RUNS + 1; run++) {
        const at = performance.now();
        const res = await agent.get(`/api/v1${path}${query}`);
        expect(res.status, `${route}: ${JSON.stringify(res.body).slice(0, 200)}`).toBe(200);
        // The first call warms the code up; the rest are measured.
        if (run) times.push(performance.now() - at);
      }
      times.sort((a, b) => a - b);
      const at = (share: number) => Math.round(times[Math.min(times.length - 1, Math.ceil(times.length * share) - 1)]);
      results.push({ route, dates, medianMs: at(0.5), p95Ms: at(0.95), runs: RUNS });
      process.stdout.write(`${route}, ${dates}: median ${at(0.5)} ms, p95 ${at(0.95)} ms\n`);
    }
  }
  if (process.env.SPEED_OUT) fs.writeFileSync(process.env.SPEED_OUT, JSON.stringify(results, null, 2));
  expect(results.filter((result) => result.p95Ms >= LIMIT_MS)).toEqual([]);
});
