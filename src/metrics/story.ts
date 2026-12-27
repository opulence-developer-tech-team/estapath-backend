import { Types } from "mongoose";
import { BuyerStage } from "../buyer/enum";
import { TimelineEvent } from "../timeline/entity";
import { CallOutcome, SystemEventType, TimelineKind } from "../timeline/enum";
import { zonedTime } from "../utils/zonedTime";
import { BEFORE_QUALIFIED, MET_AT_ONCE, QUALIFIED_ON } from "./constants";
import { IBuyerStory, IMetricBuyer, IStageStep } from "./interface";

interface IStoryEvent {
  _id: Types.ObjectId;
  buyerId: Types.ObjectId;
  kind: TimelineKind;
  occurredAt: Date;
  eventType?: SystemEventType;
  data?: { stage?: BuyerStage; to?: BuyerStage; assignedUserId?: string; fromUserId?: string; toUserId?: string };
  relatedEntityId?: Types.ObjectId;
}

const FIELDS = "buyerId kind occurredAt eventType relatedEntityId data.stage data.to data.assignedUserId data.fromUserId data.toUserId";
const STORY_EVENTS = [SystemEventType.BuyerCreated, SystemEventType.StageChanged, SystemEventType.Assigned, SystemEventType.MessageMarkedNotSent];

const inOrder = (a: IStoryEvent, b: IStoryEvent) => a.occurredAt.getTime() - b.occurredAt.getTime() || String(a._id).localeCompare(String(b._id));

const toStory = (events: IStoryEvent[]): IBuyerStory => {
  const story: IBuyerStory = { stages: [], reps: [], contacts: [] };
  const unsent = new Set(events.filter((event) => event.eventType === SystemEventType.MessageMarkedNotSent).map((event) => String(event.relatedEntityId)));
  for (const event of events.sort(inOrder)) {
    if (event.kind === TimelineKind.Call) story.contacts.push(event.occurredAt);
    else if (event.kind === TimelineKind.ConversationMessage) {
      if (!unsent.has(String(event._id))) story.contacts.push(event.occurredAt);
    } else if (event.eventType === SystemEventType.BuyerCreated) {
      story.createdStage = event.data?.stage;
      if (event.data?.stage) story.stages.push({ at: event.occurredAt, to: event.data.stage });
      story.reps.push({ at: event.occurredAt, repId: event.data?.assignedUserId });
    } else if (event.eventType === SystemEventType.StageChanged) {
      if (event.data?.to) story.stages.push({ at: event.occurredAt, to: event.data.to });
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
  const events = await TimelineEvent.find({
    buyerId: { $in: buyerIds },
    $or: [
      { kind: TimelineKind.SystemEvent, eventType: { $in: STORY_EVENTS } },
      { kind: TimelineKind.Call, outcome: CallOutcome.Answered },
      { kind: TimelineKind.ConversationMessage },
    ],
  })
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

export const isImported = (buyer: Pick<IMetricBuyer, "importBatchId" | "source">) => Boolean(buyer.importBatchId) || buyer.source === "import";

const nowWith = (buyer: IMetricBuyer) => (buyer.assignedUserId ? String(buyer.assignedUserId) : undefined);

// The first rep the buyer was given to: a later move is not a new enquiry.
export const firstRep = (buyer: IMetricBuyer, story?: IBuyerStory) => (story?.reps.length ? story.reps.find((step) => step.repId)?.repId : nowWith(buyer));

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

// When someone first reached a buyer who enquired (16 §5). `visits` are the
// inspections the buyer came to.
export const firstContact = (buyer: IMetricBuyer, story: IBuyerStory | undefined, visits: Date[]) => {
  if (MET_AT_ONCE.includes(buyer.source)) return { reached: Reached.NotTimed as const };
  if (story?.createdStage && story.createdStage !== BuyerStage.Enquiry) return { reached: Reached.NotTimed as const };
  const contacts = [...(story?.contacts ?? []), ...visits].sort((a, b) => a.getTime() - b.getTime());
  if (!contacts.length) return { reached: Reached.NotYet as const };
  const at = contacts[0];
  if (at < buyer.enquiredAt) return { reached: Reached.NotTimed as const };
  const holder = repAt(buyer, story, at);
  // A rep isn't blamed for the hours before the buyer was theirs.
  const since = holder.at && holder.at > buyer.enquiredAt && holder.at <= at ? holder.at : buyer.enquiredAt;
  return { reached: Reached.Timed as const, minutes: minutesBetween(buyer.enquiredAt, at), repMinutes: minutesBetween(since, at), repId: holder.repId };
};
