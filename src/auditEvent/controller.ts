import { Response } from "express";
import { CustomRequest } from "../utils/interface";
import { MessageResponse } from "../utils/enum";
import { utils } from "../utils";
import { auditEventService } from "./service";
import { AuditEntity } from "./enum";

class AuditEventController {
  public async list(req: CustomRequest, res: Response) {
    const { entity, limit, before } = req.query;
    const events = await auditEventService.listForOrganization({
      entity: entity as AuditEntity | undefined,
      limit: Math.min(Number(limit) || 50, 200),
      before: before ? new Date(String(before)) : undefined,
    });

    return utils.customResponse({
      status: 200,
      res,
      message: MessageResponse.Success,
      description: "Audit log fetched successfully.",
      data: { events },
    });
  }
}

export const auditEventController = new AuditEventController();
