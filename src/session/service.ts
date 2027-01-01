import { ClientSession, Types } from "mongoose";
import { Session } from "./entity";
import { RefreshOutcome, SessionPrincipalType, SessionRevokedReason } from "./enum";
import { ICreateSessionInput, IIssuedSession, IRefreshResult } from "./interface";
import { authUtil } from "../utils/auth";
import { utils } from "../utils";
import config from "../config";

class SessionService {
  public async createSession(input: ICreateSessionInput, session?: ClientSession): Promise<IIssuedSession> {
    const refreshToken = authUtil.randomToken();
    const now = new Date();

    const [created] = await Session.create(
      [
        {
          principalType: input.principalType,
          principalId: input.principalId,
          organizationId: input.organizationId,
          refreshTokenHash: authUtil.sha256(refreshToken),
          userAgent: input.userAgent?.slice(0, 300),
          ipHash: input.ip ? authUtil.keyedHash(input.ip) : undefined,
          lastUsedAt: now,
          expiresAt: utils.addDays(now, config.auth.refreshTtlDays),
        },
      ],
      { session }
    );

    return { session: created, refreshToken };
  }

  public async findActiveById(id: Types.ObjectId | string, principalType: SessionPrincipalType) {
    return Session.findOne({
      _id: id,
      principalType,
      revokedAt: { $exists: false },
      expiresAt: { $gt: new Date() },
    });
  }

  /**
   * Rotates the refresh token (Q11): the presented token is replaced, and
   * remembered as the previous one. Presenting the previous token again is
   * either a second tab racing this one (inside the grace window) or a
   * stolen token being replayed, which revokes the session.
   */
  public async rotate(presentedToken: string, principalType: SessionPrincipalType): Promise<IRefreshResult> {
    const presentedHash = authUtil.sha256(presentedToken);
    const now = new Date();
    const newToken = authUtil.randomToken();

    // Conditional on the presented hash, so two refreshes with the same
    // token cannot both rotate.
    const rotated = await Session.findOneAndUpdate(
      {
        refreshTokenHash: presentedHash,
        principalType,
        revokedAt: { $exists: false },
        expiresAt: { $gt: now },
      },
      {
        $set: {
          refreshTokenHash: authUtil.sha256(newToken),
          previousRefreshTokenHash: presentedHash,
          rotatedAt: now,
          lastUsedAt: now,
          // Rolling expiry (Q18).
          expiresAt: utils.addDays(now, config.auth.refreshTtlDays),
        },
      },
      { returnDocument: "after" }
    );

    if (rotated) {
      return { outcome: RefreshOutcome.Rotated, issued: { session: rotated, refreshToken: newToken } };
    }

    const replayed = await Session.findOne({ previousRefreshTokenHash: presentedHash, principalType });
    if (!replayed || replayed.revokedAt) return { outcome: RefreshOutcome.Invalid };

    const sinceRotation = utils.secondsUntil(replayed.rotatedAt, config.auth.refreshGraceSeconds);
    if (sinceRotation > 0) return { outcome: RefreshOutcome.Concurrent };

    await this.revoke(replayed._id, SessionRevokedReason.ReuseDetected);
    return { outcome: RefreshOutcome.ReuseDetected, revokedSession: replayed };
  }

  public async revoke(id: Types.ObjectId, reason: SessionRevokedReason, session?: ClientSession) {
    await Session.updateOne(
      { _id: id, revokedAt: { $exists: false } },
      { $set: { revokedAt: new Date(), revokedReason: reason } },
      { session }
    );
  }

  public async revokeByRefreshToken(presentedToken: string, reason: SessionRevokedReason) {
    await Session.updateOne(
      { refreshTokenHash: authUtil.sha256(presentedToken), revokedAt: { $exists: false } },
      { $set: { revokedAt: new Date(), revokedReason: reason } }
    );
  }

  public async deleteAllForPrincipal(principalId: Types.ObjectId, session?: ClientSession) {
    await Session.deleteMany({ principalId }, { session });
  }

  // All of them, or all but the one that asks (`except`).
  public async revokeAllForPrincipal(principalId: Types.ObjectId, reason: SessionRevokedReason, session?: ClientSession, except?: Types.ObjectId) {
    const result = await Session.updateMany(
      { principalId, revokedAt: { $exists: false }, ...(except && { _id: { $ne: except } }) },
      { $set: { revokedAt: new Date(), revokedReason: reason } },
      { session }
    );
    return result.modifiedCount;
  }
}

export const sessionService = new SessionService();
