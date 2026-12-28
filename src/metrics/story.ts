import { Types } from "mongoose";
import { MARK_UNDONE } from "../buyer/constants";
import { BuyerStage } from "../buyer/enum";
import { TimelineEvent } from "../timeline/entity";
import { CallOutcome, MessageDirection, SystemEventType, TimelineKind } from "../timeline/enum";
import { zonedTime } from "../utils/zonedTime";
import { BEFORE_QUALIFIED, MET_AT_ONCE, QUALIFIED_ON } from "./constants";
import { IBuyerStory, IMetricBuyer, IStageStep, WasRep } from "./interface";

interface IStoryEvent {
  _id: Types.ObjectId;
  buyerId: Types.ObjectId;
  occurredAt: Date;
  eventType?: SystemEventType;
  data?: { stage?: BuyerStage; to?: BuyerStage; from?: BuyerStage; via?: string; assignedUserId?: string; fromUserId?: string; toUserId?: string };
}

const FIELDS = "buyerId occurredAt eventType data.stage data.to data.from data.via data.assignedUserId data.fromUserId data.toUserId";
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

// What happened to each of these buyers, in one query.
export const readStories = async (buyerIds: Types.ObjectId[]): Promise<Map<string, IBuyerStory>> => {
  const stories = new Map<string, IBuyerStory>();
  if (!buyerIds.length) return stories;
  const events = await TimelineEvent.find({ buyerId: { $in: buyerIds }, kind: TimelineKind.SystemEvent, eventType: { $in: STORY_EVENTS } })
    .select(FIELDS)
    .lean<IStoryEvent[]>();
  const byBuyer = new Map<string, IStoryEvent[]>();
  for (const event of events) {
    const key = String(event.buyerId);
    const list = byBuyer.get(key);
    if (list) list.push(event);
    else byBuyer.set(key, [event]);
  }
  for (const [buyerId, list] of byBuyer) stories.set(buyerId, toStory(list));
  return stories;
};

// Messages a rep later said were never sent. Few, in any company.
export const readNotSent = async () =>
  (await TimelineEvent.find({ kind: TimelineKind.SystemEvent, eventType: SystemEventType.MessageMarkedNotSent }).select("relatedEntityId").lean<{ relatedEntityId: Types.ObjectId }[]>()).map((event) => event.relatedEntityId);

// The first answered call, or message of ours, of each buyer: a message the
// buyer sent is not us reaching them. The database finds it: a buyer can have
// hundreds, and only the first is asked about.
export const readFirstContacts = async (buyerIds: Types.ObjectId[], notSent: Types.ObjectId[]): Promise<Map<string, Date>> => {
  if (!buyerIds.length) return new Map();
  const rows = await TimelineEvent.aggregate<{ _id: Types.ObjectId; at: Date }>([
    { $match: { buyerId: { $in: buyerIds }, kind: { $in: [TimelineKind.Call, TimelineKind.ConversationMessage] }, $or: [{ outcome: CallOutcome.Answered }, { kind: TimelineKind.ConversationMessage, direction: MessageDirection.Outbound, _id: { $nin: notSent } }] } },
    { $group: { _id: "$buyerId", at: { $min: "$occurredAt" } } },
  ]);
  return new Map(rows.map((row) => [String(row._id), row.at]));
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
