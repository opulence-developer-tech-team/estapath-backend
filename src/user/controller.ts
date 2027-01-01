import { Response } from "express";
import { ClientSession } from "mongoose";
import { CustomRequest, IQueryId } from "../utils/interface";
import { AccountNotice, MessageResponse, RequestSource } from "../utils/enum";
import { sendAccountNoticeMail } from "../utils/email";
import { AppError } from "../utils/error";
import { utils } from "../utils";
import { transactionUtil } from "../utils/transaction";
import { userService } from "./service";
import { Role, UserStatus } from "./enum";
import { IChangePermissionsInput, IChangeRoleInput, IUser } from "./interface";
import { organizationService } from "../organization/service";
import { sessionService } from "../session/service";
import { SessionRevokedReason } from "../session/enum";
import { auditEventService } from "../auditEvent/service";
import { AuditAction, AuditEntity } from "../auditEvent/enum";

const LAST_OWNER = "Your organisation must keep at least one active Owner/Admin.";

class UserController {
  public async listTeam(_req: CustomRequest, res: Response) {
    const team = await userService.listTeam();

    return utils.customResponse({
      status: 200,
      res,
      message: MessageResponse.Success,
      description: "Team fetched successfully.",
      data: { users: team.map((user) => userService.toPublic(user)) },
    });
  }

  public async changeRole(req: CustomRequest, res: Response) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);
    const { role }: IChangeRoleInput = req.body;

    let googleTakenOff = false;
    const user = await transactionUtil.run(async (session) => {
      const member = await this.lockTeamAndLoad(req, id, session);
      googleTakenOff = false;
      if (member.role === role) return member;

      const previous = member.role;
      googleTakenOff = await userService.setRole(member, role, session);
      await this.assertOwnerRemains(session);
      await auditEventService.record(
        { action: AuditAction.UserRoleChanged, entity: AuditEntity.User, entityId: member._id, details: { from: previous, to: role } },
        session
      );
      if (googleTakenOff) await auditEventService.record({ action: AuditAction.UserGoogleTakenOff, entity: AuditEntity.User, entityId: member._id, details: { because: "role" } }, session);
      return member;
    });
    if (googleTakenOff) sendAccountNoticeMail({ email: user.email, firstName: user.firstName, notice: AccountNotice.GoogleTakenOff, timezone: req.organization!.timezone });

    return utils.customResponse({
      status: 200,
      res,
      message: MessageResponse.Success,
      description: "Role updated.",
      data: { user: userService.toPublic(user) },
    });
  }

  public async changePermissions(req: CustomRequest, res: Response) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);
    const { permissions }: IChangePermissionsInput = req.body;

    const user = await transactionUtil.run(async (session) => {
      const member = await this.lockTeamAndLoad(req, id, session);
      if (member.role === Role.OwnerAdmin) {
        throw new AppError(400, "Owner/Admins already have every permission.");
      }
      const previous = [...member.permissions];
      await userService.setPermissions(member, permissions, session);
      await auditEventService.record(
        {
          action: AuditAction.UserPermissionsChanged,
          entity: AuditEntity.User,
          entityId: member._id,
          details: { from: previous, to: member.permissions },
        },
        session
      );
      return member;
    });

    return utils.customResponse({
      status: 200,
      res,
      message: MessageResponse.Success,
      description: "Permissions updated.",
      data: { user: userService.toPublic(user) },
    });
  }

  // Deactivating signs the person out everywhere at once (Q18).
  public async deactivate(req: CustomRequest, res: Response) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);

    if (String(req.userId) === id) {
      throw new AppError(400, "You can't deactivate your own account.");
    }

    const user = await transactionUtil.run(async (session) => {
      const member = await this.lockTeamAndLoad(req, id, session);
      if (member.status === UserStatus.Deactivated) return member;

      await userService.setStatus(member, UserStatus.Deactivated, req.userId!, session);
      await this.assertOwnerRemains(session);
      const sessions = await sessionService.revokeAllForPrincipal(member._id, SessionRevokedReason.UserDeactivated, session);
      await auditEventService.record(
        { action: AuditAction.UserDeactivated, entity: AuditEntity.User, entityId: member._id, details: { sessionsRevoked: sessions } },
        session
      );
      return member;
    });

    return utils.customResponse({
      status: 200,
      res,
      message: MessageResponse.Success,
      description: "User deactivated and signed out everywhere.",
      data: { user: userService.toPublic(user) },
    });
  }

  public async reactivate(req: CustomRequest, res: Response) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);

    const user = await transactionUtil.run(async (session) => {
      const member = await this.lockTeamAndLoad(req, id, session);
      if (member.status !== UserStatus.Deactivated) return member;

      const status = member.emailVerified ? UserStatus.Active : UserStatus.PendingVerification;
      await userService.setStatus(member, status, req.userId!, session);
      await auditEventService.record(
        { action: AuditAction.UserReactivated, entity: AuditEntity.User, entityId: member._id },
        session
      );
      return member;
    });

    return utils.customResponse({
      status: 200,
      res,
      message: MessageResponse.Success,
      description: "User reactivated.",
      data: { user: userService.toPublic(user) },
    });
  }

  // Every team change takes the organisation's team lock first, then loads
  // the member inside the same transaction.
  private async lockTeamAndLoad(req: CustomRequest, id: string, session: ClientSession): Promise<IUser> {
    await organizationService.bumpTeamVersion(req.organizationId!, session);
    const member = await userService.findById(id, session);
    if (!member) throw new AppError(404, "User not found.");
    return member;
  }

  private async assertOwnerRemains(session: ClientSession) {
    if ((await userService.countActiveOwners(session)) === 0) {
      throw new AppError(409, LAST_OWNER);
    }
  }
}

export const userController = new UserController();
