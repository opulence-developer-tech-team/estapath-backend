import { ClientSession } from "mongoose";
import { AuditEvent } from "./entity";
import { AuditScope } from "./enum";
import { IListAuditEventsQuery, IRecordAuditEventInput } from "./interface";
import { ActorType, ContextScope } from "../utils/enum";
import { requestContext } from "../utils/requestContext";

class AuditEventService {
  // Pass the transaction's session so the audit record commits or rolls back
  // with the change it describes.
  public async record(input: IRecordAuditEventInput, session?: ClientSession) {
    const context = requestContext.get();
    const scope =
      input.scope ??
      (input.organizationId || context?.scope === ContextScope.Organization ? AuditScope.Organization : AuditScope.Platform);

    const [event] = await AuditEvent.create(
      [
        {
          scope,
          organizationId: scope === AuditScope.Organization ? input.organizationId ?? context?.organizationId : undefined,
          actorType: input.actorType ?? context?.actorType ?? ActorType.System,
          actorId: input.actorId ?? context?.actorId,
          entity: input.entity,
          entityId: input.entityId,
          action: input.action,
          details: input.details,
          requestId: context?.requestId,
        },
      ],
      { session }
    );

    return event;
  }

  // Organisation requests only: the scope plugin adds the organisation.
  public async listForOrganization({ entity, limit, before }: IListAuditEventsQuery) {
    return AuditEvent.find({
      ...(entity && { entity }),
      ...(before && { createdAt: { $lt: before } }),
    })
      .sort({ createdAt: -1 })
      .limit(limit)
      .lean();
  }

  public async listPlatformEvents(limit: number) {
    return AuditEvent.find({ scope: AuditScope.Platform }).sort({ createdAt: -1 }).limit(limit).lean();
  }
}

export const auditEventService = new AuditEventService();
