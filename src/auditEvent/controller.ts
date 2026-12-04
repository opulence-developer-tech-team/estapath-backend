import { Response } from "express";
import { CustomRequest } from "../utils/interface";
import { MessageResponse, RequestSource } from "../utils/enum";
import { utils } from "../utils";
import { auditEventService } from "./service";
import { IListAuditEventsQuery } from "./interface";

class AuditEventController {
  public async list(req: CustomRequest, res: Response) {
    const { entity, limit, before } = utils.input<IListAuditEventsQuery>(res, RequestSource.Query);
    const events = await auditEventService.listForOrganization({ entity, limit, before });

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
