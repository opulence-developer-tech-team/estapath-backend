import { Request, Response } from "express";
import Joi from "joi";
import { Types } from "mongoose";
import { AccountNotice, ActorType, ContextScope, CookieName, MessageResponse, UnscopedReason, SignUpNotice } from "./enum";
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

// The schemas a route accepts. A part left out must be empty: unknown keys
// anywhere are refused.
export interface IRequestSchemas {
  body?: Joi.ObjectSchema;
  query?: Joi.ObjectSchema;
  params?: Joi.ObjectSchema;
}

// The validated request, kept in res.locals.input. Controllers read query
// and params from here, never from req.query or req.params.
export interface IValidatedInput {
  body: Record<string, unknown>;
  query: Record<string, unknown>;
  params: Record<string, unknown>;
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
  // Database round trips of this request (development; config.db.monitorCommands).
  db?: IDbStats;
  // Writes: the time (epoch ms) after which nothing more may be committed,
  // shorter than the browser's wait (A1, 14 December).
  deadline?: number;
  // When the request reached the server.
  arrivedAt?: number;
  // The organisation as the sign-in check loaded it, so a request reads it
  // once (A3). Used only while organizationId is still the same.
  organization?: IOrganization;
}

// One request's database round trips and the time spent waiting on them.
export interface IDbStats {
  queries: number;
  timeMs: number;
  commands: string[];
}

// Mongoose query/aggregate options that the plugins read.
export interface IScopedQueryOptions {
  unscoped?: UnscopedReason;
  withDeleted?: boolean;
  // Buyers whose personal details were removed (18 §E4a).
  withRemoved?: boolean;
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

export interface IAccountNoticeInput {
  email: string;
  firstName: string;
  notice: AccountNotice;
  // The company's, for the time in the email.
  timezone: string;
}

export interface ISignUpNoticeInput {
  email: string;
  firstName: string;
  notice: SignUpNotice;
}

export interface IInvitationEmailInput {
  email: string;
  organizationName: string;
  inviterName: string;
  roleLabel: string;
  acceptUrl: string;
  expiresInDays: number;
}
