import { ClientSession, Types } from "mongoose";
import { AuditEvent } from "./entity";
import { Payment } from "../payment/entity";
import { AuditAction, AuditEntity, AuditScope } from "./enum";
import {
  IAuditActorNames,
  IAuditCursor,
  IAuditEvent,
  IAuditPaymentAmount,
  IListAuditEventsQuery,
  IPublicAuditEvent,
  IRecordAuditEventInput,
} from "./interface";
import { ActorType, ContextScope } from "../utils/enum";
import { requestContext } from "../utils/requestContext";
import { transactionUtil } from "../utils/transaction";
import { userService } from "../user/service";
import { platformAdminService } from "../platformAdmin/service";
import { invitationService } from "../invitation/service";
import { buyerService } from "../buyer/service";

// The entries about a payment that don't hold its amount.
const WITHOUT_AMOUNT = [AuditAction.PaymentConfirmed, AuditAction.PaymentRejected, AuditAction.PaymentVerificationCorrected];

// Written once for each plot, however many are added in one save, and for each payment.
const OFTEN = [AuditAction.UnitCreated, AuditAction.PaymentRecorded];

class AuditEventService {
  // Pass the transaction's session so the audit record commits or rolls back
  // with the change it describes.
  // Inside a transaction the event is written with the transaction's other
  // events, in one insert just before it commits (A3); the content is the same.
  public async record(input: IRecordAuditEventInput, session?: ClientSession) {
    const event = { _id: new Types.ObjectId(), ...this.build(input) };
    if (transactionUtil.insertAtEnd(session, AuditEvent, [event])) return event;
    const [created] = await AuditEvent.create([event], { session });
    return created;
  }

  // Several events of one change in a single insert (one round trip).
  public async recordMany(inputs: IRecordAuditEventInput[], session?: ClientSession) {
    const events = inputs.map((input) => ({ _id: new Types.ObjectId(), ...this.build(input) }));
    if (transactionUtil.insertAtEnd(session, AuditEvent, events)) return events;
    return AuditEvent.insertMany(events, { session });
  }

  private build(input: IRecordAuditEventInput) {
    const context = requestContext.get();
    const scope =
      input.scope ??
      (input.organizationId || context?.scope === ContextScope.Organization ? AuditScope.Organization : AuditScope.Platform);

    return {
      scope,
      organizationId: scope === AuditScope.Organization ? input.organizationId ?? context?.organizationId : undefined,
      actorType: input.actorType ?? context?.actorType ?? ActorType.System,
      actorId: input.actorId ?? context?.actorId,
      entity: input.entity,
      entityId: input.entityId,
      action: input.action,
      details: input.details,
      requestId: context?.requestId,
    };
  }

  // One entry of this organisation's, or null.
  public async findOne(match: { _id: string; action: AuditAction; entityId: Types.ObjectId }, session?: ClientSession) {
    return AuditEvent.findOne(match).session(session ?? null).lean<IAuditEvent>();
  }

  // When each of these first happened in the organisation in the context,
  // between two times. What can be there hundreds of times is looked up one by
  // one; the rest, a few lines each, in one read.
  public async firstTimes(actions: AuditAction[], from: Date, until: Date) {
    const createdAt = { $gte: from, $lt: until };
    const few = actions.filter((action) => !OFTEN.includes(action));
    const [lines, ...often] = await Promise.all([
      AuditEvent.find({ createdAt, action: { $in: few }, $nor: [{ action: AuditAction.ImportCompleted, "details.payments": 0 }] })
        .sort({ createdAt: 1 })
        .select("action createdAt")
        .batchSize(1_000)
        .lean(),
      ...actions.filter((action) => OFTEN.includes(action)).map((action) => AuditEvent.findOne({ createdAt, action }).sort({ createdAt: 1 }).select("action createdAt").lean()),
    ]);
    const times = new Map<AuditAction, Date>();
    for (const line of [...lines, ...often]) if (line && !times.has(line.action)) times.set(line.action, line.createdAt);
    return times;
  }

  // Organisation requests only: the scope plugin adds the organisation.
  public async listForOrganization(query: IListAuditEventsQuery) {
    return this.page({}, query);
  }

  public async listPlatformEvents(query: IListAuditEventsQuery) {
    return this.page({ scope: AuditScope.Platform }, query);
  }

  // Who acted, so the caller can look their names up.
  private actorIds(events: Pick<IAuditEvent, "actorType" | "actorId">[], actorType: ActorType) {
    const ids = events.filter((event) => event.actorType === actorType && event.actorId).map((event) => String(event.actorId));
    return [...new Set(ids)].map((id) => new Types.ObjectId(id));
  }

  // A page of events with names: who acted, and who it was about. People and
  // invitations are looked up in the organisation in the context, so
  // platform events (no organisation) get staff names only.
  public async withNames(events: IAuditEvent[], inOrganization: boolean): Promise<IPublicAuditEvent[]> {
    const userIds = [...this.actorIds(events, ActorType.User), ...this.entityIds(events, AuditEntity.User), ...this.baselinePeople(events)];
    // Read side by side: one round trip of waiting, not three.
    const [users, platformAdmins, invitations, buyers, payments] = await Promise.all([
      inOrganization ? userService.namesByIds(userIds) : new Map<string, string>(),
      platformAdminService.namesByIds([...this.actorIds(events, ActorType.PlatformAdmin), ...this.namedStaff(events)]),
      inOrganization ? invitationService.emailsByIds(this.entityIds(events, AuditEntity.Invitation)) : new Map<string, string>(),
      // Buyers' names are never stored in audit details (personal data).
      inOrganization ? buyerService.namesByIds([...this.entityIds(events, AuditEntity.Buyer), ...this.inspectionBuyerIds(events)]) : new Map<string, string>(),
      this.paymentAmounts(inOrganization ? events : []),
    ]);
    const names: IAuditActorNames = { users, platformAdmins, invitations, buyers, payments };
    return events.map((event) => this.toPublic(event, names));
  }

  public toPublic(event: IAuditEvent, names: IAuditActorNames): IPublicAuditEvent {
    const actorId = event.actorId ? String(event.actorId) : undefined;
    const actorName =
      actorId && event.actorType === ActorType.User
        ? names.users.get(actorId)
        : actorId && event.actorType === ActorType.PlatformAdmin
          ? names.platformAdmins.get(actorId)
          : undefined;
    return {
      id: String(event._id),
      scope: event.scope,
      organizationId: event.organizationId ? String(event.organizationId) : undefined,
      action: event.action,
      entity: event.entity,
      entityId: String(event.entityId),
      actorType: event.actorType,
      actorId,
      actorName,
      subjectName:
        event.entity === AuditEntity.User
          ? names.users.get(String(event.entityId))
          : event.entity === AuditEntity.Invitation
            ? names.invitations.get(String(event.entityId))
            : event.entity === AuditEntity.Buyer
              ? names.buyers.get(String(event.entityId))
            : event.entity === AuditEntity.Inspection && typeof event.details?.buyerId === "string"
              ? names.buyers.get(event.details.buyerId)
            : event.entity === AuditEntity.MetricBaseline && typeof event.details?.userId === "string"
              ? names.users.get(event.details.userId)
            : event.entity === AuditEntity.SupportAccess && typeof event.details?.platformAdminId === "string"
              ? names.platformAdmins.get(event.details.platformAdminId)
              : undefined,
      payment: event.entity === AuditEntity.Payment ? names.payments.get(String(event.entityId)) : undefined,
      details: event.details,
      createdAt: event.createdAt,
    };
  }

  private async paymentAmounts(events: Pick<IAuditEvent, "action" | "entity" | "entityId">[]) {
    const ids = this.entityIds(events.filter((event) => WITHOUT_AMOUNT.includes(event.action)), AuditEntity.Payment);
    const rows = ids.length ? await Payment.find({ _id: { $in: ids } }).select("amountMinor currency").lean() : [];
    return new Map(rows.map(({ _id, amountMinor, currency }): [string, IAuditPaymentAmount] => [String(_id), { amountMinor, currency }]));
  }

  // The person an earlier month's figures were typed for.
  private baselinePeople(events: Pick<IAuditEvent, "entity" | "details">[]) {
    return events.flatMap((event) => (event.entity === AuditEntity.MetricBaseline && typeof event.details?.userId === "string" ? [new Types.ObjectId(event.details.userId)] : []));
  }

  // The staff member a support grant names.
  private namedStaff(events: Pick<IAuditEvent, "entity" | "details">[]) {
    const ids = events
      .filter((event) => event.entity === AuditEntity.SupportAccess && typeof event.details?.platformAdminId === "string")
      .map((event) => String(event.details!.platformAdminId));
    return [...new Set(ids)].filter((id) => Types.ObjectId.isValid(id)).map((id) => new Types.ObjectId(id));
  }

  // An inspection's buyer, named like a buyer (their name is never stored).
  private inspectionBuyerIds(events: Pick<IAuditEvent, "entity" | "details">[]) {
    const ids = events
      .filter((event) => event.entity === AuditEntity.Inspection && typeof event.details?.buyerId === "string" && Types.ObjectId.isValid(event.details.buyerId))
      .map((event) => String(event.details!.buyerId));
    return [...new Set(ids)].map((id) => new Types.ObjectId(id));
  }

  private entityIds(events: Pick<IAuditEvent, "entity" | "entityId">[], entity: AuditEntity) {
    const ids = events.filter((event) => event.entity === entity).map((event) => String(event.entityId));
    return [...new Set(ids)].map((id) => new Types.ObjectId(id));
  }

  // Newest first. The cursor holds the time and id of the last event shown,
  // so events written in the same millisecond are never skipped.
  private async page(filter: Record<string, unknown>, { entity, limit, cursor }: IListAuditEventsQuery) {
    const after = cursor ? this.parseCursor(cursor) : undefined;
    const rows = await AuditEvent.find({
      ...filter,
      ...(entity && { entity }),
      ...(after && {
        $or: [{ createdAt: { $lt: after.createdAt } }, { createdAt: after.createdAt, _id: { $lt: after.id } }],
      }),
    })
      .sort({ createdAt: -1, _id: -1 })
      .limit(limit + 1)
      .lean<IAuditEvent[]>();

    const events = rows.slice(0, limit);
    const last = events[events.length - 1];
    const nextCursor = rows.length > limit && last ? `${last.createdAt.getTime()}_${String(last._id)}` : null;
    return { events, nextCursor };
  }

  private parseCursor(cursor: string): IAuditCursor {
    const [time, id] = cursor.split("_");
    return { createdAt: new Date(Number(time)), id: new Types.ObjectId(id) };
  }
}

export const auditEventService = new AuditEventService();
