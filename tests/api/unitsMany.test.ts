import crypto from "crypto";
import { beforeAll, describe, expect, it, vi } from "vitest";
import TestAgent from "supertest/lib/agent";
import { Types } from "mongoose";
import { acceptInvitation, invitationTokenFor, inviteSalesRep, newAgent, signUpVerified, uniqueEmail } from "../helpers/api";
import { Role } from "../../src/user/enum";
import { requestContext } from "../../src/utils/requestContext";
import { zonedTime } from "../../src/utils/zonedTime";
import { scheduleGenerator } from "../../src/ledger/schedule";
import { auditEventService } from "../../src/auditEvent/service";
import { AuditEvent } from "../../src/auditEvent/entity";
import { AuditAction } from "../../src/auditEvent/enum";
import { Unit } from "../../src/unit/entity";

// Doc 19 §A4: many plots in one save, and one new price for many
// (correction 7). All or none, never twice, and every plot has its own line
// in the activity log.

const M = 100_000_000;
const today = () => zonedTime.calendarDate(new Date(), "Africa/Lagos");
const ANY_ID = String(new Types.ObjectId());

interface IRow {
  id: string;
  label: string;
  priceMinor: number;
  status: string;
  updatedAt: string;
}

let owner: TestAgent;
let second: TestAgent;
let rep: TestAgent;
let outsider: TestAgent;
let orgId: string;
let estates = 0;

const inOrg = <T>(fn: () => PromiseLike<T>) => requestContext.runInOrganization(new Types.ObjectId(orgId), async () => await fn());
const plot = (label: string, priceMinor = 15 * M) => ({ label, type: "plot", size: { value: 500, unit: "sqm" }, priceMinor });
const range = (count: number, prefix = "A-") => Array.from({ length: count }, (_, index) => plot(`${prefix}${index + 1}`));
const newEstate = async () => (await owner.post("/api/v1/estates").send({ name: `Many Estate ${++estates}` })).body.data.estate.id as string;
const addMany = (agent: TestAgent, estateId: string, units: object[]) => agent.post("/api/v1/units/many").send({ estateId, units });
const list = async (estateId: string) => (await owner.get(`/api/v1/units?estateId=${estateId}`)).body.data.units as IRow[];
const seen = (rows: IRow[]) => rows.map(({ id, updatedAt }) => ({ id, updatedAt }));
const reprice = (agent: TestAgent, estateId: string, units: object[], priceMinor: number) => agent.patch("/api/v1/units/prices").send({ estateId, priceMinor, units });
const logged = (action: AuditAction, estateId: string) => inOrg(() => AuditEvent.find({ action, "details.estateId": estateId }).lean());

const sell = async (estateId: string, unitId: string) => {
  const { buyer } = (await owner.post("/api/v1/buyers").send({ name: "Many Buyer", phone: `0806${crypto.randomInt(1_000_000, 9_999_999)}`, source: "referral", confirmSimilar: true })).body.data;
  const res = await owner.post("/api/v1/sales").send({
    buyerId: buyer.id,
    unitId,
    saleDate: today(),
    firstDueDate: scheduleGenerator.addMonths(today(), 1),
    terms: { depositType: "fixed", depositMinor: 3 * M, instalmentCount: 4, instalmentAmountRule: "equal_split" },
  });
  expect(res.status, res.body.description).toBe(201);
  return { buyerId: buyer.id as string, saleId: res.body.data.sale.id as string };
};

beforeAll(async () => {
  const account = await signUpVerified();
  owner = account.agent;
  orgId = account.organization.id;
  rep = (await inviteSalesRep(owner)).agent;
  const email = uniqueEmail("owner");
  await owner.post("/api/v1/invitations").send({ email, role: Role.OwnerAdmin });
  second = newAgent();
  expect((await acceptInvitation(second, await invitationTokenFor(email))).status).toBe(201);
  outsider = (await signUpVerified()).agent;
});

describe("many plots at once", () => {
  it("adds 500 in one save, each with its own line in the log, and lists them in natural order", async () => {
    const estateId = await newEstate();
    const res = await addMany(owner, estateId, range(500));
    expect(res.status, res.body.description).toBe(201);
    expect(res.body.data).toEqual({ added: 500 });
    const rows = await list(estateId);
    expect(rows.length).toBe(500);
    expect(rows.slice(0, 2).map((row) => row.label)).toEqual(["A-1", "A-2"]);
    expect(rows.at(-1)!.label).toBe("A-500");
    const lines = await logged(AuditAction.UnitCreated, estateId);
    expect(new Set(lines.map((line) => (line.details as { label: string }).label)).size).toBe(500);
  });

  it("keeps each plot's own size and price, and the zeros that were typed", async () => {
    const estateId = await newEstate();
    await addMany(owner, estateId, [plot("A-01"), { ...plot("B 7", 22 * M), type: "house", size: { value: 2, unit: "plot" } }]);
    expect(await list(estateId)).toMatchObject([{ label: "A-01", priceMinor: 15 * M }, { label: "B 7", type: "house", size: { value: 2, unit: "plot" }, priceMinor: 22 * M }]);
  });

  it("saves none when one number is taken, in any letter case, and names it", async () => {
    const estateId = await newEstate();
    await addMany(owner, estateId, [plot("A-3"), plot("A-7")]);
    const res = await addMany(owner, estateId, range(500, "a-"));
    expect(res.status).toBe(409);
    expect(res.body.description).toBe("Nothing was saved. This estate already has A-3 and A-7.");
    expect((await list(estateId)).length).toBe(2);
    expect((await logged(AuditAction.UnitCreated, estateId)).length).toBe(2);
  });

  it("names ten taken numbers and counts the rest", async () => {
    const estateId = await newEstate();
    await addMany(owner, estateId, range(14));
    expect((await addMany(owner, estateId, range(20))).body.description).toBe("Nothing was saved. This estate already has A-1, A-2, A-3, A-4, A-5, A-6, A-7, A-8, A-9, A-10 and 4 more.");
  });

  it("refuses a number twice in the list, none, more than 500, and a bad size unit or price", async () => {
    const estateId = await newEstate();
    const twice = await addMany(owner, estateId, [plot("A-1"), plot("B-1"), plot("a-1")]);
    expect(twice.status).toBe(400);
    expect(twice.body.description).toBe("a-1 is in the list twice.");
    for (const units of [[], range(501), [{ ...plot("A-1"), size: { value: 1, unit: "cubit" } }], [plot("A-1", 0)], [plot("A-1", 1.5)]]) expect((await addMany(owner, estateId, units)).status).toBe(400);
    expect((await list(estateId)).length).toBe(0);
  });

  it("the same key twice adds them once", async () => {
    const estateId = await newEstate();
    const key = crypto.randomUUID();
    const send = () => addMany(owner, estateId, range(30)).set("Idempotency-Key", key);
    expect((await send()).status).toBe(201);
    const again = await send();
    expect(again.status).toBe(201);
    expect(again.headers["idempotent-replayed"]).toBe("true");
    expect((await list(estateId)).length).toBe(30);
    expect((await logged(AuditAction.UnitCreated, estateId)).length).toBe(30);
  });

  it("two Owners adding the same plots at the same moment: one saves, the other is told which", async () => {
    for (let round = 0; round < 5; round++) {
      const estateId = await newEstate();
      const results = await Promise.all([addMany(owner, estateId, range(40)), addMany(second, estateId, range(40).slice(20))]);
      expect(results.map((res) => res.status).sort()).toEqual([201, 409]);
      expect(results.find((res) => res.status === 409)!.body.description).toMatch(/^Nothing was saved\. This estate already has A-/);
      const rows = await list(estateId);
      expect([20, 40]).toContain(rows.length);
    }
  });

  it("a failure halfway leaves nothing", async () => {
    const estateId = await newEstate();
    const spy = vi.spyOn(auditEventService, "recordMany").mockRejectedValueOnce(new Error("stopped halfway"));
    expect((await addMany(owner, estateId, range(50))).status).toBe(500);
    spy.mockRestore();
    expect((await list(estateId)).length).toBe(0);
  });

  it("only the company's own Owner, and only an active estate", async () => {
    const estateId = await newEstate();
    expect((await addMany(rep, estateId, range(2))).status).toBe(403);
    expect((await addMany(outsider, estateId, range(2))).status).toBe(404);
    expect((await addMany(owner, ANY_ID, range(2))).status).toBe(404);
    await owner.patch(`/api/v1/estates/${estateId}/archive`).send({});
    expect((await addMany(owner, estateId, range(2))).status).toBe(409);
  });
});

describe("the price of many plots (correction 7)", () => {
  it("changes only the price, and each plot gets its usual line in the log", async () => {
    const estateId = await newEstate();
    await addMany(owner, estateId, [...range(30), plot("B-1", 20 * M)]);
    const before = await list(estateId);
    const res = await reprice(owner, estateId, seen(before), 16.5 * M);
    expect(res.status, res.body.description).toBe(200);
    expect(res.body.data).toEqual({ changed: 31 });
    const after = await list(estateId);
    const without = (rows: IRow[]) => rows.map((row) => ({ ...row, priceMinor: 0, updatedAt: "" }));
    expect(without(after)).toEqual(without(before));
    expect(after.every((row) => row.priceMinor === 16.5 * M)).toBe(true);
    const lines = (await logged(AuditAction.UnitUpdated, estateId)).map((line) => line.details as Record<string, unknown>);
    expect(lines.length).toBe(31);
    expect(lines.find((line) => line.label === "B-1")).toMatchObject({ previousPriceMinor: 20 * M, priceMinor: 16.5 * M, currency: "NGN" });
  });

  it("the line in the log is the one a single edit writes", async () => {
    const estateId = await newEstate();
    await addMany(owner, estateId, [plot("A-1"), plot("A-2")]);
    const [one, two] = await list(estateId);
    await owner.patch(`/api/v1/units/${one.id}`).send(plot("A-1", 17 * M));
    await reprice(owner, estateId, seen([two]), 17 * M);
    const lines = (await logged(AuditAction.UnitUpdated, estateId)).map((line) => line.details as Record<string, unknown>);
    const [single, many] = ["A-1", "A-2"].map((label) => lines.find((line) => line.label === label)!);
    expect({ ...many, label: "A-1" }).toEqual(single);
  });

  it("saves nothing when one was sold meanwhile, and names it; a reserved one may change", async () => {
    const estateId = await newEstate();
    await addMany(owner, estateId, range(5));
    const first = await list(estateId);
    await owner.patch(`/api/v1/units/${first[1].id}/status`).send({ status: "reserved" });
    const rows = await list(estateId);
    await sell(estateId, rows[2].id);
    const res = await reprice(owner, estateId, seen(rows), 18 * M);
    expect(res.status).toBe(409);
    expect(res.body.description).toBe("No price was changed. Sold since you opened this list: A-3. Look at the list again.");
    expect((await list(estateId)).every((row) => row.priceMinor === 15 * M)).toBe(true);
    expect((await logged(AuditAction.UnitUpdated, estateId)).length).toBe(0);
    expect((await reprice(owner, estateId, seen(rows.filter((_, index) => index !== 2)), 18 * M)).body.data).toEqual({ changed: 4 });
  });

  it("saves nothing when one was changed or removed by somebody else, and names both", async () => {
    const estateId = await newEstate();
    await addMany(owner, estateId, range(4));
    const rows = await list(estateId);
    await second.patch(`/api/v1/units/${rows[0].id}`).send({ ...plot("A-1"), size: { value: 600, unit: "sqm" } });
    await second.delete(`/api/v1/units/${rows[3].id}`);
    const res = await reprice(owner, estateId, seen(rows), 18 * M);
    expect(res.status).toBe(409);
    expect(res.body.description).toBe("No price was changed. Changed by somebody else: A-1 and A-4. Look at the list again.");
    expect((await list(estateId)).every((row) => row.priceMinor === 15 * M)).toBe(true);
  });

  it("two Owners at the same moment: one price wins whole, the other is told", async () => {
    for (let round = 0; round < 5; round++) {
      const estateId = await newEstate();
      await addMany(owner, estateId, range(20));
      const rows = seen(await list(estateId));
      const results = await Promise.all([reprice(owner, estateId, rows, 16 * M), reprice(second, estateId, rows, 17 * M)]);
      expect(results.map((res) => res.status).sort()).toEqual([200, 409]);
      expect(new Set((await list(estateId)).map((row) => row.priceMinor)).size).toBe(1);
      expect((await logged(AuditAction.UnitUpdated, estateId)).length).toBe(20);
    }
  });

  it("a sale and a new price at the same moment: the sale keeps the price it was made at, or the price isn't changed", async () => {
    for (let round = 0; round < 3; round++) {
      const estateId = await newEstate();
      await addMany(owner, estateId, range(3));
      const rows = await list(estateId);
      const [{ saleId }, repriced] = await Promise.all([sell(estateId, rows[0].id), reprice(owner, estateId, seen(rows), 16 * M)]);
      const { sale } = (await owner.get(`/api/v1/sales/${saleId}`)).body.data;
      const prices = (await list(estateId)).map((row) => row.priceMinor);
      expect([200, 409]).toContain(repriced.status);
      expect(new Set(prices).size).toBe(1);
      expect([15 * M, 16 * M]).toContain(sale.priceMinor);
      if (repriced.status === 409) expect(prices[0]).toBe(15 * M);
    }
  });

  it("nothing already agreed changes: balances, schedules, statements and receipts are the same before and after", async () => {
    const estateId = await newEstate();
    await addMany(owner, estateId, range(6));
    const rows = await list(estateId);
    // One sale that goes on, and one cancelled: its plot can be sold again,
    // so its price may change, and the old sale must not.
    const going = await sell(estateId, rows[0].id);
    const ended = await sell(estateId, rows[1].id);
    for (const { buyerId, saleId } of [going, ended]) {
      const paid = await owner.post("/api/v1/payments").send({ buyerId, saleId, amountMinor: 3 * M, paidAt: today(), method: "bank_transfer", reference: `MANY ${saleId}` });
      expect(paid.status, paid.body.description).toBe(201);
      expect((await owner.post(`/api/v1/payments/${paid.body.data.payment.id}/confirm`).send({})).status).toBe(200);
      const receipt = await owner.post(`/api/v1/payments/${paid.body.data.payment.id}/issued-receipts`).send({});
      expect(receipt.status, receipt.body.description).toBe(201);
    }
    const cancelled = await owner.post(`/api/v1/sales/${ended.saleId}/cancel`).send({ reason: "Changed their mind", buyerStage: "negotiation" });
    expect(cancelled.status, cancelled.body.description).toBeLessThan(300);

    const agreed = async () =>
      Promise.all(
        [going, ended].flatMap(({ buyerId, saleId }) => [
          owner.get(`/api/v1/sales/${saleId}`).then((res) => res.body.data),
          owner.get(`/api/v1/payments?buyerId=${buyerId}`).then((res) => res.body.data),
          owner.get(`/api/v1/buyers/${buyerId}/statement`).then((res) => {
            expect(res.status).toBe(200);
            // The moment it was asked for is the only thing that moves.
            return JSON.parse(JSON.stringify(res.body.data, (key, value) => (/^(asOf|generatedAt|madeAt|preparedAt)$/.test(key) ? undefined : value)));
          }),
        ])
      );
    const before = await agreed();
    const changeable = (await list(estateId)).filter((row) => row.status === "available");
    expect(changeable.map((row) => row.label)).toContain("A-2");
    expect((await reprice(owner, estateId, seen(changeable), 99 * M)).body.data).toEqual({ changed: 5 });
    expect(await agreed()).toEqual(before);
    expect((await list(estateId)).find((row) => row.label === "A-1")!.priceMinor).toBe(15 * M);
  });

  it("the same key twice changes them once; the same price again is refused", async () => {
    const estateId = await newEstate();
    await addMany(owner, estateId, range(3));
    const rows = seen(await list(estateId));
    const key = crypto.randomUUID();
    const send = () => reprice(owner, estateId, rows, 16 * M).set("Idempotency-Key", key);
    expect((await send()).status).toBe(200);
    expect((await send()).headers["idempotent-replayed"]).toBe("true");
    expect((await logged(AuditAction.UnitUpdated, estateId)).length).toBe(3);
    const same = await reprice(owner, estateId, seen(await list(estateId)), 16 * M);
    expect(same.status).toBe(400);
    expect(same.body.description).toBe("That is already the price of every plot you chose.");
  });

  it("only the company's own Owner, one estate at a time, and at most 500", async () => {
    const [estateId, other] = [await newEstate(), await newEstate()];
    await addMany(owner, estateId, range(2));
    await addMany(owner, other, range(1, "Z-"));
    const rows = seen(await list(estateId));
    expect((await reprice(rep, estateId, rows, 16 * M)).status).toBe(403);
    expect((await reprice(outsider, estateId, rows, 16 * M)).status).toBe(404);
    expect((await reprice(owner, estateId, [...rows, ...seen(await list(other))], 16 * M)).status).toBe(404);
    for (const units of [[], [rows[0], rows[0]], Array.from({ length: 501 }, () => ({ id: String(new Types.ObjectId()), updatedAt: rows[0].updatedAt }))]) expect((await reprice(owner, estateId, units, 16 * M)).status).toBe(400);
    expect((await reprice(owner, estateId, rows, 0)).status).toBe(400);
    expect((await inOrg(() => Unit.countDocuments({ priceMinor: 16 * M, estateId }))) as number).toBe(0);
  });
});
