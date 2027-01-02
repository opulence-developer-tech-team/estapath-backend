import { AggregateOptions, Types } from "mongoose";
import { Buyer } from "../buyer/entity";
import { overdueFollowUpQuery } from "../buyer/followUp";
import { BuyerSource } from "../buyer/enum";
import { Inspection } from "../inspection/entity";
import { InspectionStatus } from "../inspection/enum";
import { Sale } from "../sale/entity";
import { METRIC_LIMITS } from "./constants";
import { MetricKey } from "./enum";
import { IFact, IMetricBuyer, IRange, WasRep } from "./interface";
import { asLists } from "./lists";
import { inRange, rangeIndex } from "./period";
import { readRoles } from "./roles";
import { enquiryRep, firstContact, firstHolder, isImported, Reached, readBuyersEverWith, readFirstContacts, readHolders, readNotSent, readReached, repAt } from "./story";

const BUYER_FIELDS = "enquiredAt source importBatchId assignedUserId isDeleted";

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
const keyed = <T>(rows: T[], idOf: (row: T) => Types.ObjectId) => rows.map((row) => ({ key: String(idOf(row)), id: idOf(row), row }));
const text = (id?: Types.ObjectId) => (id ? String(id) : undefined);

// Who enquired in these periods: never an imported buyer (Q36), whose file
// doesn't say when they did. One rule, for the figure and the dashboard's card.
export const enquiredIn = (ranges: IRange[]) => ({ $or: during("enquiredAt", ranges), importBatchId: { $exists: false }, source: { $ne: BuyerSource.Import } });

// The whole company's enquiries need nobody's name: the database counts them,
// one fact for each period with any.
export const countCompanyEnquiries = async (ranges: IRange[]): Promise<IFact[]> =>
  (
    await Buyer.aggregate<{ count: number; id: Types.ObjectId; at: Date }>([{ $match: enquiredIn(ranges) }, { $group: { _id: rangeIndex("$enquiredAt", ranges), count: { $sum: 1 }, id: { $min: "$_id" }, at: { $min: "$enquiredAt" } } }]).option({ withRemoved: true } as AggregateOptions)
  ).map(({ count, id, at }) => ({ metric: MetricKey.Enquiries, id, at, count }));

interface IEnquirers {
  _id: { source: BuyerSource; assignedUserId?: Types.ObjectId };
  ids: Types.ObjectId[];
  ats: Date[];
}

// Who enquired, with what the figures ask of them: an enquirer is neither
// imported nor deleted.
const readEnquirers = async (ranges: IRange[], buyerIds: Types.ObjectId[] | undefined, isCompany = false): Promise<IMetricBuyer[]> => {
  const groups = await Buyer.aggregate<IEnquirers>([
    { $match: { ...enquiredIn(ranges), ...(buyerIds && { _id: { $in: buyerIds } }) } },
    asLists({ ids: "$_id", ats: "$enquiredAt" }, { source: "$source", ...(!isCompany && { assignedUserId: "$assignedUserId" }) }),
  ]).option({ withRemoved: true } as AggregateOptions);
  return groups.flatMap(({ _id: { source, assignedUserId }, ids, ats }) => ids.map((id, index) => ({ _id: id, enquiredAt: ats[index], source, assignedUserId })));
};

interface ISalesContext {
  timeZone: string;
  now: Date;
  currency: string;
  // Nobody asks whose each fact is.
  isCompany?: boolean;
  roles?: Promise<WasRep>;
  // Only this person's facts are wanted: other people's may be left out.
  userId?: string;
  // Enquiries in these periods too: the chart's months, read with the rest.
  charted?: IRange[];
  // Filled with every buyer read, for a caller who needs them as well.
  buyers?: Map<string, IMetricBuyer>;
}

/**
 * The facts behind the Sales section, for one or more periods at once, for
 * the whole organisation (the tenant plugin holds it to one). Only what is
 * `wanted` is read. Who may see which is decided by whoever asks: every fact
 * says whose it is, unless `isCompany`: then nobody asks.
 */
export const readSalesFacts = async (ranges: IRange[], wanted: readonly MetricKey[], context: ISalesContext): Promise<IFact[]> => {
  const { isCompany, userId, charted = [] } = context;
  const wants = (metrics: readonly MetricKey[]) => metrics.some((metric) => wanted.includes(metric));
  const counts = (fact: IFact) => ranges.some((range) => inRange(fact, range));
  const everWith = userId ? await readBuyersEverWith(userId) : undefined;
  // One person's: among the buyers they ever had, or with their name on it.
  const theirVisits = everWith && { $or: [{ handledByUserId: userId }, { handledByUserId: { $exists: false }, buyerId: { $in: everWith } }] };
  const theirs = userId && { assignedUserId: userId };

  const [enquiries, reached, visits, sales, followUps, notSent, wasRep] = await Promise.all([
    wants([...ENQUIRY, ...CONTACT]) ? readEnquirers([...ranges, ...charted], everWith, isCompany) : [],
    // Buyers who came to Qualified, or past it, in these periods: whether it
    // was the first time is settled below.
    wants([MetricKey.Qualified]) ? readReached(ranges, everWith) : [],
    wants(VISITS)
      ? Inspection.find({ $and: [{ $or: [...during("createdAt", ranges), ...during("scheduledAt", ranges).map((day) => ({ ...day, status: { $in: [InspectionStatus.Completed, InspectionStatus.NoShow] } }))] }, ...(theirVisits ? [theirVisits] : [])] }).select("buyerId handledByUserId status scheduledAt createdAt").batchSize(METRIC_LIMITS.readAtOnce).lean<IVisit[]>()
      : [],
    wants(SALES)
      ? Sale.find({ $or: [...ranges.map((range) => ({ saleDate: { $gte: range.from, $lte: range.to } })), ...during("cancelledAt", ranges)], ...theirs })
          .select("buyerId assignedUserId priceMinor currency saleDate cancelledAt")
          .batchSize(METRIC_LIMITS.readAtOnce)
          .lean<ISaleRow[]>()
      : [],
    wants([MetricKey.OverdueFollowUps])
      ? Buyer.find({ ...overdueFollowUpQuery(context.now, context.timeZone), ...theirs }).select("assignedUserId nextActionAt").lean<{ _id: Types.ObjectId; assignedUserId?: Types.ObjectId; nextActionAt: Date }[]>()
      : [],
    wants(CONTACT) ? readNotSent() : [],
    // Read once by a caller that reads more than one set of facts.
    wants(ENQUIRY) && !isCompany ? (context.roles ?? readRoles()) : undefined,
  ]);

  // Each record's buyer as text, worked out once: a year of a large company is
  // thousands of records, looked up several times each.
  const known = context.buyers ?? new Map<string, IMetricBuyer>();
  const enquirers = keyed(enquiries, (buyer) => buyer._id);
  const seen = keyed(visits, (visit) => visit.buyerId);
  const sold = keyed(sales, (sale) => sale.buyerId);
  const qualified = keyed(reached, (buyer) => buyer._id);
  for (const { key, row } of enquirers) known.set(key, row);
  const others = new Map<string, Types.ObjectId>();
  for (const { key, id } of [...qualified, ...seen, ...sold]) if (!known.has(key)) others.set(key, id);
  // The chart's other months are counted, and nothing else about them.
  const inPeriods = (buyer: IMetricBuyer) => !charted.length || counts({ metric: MetricKey.Enquiries, id: buyer._id, at: buyer.enquiredAt });
  const timed = wants(CONTACT) ? enquiries.filter(inPeriods).map((buyer) => buyer._id) : [];
  // Whose an enquiry or a visit was is in the buyer's story; a visit with
  // somebody named on it doesn't need it.
  const held = new Map<string, Types.ObjectId>();
  if (!isCompany || timed.length) for (const { key, row, id } of enquirers) if (!isCompany || inPeriods(row)) held.set(key, id);
  if (!isCompany) for (const { key, row, id } of seen) if (!row.handledByUserId) held.set(key, id);
  for (const { key, id } of qualified) held.set(key, id);

  const [{ holders: stories, qualifiedAt }, otherBuyers, met, contacts] = await Promise.all([
    readHolders([...held.values()], new Map(qualified.map(({ key, row }) => [key, row])), ranges, context.timeZone, isCompany),
    others.size ? Buyer.find({ _id: { $in: [...others.values()] } }).setOptions({ withDeleted: true }).select(BUYER_FIELDS).batchSize(METRIC_LIMITS.readAtOnce).lean<IMetricBuyer[]>() : [],
    timed.length
      ? Inspection.find({ buyerId: { $in: timed }, status: InspectionStatus.Completed }).select("-_id buyerId scheduledAt").batchSize(METRIC_LIMITS.readAtOnce).lean<Pick<IVisit, "buyerId" | "scheduledAt">[]>()
      : [],
    readFirstContacts(timed, notSent),
  ]);
  for (const buyer of otherBuyers) known.set(String(buyer._id), buyer);

  const facts: IFact[] = [];
  const visitsOf = new Map<string, Date[]>();
  for (const visit of met) {
    const key = String(visit.buyerId);
    const times = visitsOf.get(key);
    if (times) times.push(visit.scheduledAt);
    else visitsOf.set(key, [visit.scheduledAt]);
  }

  for (const { key, row: buyer } of enquirers) {
    const story = stories.get(key);
    const fact = { id: buyer._id, buyerId: buyer._id, at: buyer.enquiredAt };
    facts.push({ ...fact, metric: MetricKey.Enquiries, repId: wasRep && enquiryRep(buyer, story, wasRep) });
    if (!wants(CONTACT) || !inPeriods(buyer)) continue;
    const contactAt = contacts.get(key);
    const contact = firstContact(buyer, story, [...(contactAt ? [contactAt] : []), ...(visitsOf.get(key) ?? [])]);
    if (contact.reached === Reached.Timed) facts.push({ ...fact, metric: MetricKey.FirstContact, repId: contact.repId, minutes: contact.minutes, repMinutes: contact.repMinutes });
    else if (contact.reached === Reached.NotTimed) facts.push({ ...fact, metric: MetricKey.NotTimed, repId: firstHolder(buyer, story) });
    else facts.push({ ...fact, metric: MetricKey.NotYetContacted, repId: text(buyer.assignedUserId) });
  }

  for (const [id, at] of qualifiedAt) {
    const buyer = known.get(id);
    if (!buyer || buyer.isDeleted || isImported(buyer)) continue;
    facts.push({ metric: MetricKey.Qualified, id: buyer._id, buyerId: buyer._id, at, repId: repAt(buyer, stories.get(id), at).repId });
  }

  for (const { key, row: visit } of seen) {
    const buyer = known.get(key);
    if (!buyer || buyer.isDeleted) continue;
    const handledBy = text(visit.handledByUserId);
    const repId = (at: Date) => handledBy ?? repAt(buyer, stories.get(key), at).repId;
    const fact = { id: visit._id, buyerId: visit.buyerId, isImported: isImported(buyer), isCancelled: visit.status === InspectionStatus.Cancelled };
    facts.push({ ...fact, metric: MetricKey.InspectionsBooked, at: visit.createdAt, repId: repId(visit.createdAt) });
    if (visit.status === InspectionStatus.Completed) facts.push({ ...fact, metric: MetricKey.InspectionsCompleted, at: visit.scheduledAt, repId: repId(visit.scheduledAt) });
    if (visit.status === InspectionStatus.NoShow) facts.push({ ...fact, metric: MetricKey.NoShows, at: visit.scheduledAt, repId: repId(visit.scheduledAt) });
  }

  for (const { key, row: sale } of sold) {
    // One currency (16 §6.6): an error, never a wrong total.
    if (sale.currency !== context.currency) throw new Error("A sale is in another currency than the organisation's.");
    const buyer = known.get(key);
    const fact = { id: sale._id, buyerId: sale.buyerId, repId: text(sale.assignedUserId), amountMinor: sale.priceMinor, isImported: Boolean(buyer && isImported(buyer)), isCancelled: Boolean(sale.cancelledAt) };
    facts.push({ ...fact, metric: MetricKey.Purchases, date: sale.saleDate });
    if (sale.cancelledAt) facts.push({ ...fact, metric: MetricKey.SalesCancelled, at: sale.cancelledAt });
  }

  const isCharted = (fact: IFact) => fact.metric === MetricKey.Enquiries && charted.some((month) => inRange(fact, month));
  return [
    ...facts.filter((fact) => wanted.includes(fact.metric) && (counts(fact) || isCharted(fact))),
    // Now, whatever the period.
    ...followUps.map((buyer) => ({ metric: MetricKey.OverdueFollowUps, id: buyer._id, buyerId: buyer._id, at: buyer.nextActionAt, repId: text(buyer.assignedUserId) })),
  ];
};
