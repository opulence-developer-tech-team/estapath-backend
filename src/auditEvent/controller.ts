import { Response } from "express";
import { CustomRequest } from "../utils/interface";
import { MessageResponse, RequestSource } from "../utils/enum";
import { utils } from "../utils";
import { auditEventService } from "./service";
import { IAuditEventPage, IListAuditEventsQuery } from "./interface";

class AuditEventController {
  // The organisation's activity log, newest first, a page at a time.
  public async list(req: CustomRequest, res: Response) {
    const query = utils.input<IListAuditEventsQuery>(res, RequestSource.Query);
    const { events, nextCursor } = await auditEventService.listForOrganization(query);
    const data: IAuditEventPage = { events: await auditEventService.withNames(events, true), nextCursor };

    return utils.customResponse({
      status: 200,
      res,
      message: MessageResponse.Success,
      description: "Audit log fetched successfully.",
      data,
    });
  }
}

export const auditEventController = new AuditEventController();
