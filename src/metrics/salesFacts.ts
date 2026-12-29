import { Types } from "mongoose";
import { Buyer } from "../buyer/entity";
import { overdueFollowUpQuery } from "../buyer/followUp";
import { BuyerSource } from "../buyer/enum";
import { Inspection } from "../inspection/entity";
import { InspectionStatus } from "../inspection/enum";
import { Sale } from "../sale/entity";
import { TimelineEvent } from "../timeline/entity";
import { SystemEventType, TimelineKind } from "../timeline/enum";
import { QUALIFIED_ON } from "./constants";
import { MetricKey } from "./enum";
import { IFact, IMetricBuyer, IRange, WasRep } from "./interface";
import { inRange } from "./period";
import { readRoles } from "./roles";
import { enquiryRep, firstContact, firstHolder, firstQualified, isImported, Reached, readFirstContacts, readNotSent, readStories, repAt } from "./story";

export const BUYER_FIELDS = "enquiredAt source importBatchId assignedUserId isDeleted";

const ENQUIRY = [MetricKey.Enquiries];
const CONTACT = [MetricKey.FirstContact, MetricKey.NotYetContacted, MetricKey.NotTimed];
const VISITS = [MetricKey.InspectionsBooked, MetricKey.InspectionsCompleted, MetricKey.NoShows];
const SALES = [MetricKey.Purchases, MetricKey.SalesCancelled];

// Everything the Sales section counts from.
export const SALES_FACTS: readonly MetricKey[] = [...ENQUIRY, MetricKey.Qualified, ...VISITS, ...SALES, ...CONTACT, MetricKey.OverdueFollowUps];

interface IVisit {
  _id: Types.ObjectId;
  buyerId: Types.ObjectId;
  handledByUserId?: Types.ObjectId;
  status: InspectionStatus;
  scheduledAt: Date;
  createdAt: Date;
}

interface ISaleRow {
  _id: Types.ObjectId;
  buyerId: Types.ObjectId;
  assignedUserId?: Types.ObjectId;
  priceMinor: number;
  currency: string;
  saleDate: string;
  cancelledAt?: Date;
}

const during = (field: string, ranges: IRange[]) => ranges.map((range) => ({ [field]: { $gte: range.start, $lt: range.end } }));
const text = (id?: Types.ObjectId) => (id ? String(id) : undefined);

// Who enquired in these periods: never an imported buyer (Q36), whose file
// doesn't say when they did. One rule, for the figure and the dashboard's card.
export const enquiredIn = (ranges: IRange[]) => ({ $or: during("enquiredAt", ranges), importBatchId: { $exists: false }, source: { $ne: BuyerSource.Import } });

// The whole company's enquiries need nobody's name, so no buyer's story is read.
export const readCompanyEnquiries = async (ranges: IRange[]): Promise<IFact[]> =>
  (await Buyer.find(enquiredIn(ranges)).setOptions({ withRemoved: true }).select("enquiredAt").lean<Pick<IMetricBuyer, "_id" | "enquiredAt">[]>()).map((buyer) => ({ metric: MetricKey.Enquiries, id: buyer._id, buyerId: buyer._id, at: buyer.enquiredAt }));

/**
 * The facts behind the Sales section, for one or more periods at once, for
 * the whole organisation (the tenant plugin holds it to one). Only what is
 * `wanted` is read. Who may see which is decided by whoever asks: every fact
 * says whose it is, unless `isCompany`: then nobody asks.
 */
export const readSalesFacts = async (ranges: IRange[], wanted: readonly MetricKey[], context: { timeZone: string; now: Date; currency: string; isCompany?: boolean; roles?: Promise<WasRep> }): Promise<IFact[]> => {
  const wants = (metrics: readonly MetricKey[]) => metrics.some((metric) => wanted.includes(metric));
  const counts = (fact: IFact) => ranges.some((range) => inRange(fact, range));

  const [enquiries, reached, visits, sales, followUps, notSent, wasRep] = await Promise.all([
    wants([...ENQUIRY, ...CONTACT]) ? Buyer.find(enquiredIn(ranges)).setOptions({ withRemoved: true }).select(BUYER_FIELDS).lean<IMetricBuyer[]>() : [],
    // Buyers who came to Qualified, or past it, in these periods: whether it
    // was the first time is read from their whole story below.
    wants([MetricKey.Qualified])
      ? TimelineEvent.distinct("buyerId", {
          kind: TimelineKind.SystemEvent,
          $and: [
            { $or: during("occurredAt", ranges) },
            {
              $or: [
                { eventType: SystemEventType.StageChanged, "data.to": { $in: QUALIFIED_ON } },
                { eventType: SystemEventType.BuyerCreated, "data.stage": { $in: QUALIFIED_ON } },
              ],
            },
          ],
        })
      : [],
    wants(VISITS)
      ? Inspection.find({ $or: [...during("createdAt", ranges), ...during("scheduledAt", ranges).map((day) => ({ ...day, status: { $in: [InspectionStatus.Completed, InspectionStatus.NoShow] } }))] }).select("buyerId handledByUserId status scheduledAt createdAt").lean<IVisit[]>()
      : [],
    wants(SALES)
      ? Sale.find({ $or: [...ranges.map((range) => ({ saleDate: { $gte: range.from, $lte: range.to } })), ...during("cancelledAt", ranges)] })
          .select("buyerId assignedUserId priceMinor currency saleDate cancelledAt")
          .lean<ISaleRow[]>()
      : [],
    wants([MetricKey.OverdueFollowUps])
      ? Buyer.find(overdueFollowUpQuery(context.now, context.timeZone)).select("assignedUserId nextActionAt").lean<{ _id: Types.ObjectId; assignedUserId?: Types.ObjectId; nextActionAt: Date }[]>()
      : [],
    wants(CONTACT) ? readNotSent() : [],
    // Read once by a caller that reads more than one set of facts.
    wants(ENQUIRY) && !context.isCompany ? (context.roles ?? readRoles()) : undefined,
  ]);

  const known = new Map(enquiries.map((buyer) => [String(buyer._id), buyer]));
  const others = new Map([...reached, ...visits.map((visit) => visit.buyerId), ...sales.map((sale) => sale.buyerId)].filter((id) => !known.has(String(id))).map((id) => [String(id), id]));
  const enquirers = enquiries.map((buyer) => buyer._id);
  const timed = wants(CONTACT) ? enquirers : [];
  // Whose an enquiry or a visit was is in the buyer's story; a visit with
  // somebody named on it doesn't need it.
  const whose = context.isCompany ? timed : [...enquirers, ...visits.filter((visit) => !visit.handledByUserId).map((visit) => visit.buyerId)];
  const storyIds = new Map([...whose, ...reached].map((id) => [String(id), id]));

  const [stories, otherBuyers, met, contacts] = await Promise.all([
    readStories([...storyIds.values()]),
    others.size ? Buyer.find({ _id: { $in: [...others.values()] } }).setOptions({ withDeleted: true }).select(BUYER_FIELDS).lean<IMetricBuyer[]>() : [],
    wants(CONTACT) && enquiries.length
      ? Inspection.find({ buyerId: { $in: enquirers }, status: InspectionStatus.Completed }).select("buyerId scheduledAt").lean<Pick<IVisit, "buyerId" | "scheduledAt">[]>()
      : [],
    readFirstContacts(timed, notSent),
  ]);
  for (const buyer of otherBuyers) known.set(String(buyer._id), buyer);

  const facts: IFact[] = [];
  const visitsOf = new Map<string, Date[]>();
  for (const visit of met) visitsOf.set(String(visit.buyerId), [...(visitsOf.get(String(visit.buyerId)) ?? []), visit.scheduledAt]);

  for (const buyer of enquiries) {
    const story = stories.get(String(buyer._id));
    const fact = { id: buyer._id, buyerId: buyer._id, at: buyer.enquiredAt };
    facts.push({ ...fact, metric: MetricKey.Enquiries, repId: wasRep && enquiryRep(buyer, story, wasRep) });
    if (!wants(CONTACT)) continue;
    const contact = firstContact(buyer, story, [contacts.get(String(buyer._id)) ?? [], visitsOf.get(String(buyer._id)) ?? []].flat());
    if (contact.reached === Reached.Timed) facts.push({ ...fact, metric: MetricKey.FirstContact, repId: contact.repId, minutes: contact.minutes, repMinutes: contact.repMinutes });
    else if (contact.reached === Reached.NotTimed) facts.push({ ...fact, metric: MetricKey.NotTimed, repId: firstHolder(buyer, story) });
    else facts.push({ ...fact, metric: MetricKey.NotYetContacted, repId: text(buyer.assignedUserId) });
  }

  for (const id of reached) {
    const buyer = known.get(String(id));
    const story = stories.get(String(id));
    if (!buyer || !story || buyer.isDeleted || isImported(buyer)) continue;
    const at = firstQualified(story.stages, context.timeZone);
    if (!at) continue;
    facts.push({ metric: MetricKey.Qualified, id: buyer._id, buyerId: buyer._id, at, repId: repAt(buyer, story, at).repId });
  }

  for (const visit of visits) {
    const buyer = known.get(String(visit.buyerId));
    if (!buyer || buyer.isDeleted) continue;
    const story = stories.get(String(visit.buyerId));
    const repId = (at: Date) => text(visit.handledByUserId) ?? repAt(buyer, story, at).repId;
    const fact = { id: visit._id, buyerId: visit.buyerId, isImported: isImported(buyer), isCancelled: visit.status === InspectionStatus.Cancelled };
    facts.push({ ...fact, metric: MetricKey.InspectionsBooked, at: visit.createdAt, repId: repId(visit.createdAt) });
    if (visit.status === InspectionStatus.Completed) facts.push({ ...fact, metric: MetricKey.InspectionsCompleted, at: visit.scheduledAt, repId: repId(visit.scheduledAt) });
    if (visit.status === InspectionStatus.NoShow) facts.push({ ...fact, metric: MetricKey.NoShows, at: visit.scheduledAt, repId: repId(visit.scheduledAt) });
  }

  for (const sale of sales) {
    // One currency (16 §6.6): an error, never a wrong total.
    if (sale.currency !== context.currency) throw new Error("A sale is in another currency than the organisation's.");
    const buyer = known.get(String(sale.buyerId));
    const fact = { id: sale._id, buyerId: sale.buyerId, repId: text(sale.assignedUserId), amountMinor: sale.priceMinor, isImported: Boolean(buyer && isImported(buyer)), isCancelled: Boolean(sale.cancelledAt) };
    facts.push({ ...fact, metric: MetricKey.Purchases, date: sale.saleDate });
    if (sale.cancelledAt) facts.push({ ...fact, metric: MetricKey.SalesCancelled, at: sale.cancelledAt });
  }

  return [
    ...facts.filter((fact) => wanted.includes(fact.metric) && counts(fact)),
    // Now, whatever the period.
    ...followUps.map((buyer) => ({ metric: MetricKey.OverdueFollowUps, id: buyer._id, buyerId: buyer._id, at: buyer.nextActionAt, repId: text(buyer.assignedUserId) })),
  ];
};
