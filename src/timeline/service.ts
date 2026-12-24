import { ClientSession, Types } from "mongoose";
import { CallLog, InternalNote, SystemEvent, TimelineEvent } from "./entity";
import { MAIN_TIMELINE_KINDS, SystemEventType, TimelineActorType, TimelineKind } from "./enum";
import { ICallInput, ICallLog, IInternalNote, IPublicTimelineEvent, ISystemEvent, ISystemEventInput, ITimelineEvent, ITimelinePage } from "./interface";
import { requestContext } from "../utils/requestContext";
import { ActorType } from "../utils/enum";
import { cursorUtil } from "../utils/cursor";
import { userService } from "../user/service";
import { transactionUtil } from "../utils/transaction";

type AnyTimelineEvent = ITimelineEvent & Partial<ISystemEvent> & Partial<IInternalNote> & Partial<ICallLog>;

// Who did it, from the request: a signed-in person, or the system.
const actor = () => {
  const context = requestContext.get();
  return context?.actorType === ActorType.User && context.actorId
    ? { actorType: TimelineActorType.User, actorUserId: context.actorId }
    : { actorType: TimelineActorType.System };
};

// Every query here runs in the request's organisation (tenant plugin).
class TimelineService {
  // Pass the transaction's session: the event commits with the change.
  // Inside a transaction, written with its other system events in one insert
  // just before it commits (A3).
  public async recordSystem(inputs: ISystemEventInput[], session: ClientSession) {
    const now = new Date();
    const events = inputs.map((input) => ({ _id: new Types.ObjectId(), ...actor(), occurredAt: input.occurredAt ?? now, ...input }));
    if (transactionUtil.insertAtEnd(session, SystemEvent, events)) return events;
    return SystemEvent.insertMany(events, { session });
  }

  public async addNote(buyerId: Types.ObjectId, body: string, authorUserId: Types.ObjectId, session: ClientSession) {
    const [note] = await InternalNote.create(
      [{ buyerId, body, authorUserId, actorType: TimelineActorType.User, actorUserId: authorUserId, occurredAt: new Date() }],
      { session }
    );
    return note;
  }

  public async addCall(input: ICallInput, session: ClientSession) {
    const [call] = await CallLog.create([input], { session });
    return call;
  }

  public async findNote(id: Types.ObjectId | string, buyerId: Types.ObjectId, session?: ClientSession) {
    return InternalNote.findOne({ _id: id, buyerId }).session(session ?? null).lean<IInternalNote>();
  }

  public async noteHidden(noteId: Types.ObjectId, session?: ClientSession) {
    return Boolean(
      await SystemEvent.exists({ eventType: SystemEventType.NoteHidden, relatedEntityId: noteId }).session(session ?? null)
    );
  }

  // Newest first; hidden notes are left out (their "hidden" event stays).
  // Imported chat messages have their own view (13 §4.5).
  public async page(buyerId: Types.ObjectId, limit: number, cursor?: string): Promise<ITimelinePage> {
    const [rows, hidden] = await Promise.all([
      TimelineEvent.find({ buyerId, kind: { $in: MAIN_TIMELINE_KINDS }, ...cursorUtil.before("occurredAt", cursor) })
        .sort({ occurredAt: -1, _id: -1 })
        .limit(limit + 1)
        .lean<AnyTimelineEvent[]>(),
      SystemEvent.distinct("relatedEntityId", { buyerId, eventType: SystemEventType.NoteHidden }),
    ]);
    const hiddenIds = new Set(hidden.map(String));
    const pageRows = rows.slice(0, limit);
    const last = pageRows[pageRows.length - 1];
    const visible = pageRows.filter((row) => !(row.kind === TimelineKind.InternalNote && hiddenIds.has(String(row._id))));

    // People named on the page: who did it, and who an assignment was from and to.
    const userIds = new Set<string>();
    for (const row of visible) {
      if (row.actorUserId) userIds.add(String(row.actorUserId));
      for (const key of ["fromUserId", "toUserId", "assignedUserId"]) {
        const value = row.data?.[key];
        if (typeof value === "string" && Types.ObjectId.isValid(value)) userIds.add(value);
      }
    }
    const names = await userService.namesByIds([...userIds].map((id) => new Types.ObjectId(id)));
    return {
      events: visible.map((row) => this.toPublic(row, names)),
      nextCursor: rows.length > limit && last ? cursorUtil.encode(last.occurredAt, last._id) : null,
    };
  }

  // One event just written (a note or a call), named as on the timeline.
  public async publicOne(event: IInternalNote | ICallLog): Promise<IPublicTimelineEvent> {
    const row = event.toObject() as AnyTimelineEvent;
    const names = await userService.namesByIds(row.actorUserId ? [row.actorUserId] : []);
    return this.toPublic(row, names);
  }

  // Ids of people in an event's data get their names next to them.
  private withNames(data: Record<string, unknown> | undefined, names: Map<string, string>) {
    if (!data) return data;
    const named: Record<string, unknown> = { ...data };
    for (const key of ["fromUserId", "toUserId", "assignedUserId"]) {
      const value = data[key];
      if (typeof value === "string") named[key.replace(/Id$/, "Name")] = names.get(value);
    }
    return named;
  }

  public toPublic(row: AnyTimelineEvent, names: Map<string, string>): IPublicTimelineEvent {
    const actorUserId = row.actorUserId ? String(row.actorUserId) : undefined;
    return {
      id: String(row._id),
      kind: row.kind,
      occurredAt: row.occurredAt,
      actorType: row.actorType,
      actorUserId,
      actorName: actorUserId ? names.get(actorUserId) : undefined,
      ...(row.kind === TimelineKind.SystemEvent && {
        eventType: row.eventType,
        data: this.withNames(row.data, names),
        relatedEntity: row.relatedEntity,
        relatedEntityId: row.relatedEntityId ? String(row.relatedEntityId) : undefined,
      }),
      ...(row.kind === TimelineKind.InternalNote && { body: row.body }),
      ...(row.kind === TimelineKind.Call && {
        call: { direction: row.direction!, outcome: row.outcome!, startedAt: row.startedAt!, durationSeconds: row.durationSeconds, notes: row.notes },
      }),
    };
  }
}

export const timelineService = new TimelineService();
