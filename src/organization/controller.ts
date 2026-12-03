import { Response } from "express";
import { CustomRequest } from "../utils/interface";
import { MessageResponse } from "../utils/enum";
import { utils } from "../utils";
import { transactionUtil } from "../utils/transaction";
import { organizationService } from "./service";
import { IUpdateOrganizationInput } from "./interface";
import { auditEventService } from "../auditEvent/service";
import { AuditAction, AuditEntity } from "../auditEvent/enum";

class OrganizationController {
  public async getCurrent(req: CustomRequest, res: Response) {
    return utils.customResponse({
      status: 200,
      res,
      message: MessageResponse.Success,
      description: "Organisation fetched successfully.",
      data: { organization: organizationService.toPublic(req.organization!) },
    });
  }

  public async updateCurrent(req: CustomRequest, res: Response) {
    const body: IUpdateOrganizationInput = req.body;
    const organization = req.organization!;

    // The currency is fixed from the first sale on (Phase 4).
    if (body.currency && body.currency !== organization.currency && organization.currencyLockedAt) {
      return utils.customResponse({
        status: 409,
        res,
        message: MessageResponse.Error,
        description: "The currency cannot change after the first sale.",
        data: null,
      });
    }

    const updated = await transactionUtil.run(async (session) => {
      const result = await organizationService.updateOrganization(organization._id, body, session);
      await auditEventService.record(
        { action: AuditAction.OrganizationUpdated, entity: AuditEntity.Organization, entityId: organization._id, details: { ...body } },
        session
      );
      return result;
    });

    return utils.customResponse({
      status: 200,
      res,
      message: MessageResponse.Success,
      description: "Organisation updated.",
      data: { organization: organizationService.toPublic(updated!) },
    });
  }
}

export const organizationController = new OrganizationController();
