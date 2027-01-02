import fs from "fs";
import path from "path";
import { Types } from "mongoose";
import { expect, vi } from "vitest";
import { newAgent, PASSWORD } from "../helpers/api";
import { MetricKey } from "../../src/metrics/enum";

// The full answers of every /metrics route, as the code of 5b17bb9 gave them
// (2 January 2027), kept in tests/fixtures/metrics. Work that makes the
// figures faster must not change one of them. Only a change to what a figure
// means may write them again: KEEP_ANSWERS=write, with the reason in the
// commit.

const WRITE = process.env.KEEP_ANSWERS === "write";
const ID = /\b[a-f0-9]{24}\b/g;
const NO_LIST: readonly MetricKey[] = [MetricKey.Per100, MetricKey.KeptAfterRefunds];
const LISTS = Object.values(MetricKey).filter((metric) => !NO_LIST.includes(metric));

export interface IKeptPeriod {
  name: string;
  from: string;
  to: string;
}

interface ICompany {
  file: string;
  // The moment every answer is asked for.
  now: Date;
  periods: IKeptPeriod[];
  ownerEmail: string;
  reps: { name: string; id: Types.ObjectId; email?: string }[];
  // How many pages of each list are kept; the figure counts them all.
  pages: number;
  names?: Map<string, string>;
}

type Agent = ReturnType<typeof newAgent>;

// The records get new ids on every run, in the same order: bson numbers them
// one after another from a random start, which is fixed here so that it never
// passes its end half way.
export const fixIdOrder = () => {
  (Types.ObjectId as unknown as { index: number }).index = 0;
};

// Every answer, by what was asked, with each id replaced by a name.
const ask = async (company: ICompany) => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(company.now);
  try {
    const signIn = async (email: string) => {
      const agent = newAgent();
      expect((await agent.post("/api/v1/auth/login").send({ email, password: PASSWORD })).status).toBe(200);
      return agent;
    };
    const answers: Record<string, unknown> = {};
    const names = new Map([...(company.names ?? []), ...company.reps.map((rep) => [String(rep.id), rep.name] as const)]);
    const keep = async (agent: Agent, label: string, route: string, query: Record<string, string>) => {
      const res = await agent.get(`/api/v1/metrics/${route}`).query(query);
      expect(res.status, `${label}: ${JSON.stringify(res.body).slice(0, 200)}`).toBe(200);
      // In order of appearance within one answer.
      const unnamed = new Map<string, string>();
      const named = (id: string) => names.get(id) ?? unnamed.get(id) ?? (unnamed.set(id, `id ${unnamed.size + 1}`), unnamed.get(id)!);
      answers[label] = JSON.parse(JSON.stringify(res.body.data).replace(ID, named));
      return res.body.data;
    };

    const people: { name: string; agent: Agent; userIds: [string, string | undefined][]; isOwner: boolean }[] = [
      { name: "owner", agent: await signIn(company.ownerEmail), isOwner: true, userIds: [["everyone", undefined], ...company.reps.map((rep): [string, string] => [rep.name, String(rep.id)]), ["no rep", "none"]] },
    ];
    for (const rep of company.reps) if (rep.email) people.push({ name: rep.name, agent: await signIn(rep.email), isOwner: false, userIds: [["own", undefined]] });

    for (const { name, agent, userIds, isOwner } of people) {
      if (isOwner) await keep(agent, `${name} | baselines`, "baselines", {});
      for (const { name: period, from, to } of company.periods) {
        for (const route of isOwner ? ["reps", "sources", "ai"] : []) await keep(agent, `${name} | ${route} | ${period}`, route, { from, to });
        for (const [who, userId] of userIds) {
          const about = { from, to, ...(userId && { userId }) };
          for (const route of ["sales", "collections"]) await keep(agent, `${name} | ${route} | ${period} | ${who}`, route, about);
          for (const metric of LISTS) {
            for (let page = 1; page <= company.pages; page++) {
              const { nextPage } = await keep(agent, `${name} | rows ${metric} ${page} | ${period} | ${who}`, "rows", { ...about, metric, page: String(page) });
              if (!nextPage) break;
            }
          }
        }
      }
    }
    return answers;
  } finally {
    vi.useRealTimers();
  }
};

// One answer a line: small, and a change is easy to read.
const toText = (answers: Record<string, unknown>) => `{\n${Object.entries(answers).map(([label, answer]) => `${JSON.stringify(label)}:${JSON.stringify(answer)}`).join(",\n")}\n}\n`;

export const expectKeptAnswers = async (company: ICompany) => {
  const answers = await ask(company);
  const file = path.join(__dirname, "../fixtures/metrics", company.file);
  if (WRITE) fs.writeFileSync(file, toText(answers));
  const kept = JSON.parse(fs.readFileSync(file, "utf8")) as Record<string, unknown>;
  expect(Object.keys(answers)).toEqual(Object.keys(kept));
  // Exactly the same text, so the order of every row and key too.
  const changed = Object.keys(kept).filter((label) => JSON.stringify(answers[label]) !== JSON.stringify(kept[label]));
  for (const label of changed.slice(0, 3)) expect(answers[label], label).toEqual(kept[label]);
  expect(changed).toEqual([]);
  return Object.keys(kept).length;
};
