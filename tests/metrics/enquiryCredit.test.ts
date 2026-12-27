import { afterAll, beforeAll, expect, it } from "vitest";
import { Types } from "mongoose";
import { BuyerSource, BuyerStage } from "../../src/buyer/enum";
import { MetricKey } from "../../src/metrics/enum";
import { metricsService } from "../../src/metrics/service";
import { Role } from "../../src/user/enum";
import { realTime } from "../helpers/ledger";
import { World } from "./dataset";
import { companyOf, ownerOf, repUser } from "./helpers";

// 16 §7.3, the owner's answer of 27 December 2026: an enquiry is the first
// SALES REP's, even if an Owner/Admin had the buyer first. Worked by hand:
//
// | Buyer   | Enquired | Given to                                   | Enquiry is |
// | Added   | 2 Jun    | Ngozi (Owner), Ada the same day            | Ada        |
// | Kept    | 3 Jun    | Ngozi                                      | Ngozi      |
// | Passed  | 4 Jun    | Ngozi, Ada 5 Jun, Bayo 6 Jun               | Ada        |
// | Nobody's| 7 Jun    | no one, Ngozi 8 Jun, Bayo 9 Jun            | Bayo       |
// | Waiting | 10 Jun   | no one                                     | No rep     |
// | Admins  | 11 Jun   | Ngozi, Ugo (an Admin) 12 Jun               | Ngozi      |
// | WasRep  | 12 Jun   | Tayo (a rep until 20 Jun), Ada 21 Jun      | Tayo       |
// | WasOwner| 13 Jun   | Sola (an Admin until 20 Jun), Ada 22 Jun   | Ada        |
// | WalkIn  | 14 Jun   | Ngozi, Ada 15 Jun                          | Ada        |
// | Late    | 28 Jun   | Ngozi, Bayo **3 Jul**                      | Bayo, June |
//
// June: Ada 4, Bayo 2, Ngozi 2, Tayo 1, no rep 1 = 10. July: 0.
const JUNE = { from: "2026-06-01", to: "2026-06-30" };
const JULY = { from: "2026-07-01", to: "2026-07-20" };
const now = new Date("2026-07-20T11:00:00.000Z");

let w: World;
let company: Awaited<ReturnType<typeof companyOf>>;
let people: Record<"ngozi" | "ugo" | "ada" | "bayo" | "tayo" | "sola", Types.ObjectId>;

beforeAll(async () => {
  w = await World.create("QA Credit Homes", "2026-05-28 09:00");
  const ngozi = w.actor._id;
  const [ugo, ada, bayo, tayo, sola] = [await w.person("Ugo", Role.OwnerAdmin), await w.person("Ada"), await w.person("Bayo"), await w.person("Tayo"), await w.person("Sola", Role.OwnerAdmin)];
  people = { ngozi, ugo, ada, bayo, tayo, sola };
  const buyer = (name: string, on: string, rep?: Types.ObjectId, source = BuyerSource.Referral) => w.buyer({ name, source, rep, on });

  // Ngozi reached and qualified this one before passing it on.
  const added = await buyer("Added", "2026-06-02 09:00", ngozi);
  await w.call(added, ngozi, "2026-06-02 09:30");
  await w.stage(added, BuyerStage.Qualified, "2026-06-02 09:40");
  await w.assign(added, ada, "2026-06-02 10:00");
  await buyer("Kept", "2026-06-03 09:00", ngozi);
  const passed = await buyer("Passed", "2026-06-04 09:00", ngozi);
  await w.assign(passed, ada, "2026-06-05 09:00");
  await w.assign(passed, bayo, "2026-06-06 09:00");
  const nobodys = await buyer("Nobodys", "2026-06-07 09:00");
  await w.assign(nobodys, ngozi, "2026-06-08 09:00");
  await w.assign(nobodys, bayo, "2026-06-09 09:00");
  await buyer("Waiting", "2026-06-10 09:00");
  const admins = await buyer("Admins", "2026-06-11 09:00", ngozi);
  await w.assign(admins, ugo, "2026-06-12 09:00");
  const wasRep = await buyer("WasRep", "2026-06-12 10:00", tayo);
  const wasOwner = await buyer("WasOwner", "2026-06-13 09:00", sola);
  const walkIn = await buyer("WalkIn", "2026-06-14 09:00", ngozi, BuyerSource.WalkIn);
  await w.assign(walkIn, ada, "2026-06-15 09:00");
  await w.changeRole(tayo, Role.OwnerAdmin, "2026-06-20 09:00");
  await w.changeRole(sola, Role.SalesRep, "2026-06-20 09:10");
  await w.assign(wasRep, ada, "2026-06-21 09:00");
  await w.assign(wasOwner, ada, "2026-06-22 09:00");
  const late = await buyer("Late", "2026-06-28 09:00", ngozi);
  await w.assign(late, bayo, "2026-07-03 09:00");
  realTime();
  company = await companyOf(w.organizationId);
}, 120_000);
afterAll(realTime);

const ENQUIRIES = { ngozi: 2, ugo: 0, ada: 4, bayo: 2, tayo: 1, sola: 0 };
const NAMES = Object.keys(ENQUIRIES) as (keyof typeof ENQUIRIES)[];
const sales = (range: { from: string; to: string }, userId?: string) => w.inOrg(() => metricsService.sales(ownerOf(w), company, { ...range, userId }, now));
const list = (metric: MetricKey, userId?: string) => w.inOrg(() => metricsService.rows(ownerOf(w), company, { ...JUNE, userId, metric, page: 1 }, now));
const namesIn = (rows: { buyer?: { name: string } }[]) => rows.map((row) => row.buyer?.name).sort();

it("the Reps table: each enquiry is the first sales rep's, and the columns add up to everyone's", async () => {
  const table = await w.inOrg(() => metricsService.reps(company, JUNE, now));
  const row = (who: keyof typeof ENQUIRIES) => table.people.find((person) => person.id === String(people[who]));
  expect(Object.fromEntries(NAMES.map((who) => [who, row(who)?.enquiries ?? 0]))).toEqual(ENQUIRIES);
  expect(table.noRep?.enquiries).toBe(1);
  expect(table.everyone.enquiries).toBe(10);
  for (const key of ["enquiries", "qualified", "booked", "completed", "purchases", "valueMinor", "timed", "collectedMinor", "outstandingMinor", "overdueMinor"] as const) {
    expect([...table.people, table.noRep!].reduce((sum, person) => sum + person[key], 0), key).toBe(table.everyone[key]);
  }
});

it.each([
  ["an Owner adds a buyer and passes them to a rep", "Added", "ada"],
  ["an Owner adds a buyer and keeps them", "Kept", "ngozi"],
  ["Owner to rep A to rep B: rep A's", "Passed", "ada"],
  ["no one, then an Owner, then a rep", "Nobodys", "bayo"],
  ["never given to a rep: the first of two Owners", "Admins", "ngozi"],
  ["a rep then, an Owner since: still theirs", "WasRep", "tayo"],
  ["an Owner then, a rep since: the first who was a rep when given the buyer", "WasOwner", "ada"],
  ["passed on in a later month", "Late", "bayo"],
] as const)("%s", async (_name, buyer, who) => {
  for (const other of NAMES) expect(namesIn((await list(MetricKey.Enquiries, String(people[other]))).rows).includes(buyer), other).toBe(other === who);
});

it("each person's page, its list, its rates and its chart say the same number", async () => {
  for (const who of NAMES) {
    const id = String(people[who]);
    const page = await sales(JUNE, id);
    expect(page.figures.enquiries?.value, who).toBe(ENQUIRIES[who]);
    expect((await list(MetricKey.Enquiries, id)).count, who).toBe(ENQUIRIES[who]);
    expect(page.rates.map((rate) => rate.of), who).toEqual(page.rates.map(() => ENQUIRIES[who]));
    expect(page.months.find((month) => month.from === JUNE.from)?.value, who).toBe(ENQUIRIES[who]);
  }
  expect((await list(MetricKey.Enquiries, "none")).rows.map((row) => row.buyer?.name)).toEqual(["Waiting"]);
});

it("the enquiry stays in its own month, and the company's totals don't change", async () => {
  expect((await sales(JUNE)).figures.enquiries?.value).toBe(10);
  expect((await sales(JULY)).figures.enquiries?.value).toBe(0);
  expect((await sales(JULY, String(people.bayo))).figures.enquiries?.value).toBe(0);
});

it("a rep's own page, dashboard card and list agree, and a buyer they no longer have isn't named", async () => {
  const ada = repUser(people.ada);
  const own = await w.inOrg(() => metricsService.sales(ada, company, JUNE, now));
  expect(own.figures.enquiries?.value).toBe(4);
  expect(await w.inOrg(() => metricsService.enquiredThisMonth(ada, company, new Date("2026-06-30T11:00:00.000Z")))).toBe(4);
  const { rows, count } = await w.inOrg(() => metricsService.rows(ada, company, { ...JUNE, metric: MetricKey.Enquiries, page: 1 }, now));
  expect(count).toBe(4);
  // "Passed" is Bayo's now: counted, and says nothing.
  expect(rows.filter((row) => row.isAnotherRep)).toEqual([{ isAnotherRep: true }]);
  expect(namesIn(rows.filter((row) => row.buyer))).toEqual(["Added", "WalkIn", "WasOwner"]);
  expect(JSON.stringify(rows)).not.toContain("Passed");
});

it("only the enquiry's credit follows this rule: qualified and first contact stay with who had the buyer then", async () => {
  const [ngozi, ada] = [await sales(JUNE, String(people.ngozi)), await sales(JUNE, String(people.ada))];
  expect([ngozi.figures.qualified?.value, ada.figures.qualified?.value]).toEqual([1, 0]);
  expect([ngozi.firstContact.average.value, ada.firstContact.average.value]).toEqual([30, null]);
  // Met at once, by Ngozi: part of first contact, so hers.
  expect(namesIn((await list(MetricKey.NotTimed, String(people.ngozi))).rows)).toEqual(["WalkIn"]);
  expect((await list(MetricKey.NotTimed, String(people.ada))).count).toBe(0);
});
