import { ClientSession, Types } from "mongoose";
import { CallLog, ConversationMessage, InternalNote, SystemEvent, TimelineEvent } from "./entity";
import { CallOutcome, MAIN_TIMELINE_KINDS, MessageDirection, SystemEventType, TimelineActorType, TimelineKind } from "./enum";
import { ICallInput, ICallLog, IConversationMessage, IInternalNote, IPublicTimelineEvent, ISystemEvent, ISystemEventInput, ITimelineEvent, ITimelinePage } from "./interface";
import { requestContext } from "../utils/requestContext";
import { ActorType } from "../utils/enum";
import { IssuedReceipt } from "../issuedReceipt/entity";
import { IIssuedReceipt } from "../issuedReceipt/interface";
import { cursorUtil } from "../utils/cursor";
import { userService } from "../user/service";
import { transactionUtil } from "../utils/transaction";

type AnyTimelineEvent = ITimelineEvent & Partial<ISystemEvent> & Partial<Omit<IInternalNote, "kind">> & Partial<Omit<ICallLog, "direction">> & Partial<Omit<IConversationMessage, "direction">> & { direction?: ICallLog["direction"] | IConversationMessage["direction"] };

type Receipt = Pick<IIssuedReceipt, "_id" | "number" | "paymentId">;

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

  public async addMessage(input: Partial<IConversationMessage>, session: ClientSession) {
    const [message] = await ConversationMessage.create([input], { session });
    return message;
  }

  public async findMessage(filter: { _id?: Types.ObjectId | string; buyerId: Types.ObjectId; sendKey?: string }, session?: ClientSession) {
    return ConversationMessage.findOne(filter).session(session ?? null);
  }

  public async findCorrection(messageId: Types.ObjectId, session?: ClientSession) {
    return SystemEvent.exists({ eventType: SystemEventType.MessageMarkedNotSent, relatedEntityId: messageId }).session(session ?? null);
  }

  // The last time anything reached the buyer once this message is taken out:
  // what stood before it, or a call or message logged since for an earlier
  // time. Messages already corrected never count, nor any the buyer sent.
  public async lastContactWithout(buyerId: Types.ObjectId, message: IConversationMessage, session: ClientSession): Promise<Date | undefined> {
    const corrected = await SystemEvent.find({ buyerId, kind: TimelineKind.SystemEvent, eventType: SystemEventType.MessageMarkedNotSent }).select("relatedEntityId").session(session).lean<ISystemEvent[]>();
    const outIds = [message._id, ...corrected.map((event) => event.relatedEntityId!)];
    const [out, calls, sent] = [
      await ConversationMessage.find({ buyerId, _id: { $in: outIds } }).select("occurredAt before").session(session).lean<IConversationMessage[]>(),
      await CallLog.find({ buyerId, kind: TimelineKind.Call, outcome: CallOutcome.Answered }).sort({ occurredAt: -1 }).limit(1).select("occurredAt").session(session).lean<ICallLog[]>(),
      await ConversationMessage.find({ buyerId, kind: TimelineKind.ConversationMessage, direction: MessageDirection.Outbound, _id: { $nin: outIds } }).sort({ occurredAt: -1 }).limit(1).select("occurredAt").session(session).lean<IConversationMessage[]>(),
    ];
    // Before it may be another message that wasn't sent either: go further back.
    const taken = new Map(out.map((row) => [row.occurredAt.getTime(), row.before.lastContactAt]));
    let before = message.before.lastContactAt;
    while (before && taken.has(before.getTime())) before = taken.get(before.getTime());
    const times = [before, calls[0]?.occurredAt, sent[0]?.occurredAt].filter((at): at is Date => Boolean(at)).map((at) => at.getTime());
    return times.length ? new Date(Math.max(...times)) : undefined;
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
    const [rows, changes] = await Promise.all([
      TimelineEvent.find({ buyerId, kind: { $in: MAIN_TIMELINE_KINDS }, ...cursorUtil.before("occurredAt", cursor) })
        .sort({ occurredAt: -1, _id: -1 })
        .limit(limit + 1)
        .lean<AnyTimelineEvent[]>(),
      // Notes taken off, and messages corrected as not sent (15 §8.3).
      SystemEvent.find({ buyerId, kind: TimelineKind.SystemEvent, eventType: { $in: [SystemEventType.NoteHidden, SystemEventType.MessageMarkedNotSent] } })
        .select("eventType relatedEntityId occurredAt actorUserId")
        .lean<ISystemEvent[]>(),
    ]);
    const hiddenIds = new Set(changes.filter((event) => event.eventType === SystemEventType.NoteHidden).map((event) => String(event.relatedEntityId)));
    const notSent = new Map(changes.filter((event) => event.eventType === SystemEventType.MessageMarkedNotSent).map((event) => [String(event.relatedEntityId), event]));
    const pageRows = rows.slice(0, limit);
    const last = pageRows[pageRows.length - 1];
    const visible = pageRows.filter((row) => !(row.kind === TimelineKind.InternalNote && hiddenIds.has(String(row._id))));

    // People named on the page: who did it, and who an assignment was from and to.
    const userIds = new Set<string>();
    for (const row of visible) {
      if (row.actorUserId) userIds.add(String(row.actorUserId));
      const corrected = notSent.get(String(row._id));
      if (corrected?.actorUserId) userIds.add(String(corrected.actorUserId));
      for (const key of ["fromUserId", "toUserId", "assignedUserId"]) {
        const value = row.data?.[key];
        if (typeof value === "string" && Types.ObjectId.isValid(value)) userIds.add(value);
      }
    }
    const [names, receipts] = await Promise.all([userService.namesByIds([...userIds].map((id) => new Types.ObjectId(id))), this.receiptsOn(visible)]);
    return {
      events: visible.map((row) => this.toPublic(row, names, notSent.get(String(row._id)), receipts)),
      nextCursor: rows.length > limit && last ? cursorUtil.encode(last.occurredAt, last._id) : null,
    };
  }

  // One event just written (a note or a call), named as on the timeline.
  public async publicOne(event: IInternalNote | ICallLog | IConversationMessage): Promise<IPublicTimelineEvent> {
    const row = event.toObject() as AnyTimelineEvent;
    const names = await userService.namesByIds(row.actorUserId ? [row.actorUserId] : []);
    return this.toPublic(row, names);
  }

  // The receipts these events are about: read only when there is one.
  private async receiptsOn(rows: Pick<ITimelineEvent, "issuedReceiptId">[]) {
    const ids = [...new Set(rows.filter((row) => row.issuedReceiptId).map((row) => String(row.issuedReceiptId)))];
    const found = ids.length ? await IssuedReceipt.find({ _id: { $in: ids } }).select("number paymentId").lean<Receipt[]>() : [];
    return new Map(found.map((receipt) => [String(receipt._id), receipt]));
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

  public toPublic(row: AnyTimelineEvent, names: Map<string, string>, notSent?: Pick<ISystemEvent, "occurredAt" | "actorUserId">, receipts?: Map<string, Receipt>): IPublicTimelineEvent {
    const actorUserId = row.actorUserId ? String(row.actorUserId) : undefined;
    const receipt = row.issuedReceiptId && receipts?.get(String(row.issuedReceiptId));
    return {
      id: String(row._id),
      kind: row.kind,
      occurredAt: row.occurredAt,
      actorType: row.actorType,
      actorUserId,
      actorName: actorUserId ? names.get(actorUserId) : undefined,
      ...(receipt && { receipt: { id: String(receipt._id), number: receipt.number, paymentId: String(receipt.paymentId) } }),
      ...(row.kind === TimelineKind.SystemEvent && {
        eventType: row.eventType,
        data: this.withNames(row.data, names),
        relatedEntity: row.relatedEntity,
        relatedEntityId: row.relatedEntityId ? String(row.relatedEntityId) : undefined,
      }),
      ...(row.kind === TimelineKind.InternalNote && { body: row.body }),
      ...(row.kind === TimelineKind.Call && {
        call: { direction: row.direction as ICallLog["direction"], outcome: row.outcome!, startedAt: row.startedAt!, durationSeconds: row.durationSeconds, notes: row.notes },
      }),
      ...(row.kind === TimelineKind.ConversationMessage && {
        message: {
          channel: row.channel!,
          purpose: row.purpose!,
          body: row.body!,
          status: row.deliveryStatus!,
          draftSource: row.draftSource!,
          edited: Boolean(row.edited),
          ...(row.buyerAsked && { buyerAsked: true }),
          ...(row.statementOn && { statementOn: row.statementOn }),
          ...(notSent && { notSent: { at: notSent.occurredAt, by: notSent.actorUserId && names.get(String(notSent.actorUserId)) } }),
        },
      }),
    };
  }
}

export const timelineService = new TimelineService();
