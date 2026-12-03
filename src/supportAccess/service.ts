import { ClientSession, Types } from "mongoose";
import { SupportAccessGrant } from "./entity";
import { SupportGrantStatus } from "./enum";
import { ICreateSupportGrantRecord, ISupportAccessGrant, IPublicSupportGrant } from "./interface";
import { UnscopedReason } from "../utils/enum";

class SupportAccessService {
  public async createGrant(input: ICreateSupportGrantRecord, session?: ClientSession) {
    const [grant] = await SupportAccessGrant.create([input], { session });
    return grant;
  }

  public async listForOrganization() {
    return SupportAccessGrant.find().sort({ createdAt: -1 }).limit(50).lean();
  }

  public async findById(id: Types.ObjectId | string, session?: ClientSession) {
    return SupportAccessGrant.findById(id).session(session ?? null);
  }

  // In the organisation's context (runInOrganization): this admin's live grant.
  public async findActiveForAdmin(platformAdminId: Types.ObjectId) {
    return SupportAccessGrant.findOne({
      platformAdminId,
      revokedAt: { $exists: false },
      expiresAt: { $gt: new Date() },
    });
  }

  // Platform admin's own grants across organisations.
  public async listActiveForAdmin(platformAdminId: Types.ObjectId) {
    return SupportAccessGrant.find({ platformAdminId, revokedAt: { $exists: false }, expiresAt: { $gt: new Date() } })
      .sort({ expiresAt: 1 })
      .setOptions({ unscoped: UnscopedReason.PlatformAdminListing })
      .lean();
  }

  public async revoke(grant: ISupportAccessGrant, revokedBy: Types.ObjectId, session?: ClientSession) {
    grant.revokedAt = new Date();
    grant.revokedBy = revokedBy;
    return grant.save({ session });
  }

  public status(grant: Pick<ISupportAccessGrant, "revokedAt" | "expiresAt">): SupportGrantStatus {
    if (grant.revokedAt) return SupportGrantStatus.Revoked;
    return grant.expiresAt.getTime() > Date.now() ? SupportGrantStatus.Active : SupportGrantStatus.Expired;
  }

  public toPublic(
    grant: Pick<ISupportAccessGrant, "_id" | "organizationId" | "platformAdminId" | "scope" | "reason" | "expiresAt" | "revokedAt" | "createdAt">,
    platformAdminName?: string
  ): IPublicSupportGrant {
    return {
      id: String(grant._id),
      organizationId: String(grant.organizationId),
      platformAdminId: String(grant.platformAdminId),
      platformAdminName,
      scope: grant.scope,
      reason: grant.reason,
      status: this.status(grant),
      expiresAt: grant.expiresAt,
      revokedAt: grant.revokedAt,
      createdAt: grant.createdAt,
    };
  }
}

export const supportAccessService = new SupportAccessService();
