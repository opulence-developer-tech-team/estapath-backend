import { Document, Types } from "mongoose";
import { RefreshOutcome, SessionPrincipalType, SessionRevokedReason } from "./enum";

export interface ISession extends Document {
  _id: Types.ObjectId;
  principalType: SessionPrincipalType;
  principalId: Types.ObjectId;
  organizationId?: Types.ObjectId;
  refreshTokenHash: string;
  previousRefreshTokenHash?: string;
  rotatedAt?: Date;
  userAgent?: string;
  ipHash?: string;
  lastUsedAt: Date;
  expiresAt: Date;
  revokedAt?: Date;
  revokedReason?: SessionRevokedReason;
  createdAt: Date;
  updatedAt: Date;
}

export interface ICreateSessionInput {
  principalType: SessionPrincipalType;
  principalId: Types.ObjectId;
  organizationId?: Types.ObjectId;
  userAgent?: string;
  ip?: string;
}

// A new session or a rotation: the plain refresh token goes to the cookie,
// only its hash is stored.
export interface IIssuedSession {
  session: ISession;
  refreshToken: string;
}

export interface IRefreshResult {
  outcome: RefreshOutcome;
  issued?: IIssuedSession;
  // Set when a replayed token revoked its session (for the audit log).
  revokedSession?: ISession;
}
