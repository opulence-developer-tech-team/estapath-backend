import { afterAll, beforeAll, describe, expect, it } from "vitest";
import TestAgent from "supertest/lib/agent";
import { Types } from "mongoose";
import { inviteSalesRep, newAgent, signUpVerified } from "../helpers/api";
import { requestContext } from "../../src/utils/requestContext";
import { Buyer } from "../../src/buyer/entity";
import { Sale } from "../../src/sale/entity";
import { SaleAccount } from "../../src/saleAccount/entity";
import { Payment } from "../../src/payment/entity";
import { PaymentState } from "../../src/paymentState/entity";
import { LedgerEntry } from "../../src/ledgerEntry/entity";
import { TimelineEvent } from "../../src/timeline/entity";
import { Inspection } from "../../src/inspection/entity";
import { MetricKey } from "../../src/metrics/enum";

// The metrics routes: who may read what, one organisation at a time, and
// nothing written (16 §14).
type Account = Awaited<ReturnType<typeof signUpVerified>>;
let a: Account;
let b: Account;
let rep: Awaited<ReturnType<typeof inviteSalesRep>>;
let other: Awaited<ReturnType<typeof inviteSalesRep>>;

const M = 100_000_000;
const today = () => new Date(Date.now() + 3_600_000).toISOString().slice(0, 10);
const post = async (agent: TestAgent, path: string, body: Record<string, unknown>, status = 201) => {
  const res = await agent.post(`/api/v1${path}`).set("Idempotency-Key", crypto.randomUUID()).send(body);
  expect(res.status, `${path}: ${JSON.stringify(res.body)}`).toBe(status);
  return res.body.data;
};
let phone = 5_000_000;

// An enquiry, a visit, a sale and a confirmed payment.
const busy = async (account: Account, name: string, assignedUserId?: string) => {
  const { buyer } = await post(account.agent, "/buyers", { name, phone: `0809${++phone}`, source: "facebook", assignedUserId, confirmSimilar: true });
  const { estate } = await post(account.agent, "/estates", { name: `${name} Estate` });
  const { unit } = await post(account.agent, "/units", { estateId: estate.id, label: `${name} Plot`, type: "plot", size: { value: 500, unit: "sqm" }, priceMinor: 10 * M });
  await post(account.agent, "/inspections", { buyerId: buyer.id, estateId: estate.id, type: "physical", scheduledAt: new Date(Date.now() + 60_000).toISOString() });
  const terms = { depositType: "fixed", depositMinor: 2 * M, instalmentCount: 1, instalmentAmountRule: "equal_split" };
  const { sale } = await post(account.agent, "/sales", { buyerId: buyer.id, unitId: unit.id, saleDate: today(), firstDueDate: "2099-01-01", terms });
  const { payment } = await post(account.agent, "/payments", { buyerId: buyer.id, saleId: sale.id, amountMinor: 1 * M, paidAt: today(), method: "bank_transfer" });
  await post(account.agent, `/payments/${payment.id}/confirm`, {}, 200);
  return { buyer: buyer.id as string, sale: sale.id as string };
};

const ROUTES = ["/metrics/sales", "/metrics/collections", "/metrics/rows?metric=enquiries", "/metrics/rows?metric=collected"];
// The Owner's alone: a rep gets nothing of them.
const OWNER_ROUTES = ["/metrics/reps", "/metrics/sources", "/metrics/ai", "/metrics/baselines"];
// Worked out from other figures, which have the lists.
const NO_LIST = [MetricKey.Per100, MetricKey.KeptAfterRefunds];
const get = (agent: TestAgent, path: string, query: Record<string, string> = {}) => agent.get(`/api/v1${path}`).query(query);

beforeAll(async () => {
  [a, b] = [await signUpVerified(), await signUpVerified()];
  [rep, other] = [await inviteSalesRep(a.agent), await inviteSalesRep(a.agent)];
  await busy(a, "Alpha", rep.user.id);
  await busy(a, "Beta", other.user.id);
  for (const name of ["Stranger One", "Stranger Two", "Stranger Three"]) await busy(b, name);
}, 60_000);

describe.each(ROUTES)("GET %s", (route) => {
  it("needs a signed-in user", async () => {
    expect((await get(newAgent(), route)).status).toBe(401);
  });

  it("a rep who asks for anybody else is told nothing is there", async () => {
    for (const userId of [other.user.id, a.user.id, b.user.id, "none", new Types.ObjectId().toString()]) {
      const res = await get(rep.agent, route, { userId });
      expect(res.status, userId).toBe(404);
      expect(res.body.data ?? null).toBeNull();
    }
    expect((await get(rep.agent, route, { userId: rep.user.id })).status).toBe(200);
  });

  it("an Owner can't ask about another organisation's person", async () => {
    expect((await get(a.agent, route, { userId: b.user.id })).status).toBe(404);
    expect((await get(a.agent, route, { userId: rep.user.id })).status).toBe(200);
  });

  it("refuses dates that aren't real, the future, unknown keys and operators", async () => {
    const mark = route.includes("?") ? "&" : "?";
    for (const query of ["from=2026-02-31", "from=yesterday", "to=2999-01-01", "from=1999-01-01", "from=2026-03-02&to=2026-03-01", "extra=1", "from[$gt]=2026-01-01", "userId[$ne]=x"]) {
      expect((await a.agent.get(`/api/v1${route}${mark}${query}`)).status, query).toBe(400);
    }
  });
});

describe.each(OWNER_ROUTES)("GET %s, the Owner's alone", (route) => {
  it("needs a signed-in Owner/Admin", async () => {
    expect((await get(newAgent(), route)).status).toBe(401);
    const refused = await get(rep.agent, route);
    expect(refused.status).toBe(403);
    expect(refused.body.data ?? null).toBeNull();
    expect((await get(a.agent, route)).status).toBe(200);
  });

  it("refuses dates that aren't real, the future, and unknown keys", async () => {
    for (const query of ["from=2026-02-31", "to=2999-01-01", "from=2026-03-02&to=2026-03-01", "extra=1", "from[$gt]=2026-01-01"]) {
      expect((await a.agent.get(`/api/v1${route}?${query}`)).status, query).toBe(400);
    }
  });

  it("holds nothing of another organisation", async () => {
    const [mine, theirs] = [await get(a.agent, route), await get(b.agent, route)];
    expect(JSON.stringify(mine.body)).not.toMatch(new RegExp(`Stranger|${b.user.id}`));
    expect(JSON.stringify(theirs.body)).not.toMatch(new RegExp(`Alpha|Beta|${rep.user.id}|${other.user.id}|${a.user.id}`));
  });
});

it("reps side by side: each one's own, adding up", async () => {
  const { everyone, people, noRep } = (await get(a.agent, "/metrics/reps")).body.data;
  expect(everyone).toMatchObject({ enquiries: 2, purchases: 2, valueMinor: 20 * M, collectedMinor: 2 * M, outstandingMinor: 18 * M });
  expect(people.map((person: { id: string }) => person.id).sort()).toEqual([rep.user.id, other.user.id].sort());
  for (const person of people) expect(person).toMatchObject({ enquiries: 1, purchases: 1, collectedMinor: 1 * M, outstandingMinor: 9 * M, hasAccess: true });
  expect(noRep).toBeUndefined();
});

it("each organisation reads only its own, and a rep only theirs, with no other name", async () => {
  const counts = async (agent: TestAgent) => {
    const { figures } = (await get(agent, "/metrics/sales")).body.data;
    return [figures.enquiries.value, figures.inspections_booked.value, figures.purchases.value, figures.sales_value.value];
  };
  expect(await counts(a.agent)).toEqual([2, 2, 2, 20 * M]);
  expect(await counts(b.agent)).toEqual([3, 3, 3, 30 * M]);
  expect(await counts(rep.agent)).toEqual([1, 1, 1, 10 * M]);
  const money = async (agent: TestAgent) => {
    const { figures } = (await get(agent, "/metrics/collections")).body.data;
    return [figures.collected.value, figures.outstanding.value];
  };
  expect(await money(a.agent)).toEqual([2 * M, 18 * M]);
  expect(await money(b.agent)).toEqual([3 * M, 27 * M]);
  expect(await money(rep.agent)).toEqual([1 * M, 9 * M]);
  for (const metric of Object.values(MetricKey).filter((key) => !NO_LIST.includes(key))) {
    const [mine, theirs] = [await get(rep.agent, "/metrics/rows", { metric }), await get(a.agent, "/metrics/rows", { metric })];
    expect(mine.status, metric).toBe(200);
    expect(JSON.stringify(mine.body), metric).not.toMatch(/Beta|Stranger/);
    expect(JSON.stringify(theirs.body), metric).not.toContain("Stranger");
  }
});

it("a rate and what was kept have no list; an unknown figure is refused", async () => {
  for (const metric of NO_LIST) expect((await get(a.agent, "/metrics/rows", { metric })).status, metric).toBe(400);
  expect((await get(a.agent, "/metrics/rows", { metric: "everything" })).status).toBe(400);
  expect((await get(a.agent, "/metrics/rows")).status).toBe(400);
});

it("the list comes in pages with every row once", async () => {
  const many = await signUpVerified();
  await requestContext.runInOrganization(new Types.ObjectId(many.organization.id), async () => {
    const enquiredAt = new Date();
    await Buyer.insertMany(
      Array.from({ length: 60 }, (_, index) => ({ name: `Many ${index}`, nameLower: `many ${index}`, source: "facebook", locationType: "in_country", countryCode: "NG", timezone: "Africa/Lagos", currency: "NGN", stage: "enquiry", stageChangedAt: enquiredAt, enquiredAt, createdBy: new Types.ObjectId(many.user.id) }))
    );
  });
  const seen: string[] = [];
  let page: number | null = 1;
  while (page) {
    const { data }: { data: { count: number; nextPage: number | null; rows: { buyer: { id: string } }[] } } = (await get(many.agent, "/metrics/rows", { metric: MetricKey.Enquiries, page: String(page) })).body;
    expect(data.count).toBe(60);
    seen.push(...data.rows.map((row) => row.buyer.id));
    page = data.nextPage;
  }
  expect(new Set(seen).size).toBe(60);
  expect(seen).toHaveLength(60);
});

// Read before and after every route, by everybody who may call it.
describe("nothing in Phase 7 changes a record", () => {
  let before: string;
  const copy = () =>
    requestContext.runInOrganization(new Types.ObjectId(a.organization.id), async () => {
      const kept: unknown[] = [];
      for (const model of [Buyer, Sale, SaleAccount, Payment, PaymentState, LedgerEntry, TimelineEvent, Inspection] as unknown as (typeof Buyer)[]) kept.push(await model.find().sort({ _id: 1 }).lean());
      return JSON.stringify(kept);
    });
  beforeAll(async () => {
    before = await copy();
  });
  it.each(ROUTES)("%s", async (route) => {
    for (const agent of [a.agent, rep.agent]) expect((await get(agent, route)).status).toBe(200);
  });
  it.each(OWNER_ROUTES)("%s", async (route) => {
    expect((await get(a.agent, route)).status).toBe(200);
  });
  afterAll(async () => {
    expect(await copy()).toBe(before);
  });
});
