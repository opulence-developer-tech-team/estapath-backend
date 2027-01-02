import { Request, Response } from "express";
import { CustomRequest, IQueryId } from "../utils/interface";
import { ActorType, CookieName, MessageResponse, RequestSource } from "../utils/enum";
import { AppError, isDuplicateKeyError } from "../utils/error";
import { utils } from "../utils";
import { authUtil } from "../utils/auth";
import { requestContext } from "../utils/requestContext";
import { transactionUtil } from "../utils/transaction";
import { sendInvitationMail } from "../utils/email";
import config from "../config";
import { invitationService } from "./service";
import { InvitationStatus } from "./enum";
import { IAcceptInvitationInput, ICreateInvitationInput, IInvitation, IInvitationPreview, ITokenParams } from "./interface";
import { userService } from "../user/service";
import { User } from "../user/entity";
import { Role, UserStatus } from "../user/enum";
import { ROLE_LABELS } from "../user/constants";
import { organizationService } from "../organization/service";
import { OrganizationStatus } from "../organization/enum";
import { authService } from "../auth/service";
import { SessionPrincipalType } from "../session/enum";
import { auditEventService } from "../auditEvent/service";
import { AuditAction, AuditEntity } from "../auditEvent/enum";
import { unverifiedAccountService } from "../unverifiedAccount/service";
import { UnverifiedRemovalReason } from "../unverifiedAccount/enum";

// Opened by somebody who already has their own company (19 §D4, row 8).
const cantBeUsed = (organizationName = "the company") => `This email already has its own Estapath account, so the invitation can't be used. Ask ${organizationName} to invite another email.`;
const EMAIL_TAKEN = "This email already has an Estapath account.";
const LINK_UNUSABLE = "This invitation link has expired or was already used. Ask your organisation's owner for a new one.";

class InvitationController {
  public async createInvitation(req: CustomRequest, res: Response) {
    const body: ICreateInvitationInput = req.body;
    const inviter = req.user!;

    // Email is globally unique (Q13, correction 9). An unfinished sign-up is no
    // account; it stays until the invitation is accepted (19 §D9).
    if (await userService.hasAccount(body.email)) {
      throw new AppError(409, EMAIL_TAKEN);
    }
    if (await invitationService.findPendingByEmail(body.email)) {
      throw new AppError(409, "This email already has a pending invitation. Resend it instead.");
    }

    const { invitation, token } = await transactionUtil.run(async (session) => {
      const issued = await invitationService.createInvitation(
        {
          organizationId: inviter.organizationId,
          email: body.email,
          firstName: body.firstName || undefined,
          role: body.role,
          permissions: body.role === Role.OwnerAdmin ? [] : body.permissions,
          invitedBy: inviter._id,
        },
        session
      );
      await auditEventService.record(
        {
          action: AuditAction.InvitationCreated,
          entity: AuditEntity.Invitation,
          entityId: issued.invitation._id,
          details: { role: body.role, permissions: body.permissions },
        },
        session
      );
      return issued;
    });

    this.sendInvitation(invitation, token, req.organization!.name, `${inviter.firstName} ${inviter.lastName}`);

    return utils.customResponse({
      status: 201,
      res,
      message: MessageResponse.Success,
      description: `Invitation sent to ${invitation.email}.`,
      data: { invitation: invitationService.toPublic(invitation) },
    });
  }

  public async listPending(_req: CustomRequest, res: Response) {
    const invitations = await invitationService.listPending();
    return utils.customResponse({
      status: 200,
      res,
      message: MessageResponse.Success,
      description: "Invitations fetched successfully.",
      data: { invitations: invitations.map((invitation) => invitationService.toPublic(invitation)) },
    });
  }

  public async resendInvitation(req: CustomRequest, res: Response) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);
    const inviter = req.user!;

    const { invitation, token } = await transactionUtil.run(async (session) => {
      const existing = await invitationService.findById(id, session);
      if (!existing) throw new AppError(404, "Invitation not found.");
      if (existing.status !== InvitationStatus.Pending) throw new AppError(409, "Only pending invitations can be resent.");
      const issued = await invitationService.reissueToken(existing, session);
      await auditEventService.record(
        { action: AuditAction.InvitationResent, entity: AuditEntity.Invitation, entityId: existing._id },
        session
      );
      return issued;
    });

    this.sendInvitation(invitation, token, req.organization!.name, `${inviter.firstName} ${inviter.lastName}`);

    return utils.customResponse({
      status: 200,
      res,
      message: MessageResponse.Success,
      description: `A new link was sent to ${invitation.email}.`,
      data: { invitation: invitationService.toPublic(invitation) },
    });
  }

  public async revokeInvitation(req: CustomRequest, res: Response) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);

    const invitation = await transactionUtil.run(async (session) => {
      const existing = await invitationService.findById(id, session);
      if (!existing) throw new AppError(404, "Invitation not found.");
      if (existing.status !== InvitationStatus.Pending) throw new AppError(409, "Only pending invitations can be revoked.");
      await invitationService.revoke(existing, req.userId!, session);
      await auditEventService.record(
        { action: AuditAction.InvitationRevoked, entity: AuditEntity.Invitation, entityId: existing._id },
        session
      );
      return existing;
    });

    return utils.customResponse({
      status: 200,
      res,
      message: MessageResponse.Success,
      description: "Invitation revoked.",
      data: { invitation: invitationService.toPublic(invitation) },
    });
  }

  // Public: what the accept screen shows.
  public async previewInvitation(req: Request, res: Response) {
    const { token } = utils.input<ITokenParams>(res, RequestSource.Params);
    const invitation = await invitationService.findByToken(token);

    const accepted = Boolean(invitation && invitationService.recentlyAccepted(invitation));
    if (!invitation || (!invitationService.isUsable(invitation) && !accepted)) {
      throw new AppError(410, LINK_UNUSABLE);
    }

    // Only the link's holder reads this, and the link came to that email.
    const [organization, taken] = await Promise.all([organizationService.findById(invitation.organizationId), accepted ? false : userService.hasAccount(invitation.email)]);
    if (taken) throw new AppError(409, cantBeUsed(organization?.name));
    const data: IInvitationPreview = {
      email: invitation.email,
      firstName: invitation.firstName,
      role: invitation.role,
      organizationName: organization?.name ?? "",
      ...(accepted && { accepted }),
    };

    return utils.customResponse({
      status: 200,
      res,
      message: MessageResponse.Success,
      description: "Invitation found.",
      data: { invitation: data },
    });
  }

  // Public: set a password and join; signs the new user in.
  public async acceptInvitation(req: Request, res: Response) {
    const body: IAcceptInvitationInput = req.body;
    const invitation = await invitationService.findByToken(body.token);

    if (invitation && invitationService.recentlyAccepted(invitation)) return this.acceptAgain(req, res, invitation, body.password);
    if (!invitation || !invitationService.isUsable(invitation)) {
      throw new AppError(410, LINK_UNUSABLE);
    }

    const organization = await organizationService.findById(invitation.organizationId);
    if (!organization || organization.status === OrganizationStatus.Suspended) {
      throw new AppError(403, "This organisation's account is suspended.", MessageResponse.Suspended);
    }

    // Hashed before the transaction, so a retry doesn't hash again.
    const passwordHash = await authUtil.hashPassword(body.password);

    return requestContext.runInOrganization(invitation.organizationId, async () => {
      const join = () => transactionUtil.run(async (session) => {
        await organizationService.bumpTeamVersion(invitation.organizationId, session);
        // Checked again inside the transaction; the unique index on
        // User.email is the final guard. The link proves the inbox, so a
        // sign-up nobody finished gives way, with its password and code. The
        // removal itself asks that it is still unfinished (19 §D9).
        const existing = await userService.findForInvitation(invitation.email, session);
        if (existing && !(userService.isUnfinished(existing) && (await unverifiedAccountService.remove(existing, UnverifiedRemovalReason.TakenOver, session)))) {
          throw new AppError(409, cantBeUsed(organization.name));
        }

        const created = await userService.createUser(
          {
            organizationId: invitation.organizationId,
            firstName: body.firstName,
            lastName: body.lastName,
            email: invitation.email,
            passwordHash,
            role: invitation.role,
            permissions: invitation.permissions,
            // The link was emailed, so the address is proven.
            status: UserStatus.Active,
            emailVerified: true,
            invitedBy: invitation.invitedBy,
            ...(invitation.role === Role.SalesRep && { tourWaiting: true }),
          },
          session
        );

        const accepted = await invitationService.markAccepted(invitation._id, created._id, session);
        if (!accepted) throw new AppError(410, LINK_UNUSABLE);

        await auditEventService.record(
          {
            action: AuditAction.InvitationAccepted,
            entity: AuditEntity.Invitation,
            entityId: invitation._id,
            actorType: ActorType.User,
            actorId: created._id,
            details: { userId: String(created._id), role: invitation.role },
          },
          session
        );
        return created;
      });
      // Somebody signed up with the email in the same moment: once more, now
      // that their sign-up can be seen.
      const user = await join().catch((error) => {
        if (!isDuplicateKeyError(error)) throw error;
        return join();
      });

      await authService.startSession(req, res, SessionPrincipalType.User, user._id, user.organizationId);
      authUtil.clearGoogleCookie(res, CookieName.GoogleFinish);
      await userService.recordLogin(user);

      return utils.customResponse({
        status: 201,
        res,
        message: MessageResponse.Success,
        description: `Welcome to ${organization.name}!`,
        data: { user: userService.toPublic(user), organization: organizationService.toPublic(organization) },
      });
    });
  }

  // The same link and password again soon after it was accepted (the first
  // answer never arrived): sign that person in, as the first answer would
  // have. A different password is told the link was used, as before.
  private async acceptAgain(req: Request, res: Response, invitation: IInvitation, password: string) {
    const organization = await organizationService.findById(invitation.organizationId);
    if (!organization || organization.status === OrganizationStatus.Suspended) {
      throw new AppError(403, "This organisation's account is suspended.", MessageResponse.Suspended);
    }
    return requestContext.runInOrganization(invitation.organizationId, async () => {
      const user = await User.findById(invitation.acceptedUserId).select("+passwordHash");
      const matches = Boolean(user) && user!.status === UserStatus.Active && (await authUtil.comparePassword(password, user!.passwordHash));
      if (!matches) throw new AppError(410, LINK_UNUSABLE);

      await authService.startSession(req, res, SessionPrincipalType.User, user!._id, user!.organizationId);
      authUtil.clearGoogleCookie(res, CookieName.GoogleFinish);
      await userService.recordLogin(user!);
      return utils.customResponse({
        status: 201,
        res,
        message: MessageResponse.Success,
        description: `Welcome to ${organization.name}!`,
        data: { user: userService.toPublic(user!), organization: organizationService.toPublic(organization) },
      });
    });
  }

  private sendInvitation(invitation: IInvitation, token: string, organizationName: string, inviterName: string) {
    sendInvitationMail({
      email: invitation.email,
      organizationName,
      inviterName,
      roleLabel: ROLE_LABELS[invitation.role],
      acceptUrl: invitationService.acceptUrl(token),
      expiresInDays: config.auth.invitationTtlDays,
    });
  }
}

export const invitationController = new InvitationController();
