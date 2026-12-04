import { Response } from "express";
import { Types } from "mongoose";
import { CustomRequest, IQueryId } from "../utils/interface";
import { MessageResponse, RequestSource } from "../utils/enum";
import { AppError } from "../utils/error";
import { utils } from "../utils";
import { transactionUtil } from "../utils/transaction";
import { supportAccessService } from "./service";
import { ICreateSupportGrantInput } from "./interface";
import { platformAdminService } from "../platformAdmin/service";
import { auditEventService } from "../auditEvent/service";
import { AuditAction, AuditEntity } from "../auditEvent/enum";

class SupportAccessController {
  // Platform staff an Owner/Admin can choose from.
  public async listStaff(_req: CustomRequest, res: Response) {
    return utils.customResponse({
      status: 200,
      res,
      message: MessageResponse.Success,
      description: "Support staff fetched successfully.",
      data: { staff: await platformAdminService.listActiveStaff() },
    });
  }

  public async listGrants(_req: CustomRequest, res: Response) {
    const [grants, staff] = await Promise.all([supportAccessService.listForOrganization(), platformAdminService.listActiveStaff()]);
    const names = new Map(staff.map((member) => [member.id, member.name]));

    return utils.customResponse({
      status: 200,
      res,
      message: MessageResponse.Success,
      description: "Support access fetched successfully.",
      data: { grants: grants.map((grant) => supportAccessService.toPublic(grant, names.get(String(grant.platformAdminId)))) },
    });
  }

  public async createGrant(req: CustomRequest, res: Response) {
    const body: ICreateSupportGrantInput = req.body;

    if (!(await platformAdminService.isActive(body.platformAdminId))) {
      throw new AppError(404, "That support staff member was not found.");
    }

    const grant = await transactionUtil.run(async (session) => {
      const created = await supportAccessService.createGrant(
        {
          platformAdminId: new Types.ObjectId(body.platformAdminId),
          reason: body.reason,
          grantedBy: req.userId!,
          expiresAt: utils.addHours(new Date(), body.durationHours!),
        },
        session
      );
      await auditEventService.record(
        {
          action: AuditAction.SupportAccessGranted,
          entity: AuditEntity.SupportAccess,
          entityId: created._id,
          details: { platformAdminId: body.platformAdminId, hours: body.durationHours, reason: body.reason },
        },
        session
      );
      return created;
    });

    return utils.customResponse({
      status: 201,
      res,
      message: MessageResponse.Success,
      description: "Support access granted.",
      data: { grant: supportAccessService.toPublic(grant) },
    });
  }

  public async revokeGrant(req: CustomRequest, res: Response) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);

    const grant = await transactionUtil.run(async (session) => {
      const existing = await supportAccessService.findById(id, session);
      if (!existing) throw new AppError(404, "Grant not found.");
      if (existing.revokedAt) return existing;
      await supportAccessService.revoke(existing, req.userId!, session);
      await auditEventService.record(
        { action: AuditAction.SupportAccessRevoked, entity: AuditEntity.SupportAccess, entityId: existing._id },
        session
      );
      return existing;
    });

    return utils.customResponse({
      status: 200,
      res,
      message: MessageResponse.Success,
      description: "Support access revoked.",
      data: { grant: supportAccessService.toPublic(grant) },
    });
  }

  // Every grant, revocation and support request, for the organisation to see.
  public async listActivity(_req: CustomRequest, res: Response) {
    const { events } = await auditEventService.listForOrganization({ entity: AuditEntity.SupportAccess, limit: 100 });
    return utils.customResponse({
      status: 200,
      res,
      message: MessageResponse.Success,
      description: "Support activity fetched successfully.",
      data: { events: await auditEventService.withNames(events, true) },
    });
  }
}

export const supportAccessController = new SupportAccessController();
