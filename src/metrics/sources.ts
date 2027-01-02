import { Types } from "mongoose";
import { Buyer } from "../buyer/entity";
import { BuyerSource } from "../buyer/enum";
import { BuyerAttribution } from "../buyerAttribution/entity";
import { AttributionPlatform } from "../buyerAttribution/enum";
import { Campaign } from "../campaign/entity";
import { CampaignPlatform } from "../campaign/enum";
import { Inspection } from "../inspection/entity";
import { InspectionStatus } from "../inspection/enum";
import { Sale } from "../sale/entity";
import { METRIC_LIMITS } from "./constants";
import { MetricKey } from "./enum";
import { factsIn, size, total } from "./figures";
import { ICampaignCost, IFact, IRange, ISourceFigures, ISourcesMetrics } from "./interface";
import { isImported } from "./story";

// What each source and campaign brought, and what a campaign's leads cost
// (16 §7.1, §7.2).

export const SOURCE_SALES_FACTS: readonly MetricKey[] = [MetricKey.Enquiries, MetricKey.Qualified, MetricKey.InspectionsCompleted, MetricKey.Purchases];

interface ICampaignRow {
  _id: Types.ObjectId;
  name: string;
  platform: CampaignPlatform;
  adSpendMinor?: number;
  currency: string;
  isDeleted: boolean;
}

interface IBuyerRow {
  _id: Types.ObjectId;
  source: BuyerSource;
  importBatchId?: Types.ObjectId;
  isDeleted?: boolean;
}

interface IOrigin {
  source: BuyerSource;
  campaignId?: string;
}

const UNKNOWN: IOrigin = { source: BuyerSource.Other };

// The first touch decides, then the source typed. A buyer from an imported
// file came from the file, whatever they clicked on since.
const originOf = (buyer: IBuyerRow, touch?: { platform: AttributionPlatform; campaignId?: Types.ObjectId }): IOrigin => {
  if (isImported(buyer)) return { source: BuyerSource.Import };
  if (!touch) return { source: buyer.source };
  // An offline touch is a referral, a realtor or a walk-in: the source says which.
  const source = touch.platform === AttributionPlatform.Offline ? buyer.source : Object.values(BuyerSource).find((value) => String(value) === String(touch.platform)) ?? buyer.source;
  return { source, ...(touch.campaignId && { campaignId: String(touch.campaignId) }) };
};

const figuresOf = (facts: IFact[], range: IRange): ISourceFigures => {
  const count = (key: MetricKey) => size(factsIn(facts, key, range));
  return {
    enquiries: count(MetricKey.Enquiries),
    qualified: count(MetricKey.Qualified),
    completed: count(MetricKey.InspectionsCompleted),
    purchases: count(MetricKey.Purchases),
    valueMinor: total(factsIn(facts, MetricKey.Purchases, range)),
    collectedMinor: total(factsIn(facts, MetricKey.Collected, range)),
  };
};

const addTo = (groups: Map<string, IFact[]>, key: string, fact: IFact) => {
  const group = groups.get(key);
  if (group) group.push(fact);
  else groups.set(key, [fact]);
};

// To the nearest naira; nothing at all when there is nobody to divide by.
const share = (spentMinor: number | undefined, count: number) => (spentMinor === undefined || count === 0 ? undefined : Math.round(spentMinor / count / 100) * 100);

// `known`: the buyers read with the facts; only the others are read here.
export const sourcesSummary = async (facts: IFact[], known: ReadonlyMap<string, IBuyerRow>, range: IRange, currency: string): Promise<Omit<ISourcesMetrics, "period" | "currency">> => {
  // Removed campaigns too: what they brought still adds up.
  const campaigns = await Campaign.find().setOptions({ withDeleted: true }).select("name platform adSpendMinor currency isDeleted").lean<ICampaignRow[]>();
  const spending = campaigns.filter((campaign) => campaign.adSpendMinor !== undefined);
  // One currency (16 §6.6): an error, never a wrong cost.
  if (spending.some((campaign) => campaign.currency !== currency)) throw new Error("A campaign's ad spend is in another currency than the organisation's.");
  const buyerIds = [...new Map(facts.flatMap((fact) => (fact.buyerId ? [[String(fact.buyerId), fact.buyerId] as const] : []))).values()];

  const touches = await BuyerAttribution.find({ isFirstTouch: true, $or: [{ buyerId: { $in: buyerIds } }, { campaignId: { $in: campaigns.map((campaign) => campaign._id) } }] })
    .select("buyerId platform campaignId")
    .batchSize(METRIC_LIMITS.readAtOnce)
    .lean<{ buyerId: Types.ObjectId; platform: AttributionPlatform; campaignId?: Types.ObjectId }[]>();
  const touchOf = new Map(touches.map((touch) => [String(touch.buyerId), touch]));
  const wanted = new Map([...buyerIds, ...touches.map((touch) => touch.buyerId)].map((id) => [String(id), id]));
  const unread = [...wanted].filter(([key]) => !known.has(key)).map(([, id]) => id);
  const read = unread.length ? await Buyer.find({ _id: { $in: unread } }).setOptions({ withDeleted: true }).select("source importBatchId isDeleted").batchSize(METRIC_LIMITS.readAtOnce).lean<IBuyerRow[]>() : [];
  const buyers = [...[...wanted.keys()].flatMap((key) => known.get(key) ?? []), ...read];
  const origins = new Map(buyers.map((buyer) => [String(buyer._id), originOf(buyer, touchOf.get(String(buyer._id)))]));
  const origin = (id?: Types.ObjectId) => (id && origins.get(String(id))) || UNKNOWN;

  // Since each campaign began: every enquiry it brought, and what became of them.
  const enquirers = buyers.filter((buyer) => !buyer.isDeleted && origin(buyer._id).campaignId);
  const enquirerIds = enquirers.map((buyer) => buyer._id);
  const [visits, sales] = enquirerIds.length
    ? await Promise.all([
        Inspection.find({ buyerId: { $in: enquirerIds }, status: InspectionStatus.Completed }).select("buyerId").lean<{ buyerId: Types.ObjectId }[]>(),
        Sale.find({ buyerId: { $in: enquirerIds }, cancelledAt: { $exists: false } }).select("buyerId").lean<{ buyerId: Types.ObjectId }[]>(),
      ])
    : [[], []];
  const countBy = (ids: Types.ObjectId[]) => {
    const counts = new Map<string, number>();
    for (const id of ids) counts.set(origin(id).campaignId!, (counts.get(origin(id).campaignId!) ?? 0) + 1);
    return counts;
  };
  const [enquired, completed, sold] = [countBy(enquirerIds), countBy(visits.map((visit) => visit.buyerId)), countBy(sales.map((sale) => sale.buyerId))];

  const about = (campaign: ICampaignRow) => ({ id: String(campaign._id), name: campaign.name, platform: campaign.platform, ...(campaign.isDeleted && { isRemoved: true as const }) });
  const byName = [...campaigns].sort((a, b) => a.name.localeCompare(b.name) || String(a._id).localeCompare(String(b._id)));
  const costs = byName.map((campaign): ICampaignCost => {
    const [enquiries, inspections, purchases] = [enquired, completed, sold].map((counts) => counts.get(String(campaign._id)) ?? 0);
    const spent = campaign.adSpendMinor;
    return { ...about(campaign), spentMinor: spent, enquiries, completed: inspections, sales: purchases, perEnquiryMinor: share(spent, enquiries), perInspectionMinor: share(spent, inspections), perSaleMinor: share(spent, purchases) };
  });

  const [bySource, byCampaign] = [new Map<string, IFact[]>(), new Map<string, IFact[]>()];
  for (const fact of facts) {
    const { source, campaignId } = origin(fact.buyerId);
    addTo(bySource, source, fact);
    addTo(byCampaign, campaignId ?? "", fact);
  }
  // "Other or not known" always has its row, so nobody has to wonder; it and
  // imports come last.
  const LAST = [BuyerSource.Other, BuyerSource.Import];
  const order = [...Object.values(BuyerSource).filter((source) => !LAST.includes(source)), ...LAST];
  return {
    everything: figuresOf(facts, range),
    sources: order.filter((source) => bySource.has(source) || source === BuyerSource.Other).map((source) => ({ source, ...figuresOf(bySource.get(source) ?? [], range) })),
    campaigns: byName.filter((campaign) => byCampaign.has(String(campaign._id))).map((campaign) => ({ ...about(campaign), ...figuresOf(byCampaign.get(String(campaign._id))!, range) })),
    noCampaign: figuresOf(byCampaign.get("") ?? [], range),
    costs: costs.filter((cost) => !cost.isRemoved || cost.enquiries > 0),
  };
};
