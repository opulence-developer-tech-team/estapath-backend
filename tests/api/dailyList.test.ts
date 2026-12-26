import crypto from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import TestAgent from "supertest/lib/agent";
import { Types } from "mongoose";
import { inviteSalesRep, newAgent, signUpVerified } from "../helpers/api";
import { requestContext } from "../../src/utils/requestContext";
import { zonedTime } from "../../src/utils/zonedTime";
import { Buyer } from "../../src/buyer/entity";
import { ImportedMessage } from "../../src/timeline/entity";
import { TimelineActorType } from "../../src/timeline/enum";
import { ChatSenderRole } from "../../src/chatImport/enum";

// The daily list over HTTP (15 §2, §3): who sees what, the Owner's lines,
// paging, and agreement with Collections. The list's own rules are proved
// in tests/dailyList with a fixed clock.
const M = 1_000_000 * 100;
const ZONE = "Africa/Lagos";
const today = () => zonedTime.calendarDate(new Date(), ZONE);
const inDays = (days: number) => zonedTime.addCalendarDays(today(), days);
const midday = (days: number) => new Date(zonedTime.startOfDate(inDays(days), ZONE).getTime() + 12 * 3_600_000).toISOString();

let owner: TestAgent;
let orgId: string;
let ada: TestAgent;
let adaId: string;
let bola: TestAgent;
let bolaId: string;
let estateId: string;
let phone = 3_200_000;
let unitNumber = 0;

const inOrg = <T>(fn: () => PromiseLike<T>) => requestContext.runInOrganization(new Types.ObjectId(orgId), async () => await fn());
const ok = <T extends { status: number; body: any }>(res: T, status = 200) => {
  expect(res.status, res.body.description).toBe(status);
  return res.body.data;
};
const addBuyer = async (name: string, body: Record<string, unknown> = {}) =>
  ok(await owner.post("/api/v1/buyers").send({ name, phone: `0807${++phone}`, source: "referral", ...body }), 201).buyer.id as string;
const list = async (agent: TestAgent, query: Record<string, string> = {}) => ok(await agent.get("/api/v1/daily-list").query(query));
const names = (data: { rows: { buyer: { name: string } }[] }) => data.rows.map((row) => row.buyer.name);
const sell = async (buyerId: string, saleDate: string, depositMinor = 1 * M) => {
  const { unit } = ok(await owner.post("/api/v1/units").send({ estateId, label: `D-${++unitNumber}`, type: "plot", size: { value: 500, unit: "sqm" }, priceMinor: 10 * M }), 201);
  const terms = { depositType: "fixed", depositMinor, instalmentCount: 3, instalmentAmountRule: "equal_split" };
  return ok(await owner.post("/api/v1/sales").send({ buyerId, unitId: unit.id, saleDate, firstDueDate: inDays(30), terms }), 201).sale.id as string;
};
const pay = async (buyerId: string, saleId: string, amountMinor: number) =>
  ok(await owner.post("/api/v1/payments").send({ buyerId, saleId, amountMinor, paidAt: today(), method: "bank_transfer", senderName: "Payer", confirmDuplicate: true }), 201);

beforeAll(async () => {
  const account = await signUpVerified({ organizationName: "Daily List Co" });
  owner = account.agent;
  orgId = account.organization.id;
  const first = await inviteSalesRep(owner);
  const second = await inviteSalesRep(owner);
  ada = first.agent;
  adaId = first.user.id;
  bola = second.agent;
  bolaId = second.user.id;
  estateId = ok(await owner.post("/api/v1/estates").send({ name: "Daily Estate", location: { area: "Lekki", city: "Lagos" } }), 201).estate.id;
});

describe("GET /daily-list: who sees what (15 §3)", () => {
  it("a rep sees their own buyers only, most urgent first, with the reason in words", async () => {
    await addBuyer("Late Follow-up", { assignedUserId: adaId, nextAction: "Send the plan", nextActionAt: midday(-3) });
    await addBuyer("New Person", { assignedUserId: adaId });
    await addBuyer("Bola's Buyer", { assignedUserId: bolaId, nextAction: "Call", nextActionAt: midday(-1) });
    const data = await list(ada);
    expect(names(data)).toEqual(["New Person", "Late Follow-up"]);
    expect(data.rows[1].line).toMatch(/^Follow-up was due \d+ \w{3} \(3 days ago\): Send the plan$/);
    expect(data).toMatchObject({ today: today(), person: null, total: 2, counts: { new_buyer: 1, follow_up_overdue: 1 }, nextCursor: null });
    expect(data.team).toBeUndefined();
    // No row holds a phone number: only an opened row does.
    expect(JSON.stringify(data)).not.toMatch(/\+234/);
    expect(names(await list(bola))).toEqual(["Bola's Buyer"]);
  });

  it("only an Owner/Admin opens someone else's list; another organisation's rep is not found", async () => {
    expect((await ada.get("/api/v1/daily-list").query({ repId: bolaId })).status).toBe(403);
    const theirs = await list(owner, { repId: adaId });
    expect(names(theirs)).toEqual(["New Person", "Late Follow-up"]);
    expect(theirs.person).toMatchObject({ id: adaId, active: true });
    const outsider = await signUpVerified({ organizationName: "Other List Co" });
    expect((await outsider.agent.get("/api/v1/daily-list").query({ repId: adaId })).status).toBe(404);
    expect(await list(outsider.agent)).toMatchObject({ total: 0, rows: [], buyers: 0, noNextStep: { count: 0 }, team: { people: [], noRepOverdue: null, noRepImported: 0 } });
    expect((await newAgent().get("/api/v1/daily-list")).status).toBe(401);
    expect((await owner.get("/api/v1/daily-list").query({ after: "nonsense" })).status).toBe(400);
  });

  it("buyers with no rep are on the Owner's list, with one line for debts and one for imports (3.1)", async () => {
    const nobody = await addBuyer("Nobody's Enquiry");
    await inOrg(() => Buyer.updateOne({ _id: nobody }, { $set: { enquiredAt: new Date(midday(-15)) } }));
    const importBatchId = new Types.ObjectId();
    const imported = await addBuyer("Imported Quiet");
    const importedDue = await addBuyer("Imported Due", { nextAction: "Call", nextActionAt: midday(0) });
    await inOrg(() => Buyer.updateMany({ _id: { $in: [imported, importedDue] } }, { $set: { importBatchId } }));
    const debtor = await addBuyer("Nobody's Debtor");
    await sell(debtor, inDays(-20));

    const data = await list(owner);
    expect(names(data)).toEqual(["Nobody's Enquiry", "Imported Due"]);
    expect(data.rows.every((row: { noRep: boolean }) => row.noRep)).toBe(true);
    expect(data.rows[0].action).toBe("give_to_rep");
    // The line's count is the length of the list it links to.
    expect(data.team.noRepImported).toBe(2);
    const { buyers } = ok(await owner.get("/api/v1/buyers").query({ unassigned: "true", imported: "true" }));
    expect(buyers.map((buyer: { name: string }) => buyer.name).sort()).toEqual(["Imported Due", "Imported Quiet"]);
    const { overdue } = ok(await owner.get("/api/v1/collections"));
    const noRep = overdue.items.filter((sale: { rep?: unknown }) => !sale.rep);
    expect(data.team.noRepOverdue).toEqual({ buyers: 1, overdueMinor: noRep.reduce((sum: number, sale: { overdueMinor: number }) => sum + sale.overdueMinor, 0), currency: "NGN" });
    expect(data.team.noRepOverdue.overdueMinor).toBe(1 * M);
    // Not on a rep's list, nor on that list when the Owner opens it.
    expect(names(await list(owner, { repId: adaId }))).not.toContain("Nobody's Enquiry");
  });

  it("someone without access keeps their list and a line until their last buyer is moved (3.2)", async () => {
    const tola = await inviteSalesRep(owner);
    const buyerId = await addBuyer("Tola's Buyer", { assignedUserId: tola.user.id, nextAction: "Call", nextActionAt: midday(-1) });
    const person = async () => (await list(owner)).team.people.find((member: { id: string }) => member.id === tola.user.id);
    expect(await person()).toMatchObject({ active: true, buyers: 1 });
    expect((await list(owner)).team.withoutAccess).toEqual([]);

    const off = await owner.patch(`/api/v1/users/${tola.user.id}/deactivate`).send();
    expect(off.status, off.body.description).toBe(200);
    expect((await list(owner)).team.withoutAccess).toMatchObject([{ id: tola.user.id, active: false, buyers: 1 }]);
    const theirs = await list(owner, { repId: tola.user.id });
    expect([names(theirs), theirs.person.active]).toEqual([["Tola's Buyer"], false]);

    ok(await owner.patch(`/api/v1/buyers/${buyerId}/assignment`).send({ assignedUserId: bolaId }));
    expect(await person()).toBeUndefined();
    expect((await list(owner)).team.withoutAccess).toEqual([]);
  });

  // Found while building slice 3: every buyer is saved with the company's time
  // zone, so a buyer abroad never showed their own time.
  it("a buyer abroad shows their time zone when their country has only one", async () => {
    const abroad = { assignedUserId: adaId, locationType: "abroad", nextAction: "Call", nextActionAt: midday(-1) };
    const london = await addBuyer("London Buyer", { ...abroad, countryCode: "GB" });
    const houston = await addBuyer("Houston Buyer", { ...abroad, countryCode: "US" });
    const { rows } = await list(ada);
    const zoneOf = (id: string) => rows.find((row: { buyer: { id: string } }) => row.buyer.id === id).timezone;
    expect([zoneOf(london), zoneOf(houston)]).toEqual(["Europe/London", undefined]);
  });

  it("a deleted buyer has no row", async () => {
    const before = await list(bola);
    const gone = await addBuyer("Deleted Buyer", { assignedUserId: bolaId, nextAction: "Call", nextActionAt: midday(-1) });
    expect((await list(bola)).total).toBe(before.total + 1);
    await inOrg(async () => (await Buyer.findById(gone))!.softDelete(new Types.ObjectId(bolaId)));
    expect(await list(bola)).toEqual(before);
  });
});

describe("the list and Collections agree (15 §2.1)", () => {
  it("the same buyers are overdue in both, for the same amounts, before any rest", async () => {
    // Generated from a fixed seed: deposits due on different days, part
    // paid, covered by a pending payment, partly covered, cancelled.
    let state = 20_261_226;
    const random = (limit: number) => {
      state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
      return state % limit;
    };
    for (let index = 0; index < 14; index++) {
      const buyerId = await addBuyer(`Generated ${index}`, { assignedUserId: index % 2 ? adaId : bolaId });
      const saleId = await sell(buyerId, inDays(-random(12)), (1 + random(3)) * M);
      const kind = random(5);
      if (kind === 1) await pay(buyerId, saleId, 3 * M);
      if (kind === 2) await pay(buyerId, saleId, M / 4);
      if (kind === 3) {
        const { payment } = await pay(buyerId, saleId, M / 2);
        ok(await owner.post(`/api/v1/payments/${payment.id}/confirm`).send({}));
      }
      if (kind === 4) ok(await owner.post(`/api/v1/sales/${saleId}/cancel`).send({ reason: "Withdrew", buyerStage: "negotiation" }));
    }
    for (const [agent, repId] of [[ada, adaId], [bola, bolaId]] as const) {
      const { overdue } = ok(await agent.get("/api/v1/collections"));
      const fromCollections = overdue.items.map((sale: any) => [sale.buyer.name, sale.saleId]).sort();
      const debts: [string, string][] = [];
      let after: string | undefined;
      do {
        const page = await list(owner, { repId, ...(after && { after }) });
        for (const row of page.rows) if (row.reason === "instalment_overdue") debts.push([row.buyer.name, row.saleId]);
        after = page.nextCursor ?? undefined;
      } while (after);
      expect(debts.sort()).toEqual(fromCollections);
      expect(debts.length).toBeGreaterThan(1);
    }
  });

  it("reads the calls of the buyers with a reason only, never imported messages", async () => {
    const buyerId = await addBuyer("Called Buyer", { assignedUserId: adaId });
    ok(await ada.post(`/api/v1/buyers/${buyerId}/calls`).send({ direction: "outbound", outcome: "no_answer", startedAt: new Date().toISOString() }), 201);
    await inOrg(() =>
      ImportedMessage.create({ buyerId, actorType: TimelineActorType.Buyer, occurredAt: new Date(), chatImportId: new Types.ObjectId(), seq: 0, lineNumber: 1, senderLabel: "Buyer", senderRole: ChatSenderRole.Buyer, body: "hello", messageKey: crypto.randomBytes(32).toString("hex") })
    );
    const row = (await list(ada)).rows.find((item: { buyer: { id: string } }) => item.buyer.id === buyerId);
    expect(row.note).toMatch(/^Called at \d+:\d\d [ap]m, no answer$/);
    expect(row.reason).toBe("new_buyer");
  });
});
