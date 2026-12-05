import { Response } from "express";
import { CustomRequest } from "../utils/interface";
import { utils } from "../utils";
import { AppError } from "../utils/error";
import { RequestSource } from "../utils/enum";
import { AuditAction, AuditEntity } from "../auditEvent/enum";
import { auditEventService } from "../auditEvent/service";
import { buyerService } from "../buyer/service";
import { userService } from "../user/service";
import { ExportKind } from "./enum";
import { EXPORT_LIMITS, TOO_MANY_ROWS, UTF8_BOM } from "./constants";
import { IExportBuyersQuery } from "./interface";
import { exportService } from "./service";

class ExportController {
  // GET /exports/buyers: the buyers this person sees, with the list's
  // filters, as a CSV file. The audit entry says who exported what and how
  // many rows; the rows themselves are never stored.
  public async buyers(req: CustomRequest, res: Response) {
    const query = utils.input<IExportBuyersQuery>(res, RequestSource.Query);
    const organization = req.organization!;
    const filter = { ...buyerService.filterFor(req.user!, query, organization.country), ...(query.stage && { stage: query.stage }) };

    const [rows, team, campaigns] = await Promise.all([exportService.countBuyers(filter), userService.listTeam(), exportService.campaignLabels()]);
    if (rows > EXPORT_LIMITS.maxRows) throw new AppError(400, TOO_MANY_ROWS);

    await auditEventService.record({
      action: AuditAction.ExportBuyers,
      entity: AuditEntity.Export,
      entityId: exportService.newExportId(),
      details: {
        kind: ExportKind.Buyers,
        rows,
        ...(query.stage && { stage: query.stage }),
        ...(query.assignedUserId && { assignedUserId: query.assignedUserId }),
        ...(query.unassigned && { unassigned: true }),
        ...(query.enquiredFrom && { enquiredFrom: query.enquiredFrom.toISOString() }),
        // Whether a search was used, never what was typed (it may be a name).
        searched: Boolean(query.search),
      },
    });

    const context = {
      timezone: organization.timezone,
      team: new Map(team.map((member) => [String(member._id), `${member.firstName} ${member.lastName}`.trim()])),
      campaigns,
    };
    const day = exportService.dateTime(new Date(), organization.timezone).slice(0, 10);
    res
      .status(200)
      .type("text/csv; charset=utf-8")
      .set("Cache-Control", "no-store")
      .set("Content-Disposition", `attachment; filename="buyers-${day}.csv"`);
    res.write(UTF8_BOM + exportService.header());
    for await (const buyer of exportService.buyerCursor(filter)) {
      res.write(exportService.buyerRow(buyer, context));
    }
    res.end();
  }
}

export const exportController = new ExportController();
