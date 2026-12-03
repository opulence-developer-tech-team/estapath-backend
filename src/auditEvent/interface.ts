import { Document, Types } from "mongoose";
import { ActorType } from "../utils/enum";
import { AuditAction, AuditEntity, AuditScope } from "./enum";

export interface IAuditEvent extends Document {
  _id: Types.ObjectId;
  scope: AuditScope;
  organizationId?: Types.ObjectId;
  actorType: ActorType;
  actorId?: Types.ObjectId;
  entity: AuditEntity;
  entityId: Types.ObjectId;
  action: AuditAction;
  details?: Record<string, unknown>;
  requestId?: string;
  createdAt: Date;
}

// What a service passes; actor, request id and organisation default to the
// request context.
export interface IRecordAuditEventInput {
  action: AuditAction;
  entity: AuditEntity;
  entityId: Types.ObjectId;
  details?: Record<string, unknown>;
  scope?: AuditScope;
  organizationId?: Types.ObjectId;
  actorType?: ActorType;
  actorId?: Types.ObjectId;
}

export interface IListAuditEventsQuery {
  entity?: AuditEntity;
  limit: number;
  before?: Date;
}
