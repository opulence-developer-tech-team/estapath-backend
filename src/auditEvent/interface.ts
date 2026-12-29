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

// cursor: "<createdAt ms>_<id>" of the last event on the previous page.
export interface IListAuditEventsQuery {
  entity?: AuditEntity;
  limit: number;
  cursor?: string;
}

export interface IAuditCursor {
  createdAt: Date;
  id: Types.ObjectId;
}

// Names for a page of events: people who acted, and who or what it was about.
export interface IAuditActorNames {
  users: Map<string, string>;
  platformAdmins: Map<string, string>;
  invitations: Map<string, string>;
  buyers: Map<string, string>;
  payments: Map<string, IAuditPaymentAmount>;
}

export interface IAuditPaymentAmount {
  amountMinor: number;
  currency: string;
}

export interface IPublicAuditEvent {
  id: string;
  scope: AuditScope;
  organizationId?: string;
  action: AuditAction;
  entity: AuditEntity;
  entityId: string;
  actorType: ActorType;
  actorId?: string;
  actorName?: string;
  // Who the event is about: a team member, an invitation's email, or the
  // staff member a support grant names (organisation log only).
  subjectName?: string;
  // How much a confirmed, rejected or corrected payment was: the entry
  // doesn't hold it, so it is read from the payment, which never changes it.
  payment?: IAuditPaymentAmount;
  details?: Record<string, unknown>;
  createdAt: Date;
}

export interface IAuditEventPage {
  events: IPublicAuditEvent[];
  nextCursor: string | null;
}
