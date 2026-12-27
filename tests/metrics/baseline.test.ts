import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Types } from "mongoose";
import { naira, realTime } from "../helpers/ledger";
import { AuditEvent } from "../../src/auditEvent/entity";
import { AuditAction } from "../../src/auditEvent/enum";
import { BuyerSource } from "../../src/buyer/enum";
import { MetricBaseline } from "../../src/metricBaseline/entity";
import { BaselineField } from "../../src/metricBaseline/enum";
import { metricBaselineService } from "../../src/metricBaseline/service";
import { ComparisonBasis, MetricKey } from "../../src/metrics/enum";
import { metricsService } from "../../src/metrics/service";
import { MessagePurpose } from "../../src/timeline/enum";
import { buildDataset, Dataset, World } from "./dataset";
import { AUGUST, JUNE, JUNE_AGAINST_MAY, MAY_BASELINE, NOW } from "./expected";
import { companyOf, ownerOf, repUser } from "./helpers";

// 16 §9 and §13.7: May 2026 typed by hand, and June read against it.
const now = new Date(NOW);
const MAY = "2026-05";
let data: Dataset;
let company: Awaited<ReturnType<typeof companyOf>>;
let owner: ReturnType<typeof ownerOf>;
beforeAll(async () => {
  data = await buildDataset();
  company = await companyOf(data.world.organizationId);
  owner = ownerOf(data.world);
}, 120_000);
afterAll(realTime);

const inOrg = <T>(fn: () => PromiseLike<T>) => data.world.inOrg(fn);
const save = (metrics: Record<string, number | null>, version: number, userId?: string, month = MAY, at = now) => inOrg(() => metricBaselineService.save(company, owner._id, month, { metrics, version, userId }, at));
const sales = (range: { from?: string; to?: string }, userId?: string, at = now) => inOrg(() => metricsService.sales(owner, company, { from: range.from, to: range.to, userId }, at));
const money = (range: { from?: string; to?: string }, userId?: string, at = now) => inOrg(() => metricsService.collections(owner, company, { from: range.from, to: range.to, userId }, at));

describe("June against a typed May, by hand", () => {
  beforeAll(async () => {
    await save(MAY_BASELINE, 0);
  });

  it("the four that were typed", async () => {
    const [s, m] = [await sales(JUNE), await money(JUNE)];
    expect(s.period.comparison).toMatchObject({ basis: ComparisonBasis.Baseline, baselineMonth: MAY });
    expect(s.figures.enquiries).toEqual({ value: 3, earlier: 5, difference: JUNE_AGAINST_MAY.enquiries });
    expect(s.figures.qualified).toEqual({ value: 2, earlier: 2, difference: JUNE_AGAINST_MAY.qualified });
    expect(s.firstContact.average).toEqual({ value: 320, earlier: 600, difference: JUNE_AGAINST_MAY.firstContact });
    expect(m.figures.collected).toEqual({ value: naira(5_000_000), earlier: naira(4_000_000), difference: naira(JUNE_AGAINST_MAY.collected) });
  });

  it("nothing beside the ones left empty: not known is never 0", async () => {
    const [s, m] = [await sales(JUNE), await money(JUNE)];
    for (const key of [MetricKey.InspectionsBooked, MetricKey.InspectionsCompleted, MetricKey.Purchases, MetricKey.SalesValue]) expect(Object.keys(s.figures[key]!), key).toEqual(["value"]);
    for (const key of [MetricKey.Outstanding, MetricKey.Overdue, MetricKey.PaidAfterReminder, MetricKey.Refunded]) expect(Object.keys(m.figures[key]!), key).toEqual(["value"]);
    expect(s.now.typedFollowUps).toBeUndefined();
    expect(s.firstContact.median).toEqual({ value: 240 });
  });

  it("a month Estapath measured isn't touched by what was typed", async () => {
    const august = await sales(AUGUST);
    expect(august.period.comparison.basis).toBe(ComparisonBasis.Measured);
    expect(august.period.comparison.baselineMonth).toBeUndefined();
  });

  it("a rep's figures aren't compared with the whole company's, nor 'no rep' with anybody's", async () => {
    for (const userId of [String(data.users.ada), "none"]) expect((await sales(JUNE, userId)).period.comparison.basis, userId).toBe(ComparisonBasis.None);
    const hers = await inOrg(() => metricsService.sales(repUser(data.users.ada), company, JUNE, now));
    expect(hers.period.comparison.basis).toBe(ComparisonBasis.None);
    expect(hers.figures.enquiries).toEqual({ value: 1 });
  });

  it("one typed for a rep is that rep's, on the Owner's page and on their own", async () => {
    await save({ enquiries: 4 }, 0, String(data.users.ada));
    for (const read of [sales(JUNE, String(data.users.ada)), inOrg(() => metricsService.sales(repUser(data.users.ada), company, JUNE, now))]) expect((await read).figures.enquiries).toEqual({ value: 1, earlier: 4, difference: -3 });
    expect((await sales(JUNE)).figures.enquiries).toMatchObject({ earlier: 5 });
    expect((await sales(JUNE, String(data.users.bayo))).period.comparison.basis).toBe(ComparisonBasis.None);
  });
});

describe("saving", () => {
  let member: string;
  beforeAll(async () => {
    member = String(data.users.bayo);
  });

  it("a real 0 is kept; an empty field isn't; emptying one makes it unknown again", async () => {
    expect((await save({ enquiries: 0, qualified: null }, 0, member)).metrics).toEqual({ enquiries: 0 });
    expect((await sales(JUNE, member)).figures.enquiries).toEqual({ value: 1, earlier: 0, difference: 1 });
    expect(await save({ enquiries: null, purchases: 2 }, 1, member)).toMatchObject({ metrics: { purchases: 2 }, version: 2 });
    expect((await sales(JUNE, member)).figures.enquiries).toEqual({ value: 1 });
    expect((await save({}, 2, member)).metrics).toEqual({});
    expect((await sales(JUNE, member)).period.comparison.basis).toBe(ComparisonBasis.None);
  });

  it("the activity log has the old and the new", async () => {
    const events = await inOrg(() => AuditEvent.find({ action: AuditAction.MetricBaselineSaved, "details.userId": member }).sort({ _id: 1 }).lean());
    expect(events.map((event) => [event.details?.from, event.details?.to])).toEqual([[null, { enquiries: 0 }], [{ enquiries: 0 }, { purchases: 2 }], [{ purchases: 2 }, null]]);
    expect(events[0].details).toMatchObject({ month: MAY, currency: "NGN" });
  });

  it("two people at once: one saves, the other is told, and nothing is lost", async () => {
    const first = await Promise.allSettled([save({ enquiries: 1 }, 0, member, "2026-04"), save({ enquiries: 2 }, 0, member, "2026-04")]);
    expect(first.map((result) => result.status).sort()).toEqual(["fulfilled", "rejected"]);
    const again = await Promise.allSettled([save({ enquiries: 3 }, 1, member, "2026-04"), save({ enquiries: 4 }, 1, member, "2026-04")]);
    expect(again.map((result) => result.status).sort()).toEqual(["fulfilled", "rejected"]);
    for (const result of [...first, ...again]) if (result.status === "rejected") expect(result.reason).toMatchObject({ status: 409, message: expect.stringContaining("Someone else") });
    const rows = await inOrg(() => MetricBaseline.find({ month: "2026-04" }).lean());
    expect(rows).toHaveLength(1);
    expect(rows[0].version).toBe(2);
    expect(await inOrg(() => AuditEvent.countDocuments({ action: AuditAction.MetricBaselineSaved, "details.month": "2026-04" }))).toBe(2);
  });

  it("not a month Estapath measured, one that hasn't finished, or one too long ago", async () => {
    await expect(save({ enquiries: 1 }, 0, undefined, "2026-06")).rejects.toMatchObject({ status: 400, message: "Estapath already has June 2026." });
    for (const month of ["2026-08", "2026-12"]) await expect(save({ enquiries: 1 }, 0, undefined, month), month).rejects.toMatchObject({ status: 400, message: "Choose a month that has finished." });
    await expect(save({ enquiries: 1 }, 0, undefined, "1999-12")).rejects.toMatchObject({ status: 400 });
    await expect(save({ enquiries: 1 }, 0, String(new Types.ObjectId()))).rejects.toMatchObject({ status: 404 });
  });

  it.each([
    ["here since the middle of May: May wasn't measured", "2026-05-28T08:00:00Z", NOW, MAY],
    ["here since the first day: that month was", "2026-05-01T08:00:00Z", NOW, "2026-04"],
    ["the first day in Lagos, still April in UTC", "2026-04-30T23:30:00Z", NOW, "2026-04"],
    ["here since this month", "2026-08-10T08:00:00Z", NOW, "2026-07"],
    ["a new year", "2026-01-10T08:00:00Z", "2026-01-20T08:00:00Z", "2025-12"],
  ])("the latest month that may be typed: %s", async (_name, createdAt, at, month) => {
    expect((await inOrg(() => metricBaselineService.list({ ...company, createdAt: new Date(createdAt) }, undefined, new Date(at)))).lastMonth).toBe(month);
  });

  it("is never deleted", async () => {
    await expect(inOrg(() => MetricBaseline.deleteMany({}))).rejects.toThrow();
  });
});

// The company began on 5 July; June is typed, and only part of July is over.
describe("part of a month against a whole typed one (16 §9.4)", () => {
  let w: World;
  let org: typeof company;
  const at = new Date("2026-07-20T11:00:00.000Z");
  beforeAll(async () => {
    w = await World.create("QA Typed Homes", "2026-07-05 09:00");
    const rep = await w.person("Ife");
    const buyer = await w.buyer({ name: "Typed", source: BuyerSource.Referral, rep, on: "2026-07-06 09:00" });
    await w.call(buyer, rep, "2026-07-06 10:00");
    const sale = await w.sale({ buyer, on: "2026-07-07 09:00", saleDate: "2026-07-07", price: 2_000_000, deposit: 1_000_000, instalments: 1, firstDue: "2026-12-01" });
    await w.message(buyer, rep, "2026-07-18 10:00", MessagePurpose.InstalmentOverdue, sale);
    // 1,000,000 overdue, all of it covered by a payment being checked.
    await w.pay(buyer, sale, "2026-07-19 10:00", "2026-07-19", 1_000_000, false);
    realTime();
    org = await companyOf(w.organizationId);
    const everything = Object.fromEntries(Object.values(BaselineField).map((field) => [field, field.endsWith("Minor") ? naira(3_000_000) : 24]));
    await w.inOrg(() => metricBaselineService.save(org, w.actor._id, "2026-06", { version: 0, metrics: everything }, at));
  }, 60_000);

  it("counts, money and standing figures are shown beside it, not compared; the average is", async () => {
    const s = await w.inOrg(() => metricsService.sales(ownerOf(w), org, {}, at));
    const m = await w.inOrg(() => metricsService.collections(ownerOf(w), org, {}, at));
    expect(s.period.comparison).toMatchObject({ basis: ComparisonBasis.Baseline, baselineMonth: "2026-06" });
    expect(s.figures.enquiries).toEqual({ value: 1, wholeMonth: 24 });
    expect(m.figures.collected).toEqual({ value: 0, wholeMonth: naira(3_000_000) });
    expect(m.figures.outstanding).toEqual({ value: naira(2_000_000), wholeMonth: naira(3_000_000) });
    expect(m.figures.overdue).toEqual({ value: 0, wholeMonth: naira(3_000_000) });
    expect(s.firstContact.average).toEqual({ value: 60, earlier: 24, difference: 36 });
    expect(s.now).toMatchObject({ overdueFollowUps: 0, typedFollowUps: 24 });
  });

  it("the month over, all of them are compared, but answers to reminders only when their 14 days are over", async () => {
    const JULY = { from: "2026-07-01", to: "2026-07-31" };
    // On the 31st itself: the payment still covers what is overdue, and the comparison counts it.
    const last = await w.inOrg(() => metricsService.collections(ownerOf(w), org, JULY, new Date("2026-07-31T11:00:00.000Z")));
    expect(last.figures.overdue).toEqual({ value: 0, earlier: naira(3_000_000), difference: naira(-2_000_000) });
    expect(last.figures.paid_after_reminder).toEqual({ value: 0 });
    expect(last.reminders).toEqual({ stillOpen: 1, isCompared: false });
    const later = await w.inOrg(() => metricsService.collections(ownerOf(w), org, JULY, new Date("2026-08-02T11:00:00.000Z")));
    expect(later.figures.paid_after_reminder).toEqual({ value: 0, earlier: 24, difference: -24 });
  });

  it("dates that aren't about one month aren't compared with one", async () => {
    const s = await w.inOrg(() => metricsService.sales(ownerOf(w), org, { from: "2026-07-05", to: "2026-07-12" }, at));
    expect(s.period.comparison.basis).toBe(ComparisonBasis.None);
    expect(s.period.comparison.baselineMonth).toBeUndefined();
    expect(s.figures.enquiries).toEqual({ value: 1 });
  });

  it("the form isn't offered money typed in another currency, so it can't be saved again as this one", async () => {
    const read = await w.inOrg(() => metricBaselineService.list({ ...org, currency: "GHS" }, undefined, at));
    const june = read.baselines.find((row) => row.month === "2026-06")!;
    expect(Object.keys(june.metrics).some((field) => field.endsWith("Minor"))).toBe(false);
    expect(june.metrics.enquiries).toBeDefined();
  });

  it("money typed in another currency isn't known in this one; the counts still are", async () => {
    const metrics = await w.inOrg(() => metricBaselineService.forMonth({ ...org, currency: "GHS" }, null, "2026-06"));
    expect(metrics).toMatchObject({ enquiries: 24 });
    expect(Object.keys(metrics!).filter((field) => field.endsWith("Minor"))).toEqual([]);
  });
});
