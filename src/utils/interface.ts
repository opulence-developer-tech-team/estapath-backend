import { Request, Response } from "express";
import { Types } from "mongoose";
import { ActorType, ContextScope, CookieName, MessageResponse, UnscopedReason } from "./enum";
import { SessionPrincipalType } from "../session/enum";
import { IUser } from "../user/interface";
import { IOrganization } from "../organization/interface";
import { IPlatformAdmin } from "../platformAdmin/interface";

// What the auth middleware attaches (as onaaga's CustomRequest).
export interface CustomRequest extends Request {
  userId?: Types.ObjectId;
  organizationId?: Types.ObjectId;
  sessionId?: Types.ObjectId;
  platformAdminId?: Types.ObjectId;
  user?: IUser;
  organization?: IOrganization;
  platformAdmin?: IPlatformAdmin;
}

export interface CustomHttpResponse {
  res: Response;
  status: number;
  message: MessageResponse;
  description: string;
  data: any;
}

export interface ISendEmail {
  receiverEmail: string;
  subject: string;
  emailTemplate: string;
  replyTo?: string;
}

export interface IOutboxEmail extends ISendEmail {
  sentAt: Date;
}

export interface IQueryId {
  id: string;
}

// The request context every query reads its organisation from (07 §1a).
export interface IRequestContext {
  requestId: string;
  scope: ContextScope;
  organizationId?: Types.ObjectId;
  actorType?: ActorType;
  actorId?: Types.ObjectId;
  // Support access: platform staff may read but never write.
  readOnly?: boolean;
}

// Mongoose query/aggregate options that the plugins read.
export interface IScopedQueryOptions {
  unscoped?: UnscopedReason;
  withDeleted?: boolean;
}

// The access JWT's claims.
export interface IAccessTokenPayload {
  sub: string;
  sid: string;
  org?: string;
  typ: SessionPrincipalType;
}

export interface ISessionTokens {
  accessToken: string;
  refreshToken: string;
}

export interface ISessionCookieNames {
  access: CookieName;
  refresh: CookieName;
  hint: CookieName;
  refreshPath: string;
}

// MongoDB driver errors (and LockConflictError) expose their labels this way.
export interface IErrorWithLabels {
  hasErrorLabel?: (label: string) => boolean;
}

export interface IOtpEmailInput {
  email: string;
  firstName: string;
  otp: string;
}

export interface IInvitationEmailInput {
  email: string;
  organizationName: string;
  inviterName: string;
  roleLabel: string;
  acceptUrl: string;
  expiresInDays: number;
}
