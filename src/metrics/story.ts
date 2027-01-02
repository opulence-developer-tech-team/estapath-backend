import { Types } from "mongoose";
import { MARK_UNDONE } from "../buyer/constants";
import { Buyer } from "../buyer/entity";
import { BuyerStage } from "../buyer/enum";
import { TimelineEvent } from "../timeline/entity";
import { CallOutcome, MessageDirection, SystemEventType, TimelineKind } from "../timeline/enum";
import { zonedTime } from "../utils/zonedTime";
import { asLists } from "./lists";
import { BEFORE_QUALIFIED, MET_AT_ONCE, METRIC_LIMITS, QUALIFIED_ON } from "./constants";
import { IBuyerStory, IMetricBuyer, IRange, IStageStep, WasRep } from "./interface";

interface IStoryEvent {
  _id: Types.ObjectId;
  buyerId: Types.ObjectId;
  occurredAt: Date;
  eventType?: SystemEventType;
  data?: { stage?: BuyerStage; to?: BuyerStage; from?: BuyerStage; via?: string; assignedUserId?: string; fromUserId?: string; toUserId?: string };
}

const FIELDS = "buyerId occurredAt eventType data.stage data.to data.from data.via data.assignedUserId data.fromUserId data.toUserId";
// As declared in timeline/entity.ts.
const BY_BUYER_AND_KIND = { organizationId: 1, buyerId: 1, kind: 1, occurredAt: -1, _id: -1 } as const;
const STORY_EVENTS = [SystemEventType.BuyerCreated, SystemEventType.StageChanged, SystemEventType.Assigned];

const inOrder = (a: IStoryEvent, b: IStoryEvent) => a.occurredAt.getTime() - b.occurredAt.getTime() || (String(a._id) < String(b._id) ? -1 : 1);

const toStory = (events: IStoryEvent[]): IBuyerStory => {
  const story: IBuyerStory = { stages: [], reps: [] };
  for (const event of events.sort(inOrder)) {
    if (event.eventType === SystemEventType.BuyerCreated) {
      story.createdStage = event.data?.stage;
      if (event.data?.stage) story.stages.push({ at: event.occurredAt, to: event.data.stage });
      story.reps.push({ at: event.occurredAt, repId: event.data?.assignedUserId });
    } else if (event.eventType === SystemEventType.StageChanged) {
      // A group-day mark made by mistake: the move it caused never was one
      // (17 §B4), so both go.
      if (event.data?.via === MARK_UNDONE) {
        const moved = story.stages.map((step) => step.to).lastIndexOf(event.data.from!);
        if (moved >= 0) story.stages.splice(moved, 1);
      } else if (event.data?.to) story.stages.push({ at: event.occurredAt, to: event.data.to });
    } else if (event.eventType === SystemEventType.Assigned) {
      if (!story.reps.length) story.reps.push({ repId: event.data?.fromUserId });
      story.reps.push({ at: event.occurredAt, repId: event.data?.toUserId });
    }
  }
  return story;
};

const toStories = (events: IStoryEvent[]): Map<string, IBuyerStory> => {
  const byBuyer = new Map<string, IStoryEvent[]>();
  for (const event of events) {
    const key = String(event.buyerId);
    const list = byBuyer.get(key);
    if (list) list.push(event);
    else byBuyer.set(key, [event]);
  }
  return new Map([...byBuyer].map(([buyerId, list]) => [buyerId, toStory(list)]));
};

// What happened to each of these buyers, in one query.
const readStories = async (buyerIds: Types.ObjectId[]): Promise<Map<string, IBuyerStory>> =>
  buyerIds.length
    ? toStories(
        await TimelineEvent.find({ buyerId: { $in: buyerIds }, kind: TimelineKind.SystemEvent, eventType: { $in: STORY_EVENTS } })
          .select(FIELDS)
          .batchSize(METRIC_LIMITS.readAtOnce)
          .lean<IStoryEvent[]>()
      )
    : new Map();

const TO_QUALIFIED = [
  { eventType: SystemEventType.StageChanged, "data.to": { $in: QUALIFIED_ON } },
  { eventType: SystemEventType.BuyerCreated, "data.stage": { $in: QUALIFIED_ON } },
];
const within = (ranges: IRange[]) => ranges.map((range) => ({ occurredAt: { $gte: range.start, $lt: range.end } }));

export interface IReached {
  _id: Types.ObjectId;
  at: Date;
}

// Buyers who came to Qualified, or past it, in these periods, and when they
// first did in them. Whether that was the first time of all is for
// readQualified to say.
export const readReached = async (ranges: IRange[], buyerIds?: Types.ObjectId[]): Promise<IReached[]> => {
  const [lists] = await TimelineEvent.aggregate<{ ids: Types.ObjectId[]; ats: Date[] } | undefined>([
    { $match: { kind: TimelineKind.SystemEvent, ...(buyerIds && { buyerId: { $in: buyerIds } }), $and: [{ $or: within(ranges) }, { $or: TO_QUALIFIED }] } },
    { $group: { _id: "$buyerId", at: { $min: "$occurredAt" } } },
    asLists({ ids: "$_id", ats: "$at" }),
  ]);
  return lists ? lists.ids.map((id, index) => ({ _id: id, at: lists.ats[index] })) : [];
};

// Events that say the same thing, of many buyers.
interface IAlike {
  _id: { eventType: SystemEventType } & NonNullable<IStoryEvent["data"]>;
  buyerIds: Types.ObjectId[];
  ats: Date[];
  eventIds: Types.ObjectId[];
}

// An event's own id only settles the order of two in the same moment, which
// nobody asks of the day a buyer was added.
const ALIKE = asLists(
  { buyerIds: "$buyerId", ats: "$occurredAt", eventIds: { $cond: [{ $eq: ["$eventType", SystemEventType.BuyerCreated] }, "$$REMOVE", "$_id"] } },
  { eventType: "$eventType", stage: "$data.stage", to: "$data.to", from: "$data.from", via: "$data.via", assignedUserId: "$data.assignedUserId", fromUserId: "$data.fromUserId", toUserId: "$data.toUserId" }
);

/**
 * Who had each buyer and from when (`holders`), and when each of `reached`
 * first came to Qualified (`qualifiedAt`; missing when it wasn't in these
 * periods). Only what can matter is read: most buyers came to Qualified once
 * and were never moved back, so their later stages say nothing. Anybody with
 * an earlier time, a move back or an undone mark has their whole story read,
 * and firstQualified decides, as for everyone.
 *
 * `isCompany`: nobody asks who had them, so only a buyer who was added past
 * the first stage is read (their contact can't be timed).
 *
 * `buyerIds`: everybody asked about, `reached` included, each once.
 */
export const readHolders = async (buyerIds: Types.ObjectId[], reached: Map<string, IReached>, ranges: IRange[], timeZone: string, isCompany = false) => {
  const latest = new Date(Math.max(...ranges.map((range) => range.end.getTime())));
  const { BuyerCreated, StageChanged, Assigned } = SystemEventType;
  const asked = [
    isCompany ? { eventType: BuyerCreated, "data.stage": { $nin: [BuyerStage.Enquiry, null] } } : { eventType: { $in: [BuyerCreated, Assigned] } },
    ...(reached.size
      ? [
          {
            buyerId: { $in: [...reached.values()].map((buyer) => buyer._id) },
            eventType: StageChanged,
            $or: [{ "data.to": { $in: BEFORE_QUALIFIED } }, { "data.via": MARK_UNDONE }, { "data.to": { $in: QUALIFIED_ON }, occurredAt: { $lt: latest }, $nor: within(ranges) }],
          },
        ]
      : []),
  ];
  // The index is named: with so many choices in one question, MongoDB may read
  // every event of the company instead of these buyers' (measured, 10 §8.21).
  const alike = buyerIds.length
    ? await TimelineEvent.aggregate<IAlike>([{ $match: { buyerId: { $in: buyerIds }, kind: TimelineKind.SystemEvent, $or: asked } }, ALIKE]).hint(BY_BUYER_AND_KIND).option({ batchSize: METRIC_LIMITS.readAtOnce })
    : [];

  // Whose whole story must be read: `wholeOf`, and among them `isUnclear`,
  // whose first time at Qualified can't be told from these.
  const wholeOf = new Map<string, Types.ObjectId>();
  const [isEarlier, isMovedBack, isUnclear] = [new Set<string>(), new Set<string>(), new Set<string>()];
  const holders = new Map<string, IBuyerStory>();
  for (const { _id, buyerIds: ids, ats } of alike) {
    if (_id.eventType !== BuyerCreated) continue;
    const isQualified = QUALIFIED_ON.includes(_id.stage as BuyerStage);
    for (let index = 0; index < ids.length; index++) {
      const [id, at] = [String(ids[index]), ats[index]];
      if (holders.has(id)) wholeOf.set(id, ids[index]);
      holders.set(id, { createdStage: _id.stage, stages: _id.stage ? [{ at, to: _id.stage }] : [], reps: [{ at, repId: _id.assignedUserId }] });
      const first = isQualified && reached.get(id)?.at;
      if (first && at < first) isEarlier.add(id);
    }
  }

  const given = new Map<string, IStoryEvent[]>();
  for (const { _id: { eventType, ...data }, buyerIds: ids, ats, eventIds } of alike) {
    if (eventType === BuyerCreated) continue;
    for (let index = 0; index < ids.length; index++) {
      const [id, occurredAt] = [String(ids[index]), ats[index]];
      if (eventType === Assigned) {
        const event = { _id: eventIds[index], buyerId: ids[index], occurredAt, eventType, data };
        const list = given.get(id);
        if (list) list.push(event);
        else given.set(id, [event]);
        continue;
      }
      const at = reached.get(id)!.at;
      if (data.via === MARK_UNDONE) isUnclear.add(id);
      else if (QUALIFIED_ON.includes(data.to as BuyerStage)) {
        if (occurredAt < at) isEarlier.add(id);
      } else {
        isMovedBack.add(id);
        if (occurredAt >= at) isUnclear.add(id);
      }
    }
  }
  for (const [id, moves] of given) {
    const story = holders.get(id);
    const { reps } = toStory(moves);
    if (!story) holders.set(id, { stages: [], reps });
    // Given to somebody before they were added, or in the same moment.
    else if (moves[0].occurredAt <= story.reps[0].at!) wholeOf.set(id, moves[0].buyerId);
    // The first step says who had them before the first move: known already.
    else story.reps.push(...reps.slice(1));
  }
  for (const id of isEarlier) if (isMovedBack.has(id)) isUnclear.add(id);
  for (const id of isUnclear) wholeOf.set(id, reached.get(id)!._id);

  const whole = await readStories([...wholeOf.values()]);
  for (const [id, story] of whole) if (holders.has(id)) holders.set(id, story);
  const qualifiedAt = new Map<string, Date>();
  for (const [id, { at }] of reached) {
    const when = isUnclear.has(id) ? firstQualified(whole.get(id)?.stages ?? [], timeZone) : isEarlier.has(id) ? undefined : at;
    if (when) qualifiedAt.set(id, when);
  }
  return { holders, qualifiedAt };
};

/**
 * Every buyer this person has now or was ever given: an enquiry, a visit or a
 * first contact of theirs is always with one of these (16 §7.3).
 */
export const readBuyersEverWith = async (userId: string): Promise<Types.ObjectId[]> => {
  const [now, ever] = await Promise.all([
    Buyer.find({ assignedUserId: userId }).setOptions({ withDeleted: true }).select("_id").lean<{ _id: Types.ObjectId }[]>(),
    TimelineEvent.distinct("buyerId", {
      kind: TimelineKind.SystemEvent,
      eventType: { $in: [SystemEventType.BuyerCreated, SystemEventType.Assigned] },
      $or: [{ "data.assignedUserId": userId }, { "data.toUserId": userId }, { "data.fromUserId": userId }],
    }),
  ]);
  return [...new Map([...now.map((buyer) => buyer._id), ...ever].map((id) => [String(id), id])).values()];
};

// Messages a rep later said were never sent. Few, in any company.
export const readNotSent = async () =>
  (await TimelineEvent.find({ kind: TimelineKind.SystemEvent, eventType: SystemEventType.MessageMarkedNotSent }).select("relatedEntityId").lean<{ relatedEntityId: Types.ObjectId }[]>()).map((event) => event.relatedEntityId);

// The first answered call, or message of ours, of each buyer: a message the
// buyer sent is not us reaching them. The database finds it: a buyer can have
// hundreds, and only the first is asked about.
export const readFirstContacts = async (buyerIds: Types.ObjectId[], notSent: Types.ObjectId[]): Promise<Map<string, Date>> => {
  if (!buyerIds.length) return new Map();
  const [lists] = await TimelineEvent.aggregate<{ ids: Types.ObjectId[]; ats: Date[] } | undefined>([
    { $match: { buyerId: { $in: buyerIds }, kind: { $in: [TimelineKind.Call, TimelineKind.ConversationMessage] }, $or: [{ outcome: CallOutcome.Answered }, { kind: TimelineKind.ConversationMessage, direction: MessageDirection.Outbound, _id: { $nin: notSent } }] } },
    { $group: { _id: "$buyerId", at: { $min: "$occurredAt" } } },
    asLists({ ids: "$_id", ats: "$at" }),
  ]);
  return new Map(lists?.ids.map((id, index) => [String(id), lists.ats[index]]));
};

export const isImported = (buyer: Pick<IMetricBuyer, "importBatchId" | "source">) => Boolean(buyer.importBatchId) || buyer.source === "import";

const nowWith = (buyer: IMetricBuyer) => (buyer.assignedUserId ? String(buyer.assignedUserId) : undefined);

// The first person given the buyer, an Owner/Admin included.
export const firstHolder = (buyer: IMetricBuyer, story?: IBuyerStory) => (story?.reps.length ? story.reps.find((step) => step.repId)?.repId : nowWith(buyer));

// Whose enquiry it is (16 §7.3): the first person who was a sales rep when
// given the buyer, even if an Owner/Admin had them first; otherwise the first
// Owner/Admin. A later move is not a new enquiry.
export const enquiryRep = (buyer: IMetricBuyer, story: IBuyerStory | undefined, wasRep: WasRep) =>
  story?.reps.find((step) => step.repId && wasRep(step.repId, step.at ?? buyer.enquiredAt))?.repId ?? firstHolder(buyer, story);

// The buyer's rep at a moment, and since when.
export const repAt = (buyer: IMetricBuyer, story: IBuyerStory | undefined, at: Date) => {
  if (!story?.reps.length) return { repId: nowWith(buyer), at: undefined };
  let held = story.reps[0];
  for (const step of story.reps) if (step.at && step.at <= at) held = step;
  return held;
};

/**
 * The moment a buyer first reached "Qualified" or past it (16 §4.2). Moved
 * back to Enquiry or Contacted the same day is a correction: that time
 * doesn't count, and the next one may. Lost is not "moved back".
 */
export const firstQualified = (stages: IStageStep[], timeZone: string): Date | undefined => {
  for (let index = 0; index < stages.length; index++) {
    const step = stages[index];
    if (!QUALIFIED_ON.includes(step.to)) continue;
    const back = stages.findIndex((later, position) => position > index && BEFORE_QUALIFIED.includes(later.to));
    if (back < 0 || zonedTime.calendarDate(stages[back].at, timeZone) !== zonedTime.calendarDate(step.at, timeZone)) return step.at;
    index = back;
  }
  return undefined;
};

const minutesBetween = (from: Date, to: Date) => Math.round((to.getTime() - from.getTime()) / 60_000);

export enum Reached {
  Timed = "timed",
  // Their first contact was the enquiry, or was before Estapath knew them.
  NotTimed = "not_timed",
  NotYet = "not_yet",
}

// When someone first reached a buyer who enquired (16 §5). `reached`: when they
// were, by call, by message, or by a visit they came to.
export const firstContact = (buyer: IMetricBuyer, story: IBuyerStory | undefined, reached: Date[]) => {
  if (MET_AT_ONCE.includes(buyer.source)) return { reached: Reached.NotTimed as const };
  if (story?.createdStage && story.createdStage !== BuyerStage.Enquiry) return { reached: Reached.NotTimed as const };
  const contacts = [...reached].sort((a, b) => a.getTime() - b.getTime());
  if (!contacts.length) return { reached: Reached.NotYet as const };
  const at = contacts[0];
  if (at < buyer.enquiredAt) return { reached: Reached.NotTimed as const };
  const holder = repAt(buyer, story, at);
  // A rep isn't blamed for the hours before the buyer was theirs.
  const since = holder.at && holder.at > buyer.enquiredAt && holder.at <= at ? holder.at : buyer.enquiredAt;
  return { reached: Reached.Timed as const, minutes: minutesBetween(buyer.enquiredAt, at), repMinutes: minutesBetween(since, at), repId: holder.repId };
};
