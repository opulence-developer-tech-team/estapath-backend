import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { naira, realTime } from "../helpers/ledger";
import { BuyerSource } from "../../src/buyer/enum";
import { BuyerAttribution } from "../../src/buyerAttribution/entity";
import { AttributionPlatform, CapturedVia } from "../../src/buyerAttribution/enum";
import { buyerAttributionService } from "../../src/buyerAttribution/service";
import { Campaign } from "../../src/campaign/entity";
import { CampaignPlatform } from "../../src/campaign/enum";
import { InspectionStatus } from "../../src/inspection/enum";
import { metricsService } from "../../src/metrics/service";
import { transactionUtil } from "../../src/utils/transaction";
import { buildDataset, Dataset, World } from "./dataset";
import { CAMPAIGNS, ENQUIRIES_BY_SOURCE, NOW, VALUE_BY_SOURCE, Who } from "./expected";
import { companyOf, ownerOf } from "./helpers";

// 16 §7 and §13.7: sources, campaigns and cost, by hand.
const now = new Date(NOW);
let data: Dataset;
let company: Awaited<ReturnType<typeof companyOf>>;
beforeAll(async () => {
  data = await buildDataset();
  company = await companyOf(data.world.organizationId);
}, 120_000);
afterAll(realTime);

const read = (range: { from: string; to: string }) => data.world.inOrg(() => metricsService.sources(company, { from: range.from, to: range.to }, now));
const KEYS = ["enquiries", "qualified", "completed", "purchases", "valueMinor", "collectedMinor"] as const;
const only = (rows: { source: BuyerSource; enquiries: number; valueMinor: number }[], key: "enquiries" | "valueMinor") => Object.fromEntries(rows.filter((row) => row[key]).map((row) => [row.source, row[key]]));

it.each(ENQUIRIES_BY_SOURCE)("enquiries by source, $from", async (range, hand) => {
  expect(only((await read(range)).sources, "enquiries")).toEqual(hand);
});

it.each(VALUE_BY_SOURCE)("sales value by source, $from", async (range, hand) => {
  expect(only((await read(range)).sources, "valueMinor")).toEqual(Object.fromEntries(Object.entries(hand).map(([source, value]) => [source, naira(value)])));
});

it.each(ENQUIRIES_BY_SOURCE)("sources and campaigns each add up to the company's, $from", async (range) => {
  const { everything, sources, campaigns, noCampaign } = await read(range);
  const company_ = range.expected[Who.Company];
  expect(everything).toEqual({ enquiries: company_.enquiries, qualified: company_.qualified, completed: company_.completed, purchases: company_.purchases, valueMinor: naira(company_.value), collectedMinor: naira(company_.collected) });
  for (const key of KEYS) {
    expect(sources.reduce((sum, row) => sum + row[key], 0), key).toBe(everything[key]);
    expect([...campaigns, noCampaign].reduce((sum, row) => sum + row[key], 0), key).toBe(everything[key]);
  }
  // Always there, and an import never has an enquiry.
  expect(sources.some((row) => row.source === BuyerSource.Other)).toBe(true);
  expect(sources.find((row) => row.source === BuyerSource.Import)?.enquiries ?? 0).toBe(0);
});

it("what each campaign cost since it began, whatever the dates", async () => {
  for (const [range] of ENQUIRIES_BY_SOURCE) {
    const { costs } = await read(range);
    expect(costs.map((cost) => cost.name)).toEqual(Object.keys(CAMPAIGNS).sort());
    for (const cost of costs) {
      const hand = CAMPAIGNS[cost.name as keyof typeof CAMPAIGNS];
      expect(cost, cost.name).toMatchObject({ spentMinor: naira(hand.spent), enquiries: hand.enquiries, completed: hand.completed, sales: hand.sales });
      expect([cost.perEnquiryMinor, cost.perInspectionMinor, cost.perSaleMinor]).toEqual([hand.perEnquiry, hand.perInspection, hand.perSale].map((value) => (value === null ? undefined : naira(value))));
    }
  }
});

describe("the rules, one case each (16 §7.1, §7.2)", () => {
  let w: World;
  let result: Awaited<ReturnType<typeof metricsService.sources>>;
  beforeAll(async () => {
    w = await World.create("QA Sources Homes", "2026-05-28 09:00");
    const [first, second, gone, free] = [
      await w.campaign("First", CampaignPlatform.TikTok, "FST01", 100_000),
      await w.campaign("Second", CampaignPlatform.Snapchat, "SEC01", 50_000),
      await w.campaign("Gone", CampaignPlatform.Facebook, "GON01", 90_000),
      await w.campaign("Unspent", CampaignPlatform.X, "UNS01", 0),
    ];
    await w.inOrg(() => Campaign.updateOne({ _id: free._id }, { $unset: { adSpendMinor: 1 } }));
    const on = "2026-06-10 10:00";
    const touch = (campaign: typeof first, platform: AttributionPlatform, buyerId: Awaited<ReturnType<World["buyer"]>>) =>
      w.inOrg(() => transactionUtil.run((session) => buyerAttributionService.record({ buyerId, platform, capturedVia: CapturedVia.Manual, campaignId: campaign._id }, session)));
    // Two adverts: the first one brought them.
    const twice = await w.buyer({ name: "Twice", source: BuyerSource.TikTok, campaign: { _id: first._id, platform: AttributionPlatform.TikTok }, on });
    await touch(second, AttributionPlatform.Snapchat, twice);
    // The source typed says Facebook; the first touch says TikTok.
    await w.buyer({ name: "Typed otherwise", source: BuyerSource.Facebook, campaign: { _id: first._id, platform: AttributionPlatform.TikTok }, on });
    const third = await w.buyer({ name: "Third", source: BuyerSource.TikTok, campaign: { _id: first._id, platform: AttributionPlatform.TikTok }, on });
    // From a file, then an advert: still from the file.
    const imported = await w.buyer({ name: "From a file", source: BuyerSource.Import, on }, true);
    await touch(second, AttributionPlatform.Snapchat, imported);
    await w.buyer({ name: "Came by Gone", source: BuyerSource.Facebook, campaign: { _id: gone._id, platform: AttributionPlatform.Facebook }, on });
    await w.buyer({ name: "Came by Unspent", source: BuyerSource.X, campaign: { _id: free._id, platform: AttributionPlatform.X }, on });
    const removed = await w.buyer({ name: "Removed", source: BuyerSource.TikTok, campaign: { _id: first._id, platform: AttributionPlatform.TikTok }, on });
    await w.remove(removed, "2026-06-11 10:00");
    // An offline touch: the typed source says which kind.
    const walked = await w.buyer({ name: "Walked", source: BuyerSource.Realtor, on });
    await w.inOrg(() => BuyerAttribution.create({ buyerId: walked, platform: AttributionPlatform.Offline, capturedVia: CapturedVia.Manual, touchedAt: new Date(), isFirstTouch: true }));
    // Two sales, one cancelled; one visit made and one missed.
    for (const [buyer, cancelled] of [[twice, false], [third, true]] as const) {
      const sale = await w.sale({ buyer, on: "2026-06-12 10:00", saleDate: "2026-06-12", price: 2_000_000, deposit: 1_000_000, instalments: 1, firstDue: "2026-09-01" });
      if (cancelled) await w.cancel(sale, "2026-06-13 10:00");
    }
    const rep = await w.person("Ife");
    for (const [buyer, status] of [[twice, InspectionStatus.Completed], [third, InspectionStatus.NoShow]] as const) await w.visit(await w.book(buyer, rep, "2026-06-14 10:00", "2026-06-15 10:00"), status, "2026-06-15 12:00");
    await w.inOrg(async () => (await Campaign.findById(gone._id))!.softDelete(w.actor._id));
    realTime();
    const org = await companyOf(w.organizationId);
    result = await w.inOrg(() => metricsService.sources(org, { from: "2026-06-01", to: "2026-06-30" }, now));
  }, 60_000);
  const cost = (name: string) => result.costs.find((row) => row.name === name);

  it("the first touch decides, over a later one and over the source typed", () => {
    expect(only(result.sources, "enquiries")).toEqual({ tiktok: 3, facebook: 1, x: 1, realtor: 1 });
    expect(result.campaigns.map((row) => [row.name, row.enquiries, row.isRemoved])).toEqual([["First", 3, undefined], ["Gone", 1, true], ["Unspent", 1, undefined]]);
    expect(cost("Second")).toMatchObject({ enquiries: 0 });
  });

  it("divides to the nearest naira, leaves out cancelled sales, missed visits and removed buyers", () => {
    // 100,000 / 3 = 33,333.33…
    expect(cost("First")).toMatchObject({ enquiries: 3, completed: 1, sales: 1, perEnquiryMinor: naira(33_333), perInspectionMinor: naira(100_000), perSaleMinor: naira(100_000) });
  });

  it("nobody came: no cost at all, never zero; no spend typed: no cost either", () => {
    for (const [name, spent] of [["Second", naira(50_000)], ["Unspent", undefined]] as const) {
      const { spentMinor, perEnquiryMinor, perInspectionMinor, perSaleMinor } = cost(name)!;
      expect([spentMinor, perEnquiryMinor, perInspectionMinor, perSaleMinor], name).toEqual([spent, undefined, undefined, undefined]);
    }
  });

  it("spend typed in another currency is an error, never a wrong cost", async () => {
    const org = await companyOf(w.organizationId);
    await w.inOrg(() => expect(metricsService.sources({ ...org, currency: "USD" }, { from: "2026-05-29", to: "2026-05-30" }, now)).rejects.toThrow("another currency"));
  });
});

it("nobody else's: the other company's campaigns and buyers never appear", async () => {
  const org = await companyOf(data.other.organizationId);
  const theirs = await data.other.inOrg(() => metricsService.sources(org, { from: "2026-06-01", to: "2026-06-30" }, now));
  expect(theirs.costs).toEqual([]);
  expect(theirs.everything.enquiries).toBe(2);
  expect(ownerOf(data.other)._id).not.toEqual(ownerOf(data.world)._id);
});
