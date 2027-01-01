import { ClientSession, Types } from "mongoose";
import { Invitation } from "./entity";
import { InvitationStatus } from "./enum";
import { ICreateInvitationRecord, IInvitation, IIssuedInvitation, IPublicInvitation } from "./interface";
import { Organization } from "../organization/entity";
import { authUtil } from "../utils/auth";
import { utils } from "../utils";
import { UnscopedReason } from "../utils/enum";
import config from "../config";

class InvitationService {
  public async createInvitation(input: ICreateInvitationRecord, session?: ClientSession): Promise<IIssuedInvitation> {
    const token = authUtil.randomToken();
    const [invitation] = await Invitation.create(
      [
        {
          ...input,
          tokenHash: authUtil.sha256(token),
          expiresAt: utils.addDays(new Date(), config.auth.invitationTtlDays),
        },
      ],
      { session }
    );
    return { invitation, token };
  }

  // A new link replaces the old one (the old link stops working).
  public async reissueToken(invitation: IInvitation, session?: ClientSession): Promise<IIssuedInvitation> {
    const token = authUtil.randomToken();
    invitation.tokenHash = authUtil.sha256(token);
    invitation.expiresAt = utils.addDays(new Date(), config.auth.invitationTtlDays);
    await invitation.save({ session });
    return { invitation, token };
  }

  // The link itself identifies it.
  public async findByToken(token: string) {
    return Invitation.findOne({ tokenHash: authUtil.sha256(token) }).setOptions({
      unscoped: UnscopedReason.InvitationAcceptance,
    });
  }

  // The newest invitation waiting for this email, in any organisation, with
  // that organisation's name: only for somebody Google proved has the email.
  public async findWaitingForEmail(email: string, session?: ClientSession): Promise<{ companyName: string } | null> {
    const [row] = await Invitation.aggregate<{ organizationRows: { name: string }[] }>([
      { $match: { email, status: InvitationStatus.Pending, expiresAt: { $gt: new Date() } } },
      { $sort: { createdAt: -1 } },
      { $limit: 1 },
      { $lookup: { from: Organization.collection.collectionName, localField: "organizationId", foreignField: "_id", as: "organizationRows" } },
    ])
      .option({ unscoped: UnscopedReason.GoogleSignIn })
      .session(session ?? null);
    return row?.organizationRows[0] ? { companyName: row.organizationRows[0].name } : null;
  }

  public async findById(id: Types.ObjectId | string, session?: ClientSession) {
    return Invitation.findById(id).session(session ?? null);
  }

  public async findPendingByEmail(email: string, session?: ClientSession) {
    return Invitation.findOne({ email, status: InvitationStatus.Pending }).session(session ?? null);
  }

  // Scoped: every invitation of the organisation in the context.
  public async deleteAll(session: ClientSession) {
    await Invitation.deleteMany({}, { session });
  }

  // Emails for the activity log (this organisation's invitations only).
  public async emailsByIds(ids: Types.ObjectId[]) {
    if (ids.length === 0) return new Map<string, string>();
    const invitations = await Invitation.find({ _id: { $in: ids } }).select("email").lean();
    return new Map(invitations.map((invitation) => [String(invitation._id), invitation.email]));
  }

  public async listPending() {
    return Invitation.find({ status: InvitationStatus.Pending }).sort({ createdAt: -1 }).lean();
  }

  // Conditional, so a link can be used once even if clicked twice at once.
  public async markAccepted(id: Types.ObjectId, userId: Types.ObjectId, session: ClientSession) {
    return Invitation.findOneAndUpdate(
      { _id: id, status: InvitationStatus.Pending, expiresAt: { $gt: new Date() } },
      { $set: { status: InvitationStatus.Accepted, acceptedAt: new Date(), acceptedUserId: userId } },
      { returnDocument: "after", session }
    );
  }

  public async revoke(invitation: IInvitation, revokedBy: Types.ObjectId, session?: ClientSession) {
    invitation.status = InvitationStatus.Revoked;
    invitation.revokedAt = new Date();
    invitation.revokedBy = revokedBy;
    return invitation.save({ session });
  }

  // Accepted within the repeat window: the same link and password sign the
  // person in again instead of "already used" (A1).
  public recentlyAccepted(invitation: Pick<IInvitation, "status" | "acceptedAt" | "acceptedUserId">) {
    return (
      invitation.status === InvitationStatus.Accepted &&
      Boolean(invitation.acceptedUserId) &&
      Boolean(invitation.acceptedAt) &&
      invitation.acceptedAt!.getTime() > Date.now() - config.auth.repeatWindowMinutes * 60_000
    );
  }

  public isUsable(invitation: Pick<IInvitation, "status" | "expiresAt">) {
    return invitation.status === InvitationStatus.Pending && invitation.expiresAt.getTime() > Date.now();
  }

  public acceptUrl(token: string) {
    return `${config.app.appUrl}/accept-invite?token=${encodeURIComponent(token)}`;
  }

  public toPublic(invitation: Pick<IInvitation, "_id" | "email" | "firstName" | "role" | "permissions" | "status" | "expiresAt" | "createdAt">): IPublicInvitation {
    return {
      id: String(invitation._id),
      email: invitation.email,
      firstName: invitation.firstName,
      role: invitation.role,
      permissions: invitation.permissions,
      status: invitation.status,
      expiresAt: invitation.expiresAt,
      isExpired: invitation.expiresAt.getTime() <= Date.now(),
      createdAt: invitation.createdAt,
    };
  }
}

export const invitationService = new InvitationService();
