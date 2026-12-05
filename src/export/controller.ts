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
import { paymentService } from "../payment/service";
import { EXPORT_LIMITS, TOO_MANY_PAYMENTS, TOO_MANY_ROWS, TOO_MANY_SALES, UTF8_BOM } from "./constants";
import { IExportBuyersQuery, IExportPaymentsQuery } from "./interface";
import { exportService } from "./service";

// The download's headers: a CSV file named for the kind and today's date.
const startFile = (res: Response, kind: ExportKind, timezone: string) => {
  const day = exportService.dateTime(new Date(), timezone).slice(0, 10);
  res
    .status(200)
    .type("text/csv; charset=utf-8")
    .set("Cache-Control", "no-store")
    .set("Content-Disposition", `attachment; filename="${kind}-${day}.csv"`);
};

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
    startFile(res, ExportKind.Buyers, organization.timezone);
    res.write(UTF8_BOM + exportService.header());
    for await (const buyer of exportService.buyerCursor(filter)) {
      res.write(exportService.buyerRow(buyer, context));
    }
    res.end();
  }

  // GET /exports/payments?from=&to=: the payments this person sees, by the
  // date paid, newest first. Sender details removed on request stay removed.
  public async payments(req: CustomRequest, res: Response) {
    const query = utils.input<IExportPaymentsQuery>(res, RequestSource.Query);
    const timezone = req.organization!.timezone;
    const filter = exportService.paymentFilter(await paymentService.repBuyerIds(req.user!), query, timezone);
    const rows = await exportService.countPayments(filter);
    if (rows > EXPORT_LIMITS.maxRows) throw new AppError(400, TOO_MANY_PAYMENTS);

    await auditEventService.record({
      action: AuditAction.ExportPayments,
      entity: AuditEntity.Export,
      entityId: exportService.newExportId(),
      details: { kind: ExportKind.Payments, rows, ...(query.from && { from: query.from }), ...(query.to && { to: query.to }) },
    });

    startFile(res, ExportKind.Payments, timezone);
    res.write(UTF8_BOM + exportService.paymentHeader());
    for await (const payments of exportService.payments(filter)) {
      res.write(payments.map((payment) => exportService.paymentRow(payment, timezone)).join(""));
    }
    res.end();
  }

  // GET /exports/sales: the sales this person sees with their balances on
  // today's date, cancelled ones included.
  public async sales(req: CustomRequest, res: Response) {
    const timezone = req.organization!.timezone;
    const filter = exportService.saleFilter(await paymentService.repBuyerIds(req.user!));
    const [rows, team] = await Promise.all([exportService.countSales(filter), userService.listTeam()]);
    if (rows > EXPORT_LIMITS.maxRows) throw new AppError(400, TOO_MANY_SALES);

    await auditEventService.record({
      action: AuditAction.ExportSales,
      entity: AuditEntity.Export,
      entityId: exportService.newExportId(),
      details: { kind: ExportKind.Sales, rows },
    });

    const names = new Map(team.map((member) => [String(member._id), `${member.firstName} ${member.lastName}`.trim()]));
    startFile(res, ExportKind.Sales, timezone);
    res.write(UTF8_BOM + exportService.saleHeader());
    for await (const { rows: sales, today, buyers } of exportService.sales(filter, timezone)) {
      res.write(sales.map((sale) => exportService.saleRow(sale, today, buyers.get(sale.buyer.id), names, timezone)).join(""));
    }
    res.end();
  }
}

export const exportController = new ExportController();
