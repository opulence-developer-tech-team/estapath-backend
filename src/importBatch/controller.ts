import { Response } from "express";
import { CustomRequest, IQueryId } from "../utils/interface";
import { MessageResponse, RequestSource } from "../utils/enum";
import { utils } from "../utils";
import { sendFile } from "../utils/sendFile";
import { AppError } from "../utils/error";
import { importBatchService } from "./service";
import { importPresenter } from "./present";
import { importPhotos } from "./photos";
import { ImportBatchStatus, ImportConfidence, ImportSourceKind } from "./enum";
import { IAddPageQuery, IBulkRowsInput, IEditRowInput, IPlanChoiceInput, ISaveMappingInput, IUndoInput, IUploadImportQuery } from "./interface";
import { Estate } from "../estate/entity";
import { exportService } from "../export/service";
import { CSV_LINE_END, UTF8_BOM } from "../export/constants";

interface IRowsQuery {
  confidence?: ImportConfidence;
  offset: number;
  limit: number;
}

const ok = (res: Response, description: string, data: unknown, status = 200) => utils.customResponse({ status, res, message: MessageResponse.Success, description, data });

// The import screens (09 §4). Owner/Admin only (D10): the router refuses
// everyone else before anything here runs.
class ImportBatchController {
  private async send(res: Response, description: string, batchId: string, status = 200, extra: Record<string, unknown> = {}) {
    const batch = await importBatchService.find(batchId);
    const plansNeeded = batch.status === ImportBatchStatus.Review || batch.status === ImportBatchStatus.DryRun ? await importBatchService.plansNeeded(batch) : [];
    return ok(res, description, { batch: await importPresenter.batch(batch, { plansNeeded: plansNeeded.map((plan) => ({ name: plan._id ?? "", rows: plan.rows })) }), ...extra }, status);
  }

  public async upload(req: CustomRequest, res: Response) {
    const query = utils.input<IUploadImportQuery>(res, RequestSource.Query);
    const bytes = req.body as Buffer;
    const batch =
      query.kind === ImportSourceKind.Sheet
        ? await importBatchService.uploadSheet(req.user!, req.organization!, query, bytes)
        : await importBatchService.uploadPage(req.user!, req.organization!, query, bytes);
    return this.send(res, query.kind === ImportSourceKind.Sheet ? "Sheet uploaded. Reading its columns." : "Page uploaded.", String(batch._id), 201);
  }

  public async addPage(req: CustomRequest, res: Response) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);
    const { name } = utils.input<IAddPageQuery>(res, RequestSource.Query);
    const batch = await importBatchService.find(id);
    await importBatchService.uploadPage(req.user!, req.organization!, null, req.body as Buffer, batch, name);
    return this.send(res, "Page added.", id, 201);
  }

  public async list(_req: CustomRequest, res: Response) {
    const batches = await importBatchService.list();
    const estates = await Estate.find({ _id: { $in: batches.map((batch) => batch.estateId) } }).setOptions({ withDeleted: true }).select("name").lean();
    const names = new Map(estates.map((estate) => [String(estate._id), estate.name]));
    return ok(res, "Imports fetched.", { imports: batches.map((batch) => importPresenter.summary(batch, names)) });
  }

  public async get(req: CustomRequest, res: Response) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);
    return this.send(res, "Import fetched.", id);
  }

  public async rows(req: CustomRequest, res: Response) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);
    const query = utils.input<IRowsQuery>(res, RequestSource.Query);
    const batch = await importBatchService.find(id);
    const { rows, total } = await importBatchService.rows(batch, query.confidence, query.offset, query.limit);
    return ok(res, "Rows fetched.", { rows: rows.map((row) => importPresenter.row(row)), total, offset: query.offset });
  }

  public async read(req: CustomRequest, res: Response) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);
    const batch = await importBatchService.find(id);
    await importBatchService.startRead(batch, req.organization!, Boolean((req.body as { acceptCost?: boolean }).acceptCost));
    return this.send(res, "Reading the pages.", id, 202);
  }

  public async sheet(req: CustomRequest, res: Response) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);
    const batch = await importBatchService.find(id);
    await importBatchService.chooseSheet(batch, (req.body as { sheet: string }).sheet);
    return this.send(res, "Reading that sheet.", id, 202);
  }

  public async mapping(req: CustomRequest, res: Response) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);
    const batch = await importBatchService.find(id);
    await importBatchService.saveMapping(batch, req.body as ISaveMappingInput);
    return this.send(res, "Columns saved. Reading the rows.", id, 202);
  }

  public async plan(req: CustomRequest, res: Response) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);
    const batch = await importBatchService.find(id);
    await importBatchService.choosePlan(batch, req.organization!, req.body as IPlanChoiceInput);
    return this.send(res, "Plan saved.", id);
  }

  public async editRow(req: CustomRequest, res: Response) {
    const { id, rowId } = utils.input<{ id: string; rowId: string }>(res, RequestSource.Params);
    const batch = await importBatchService.find(id);
    const row = await importBatchService.editRow(batch, req.organization!, rowId, req.body as IEditRowInput);
    return this.send(res, "Row saved.", id, 200, { row: row ? importPresenter.row(row) : null });
  }

  public async bulk(req: CustomRequest, res: Response) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);
    const batch = await importBatchService.find(id);
    await importBatchService.bulk(batch, req.organization!, req.body as IBulkRowsInput);
    return this.send(res, "Rows updated.", id);
  }

  public async dryRun(req: CustomRequest, res: Response) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);
    await importBatchService.startDryRun(await importBatchService.find(id));
    return this.send(res, "Checking the totals.", id, 202);
  }

  public async confirm(req: CustomRequest, res: Response) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);
    const batch = await importBatchService.find(id);
    await importBatchService.confirm(batch, req.user!, (req.body as { revision: number }).revision);
    return this.send(res, "Import confirmed. Importing now.", id, 202);
  }

  public async undoCheck(req: CustomRequest, res: Response) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);
    const batch = await importBatchService.find(id);
    return ok(res, "Undo checked.", await importBatchService.undoCheck(batch, req.organization!, req.user!));
  }

  public async undo(req: CustomRequest, res: Response) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);
    const batch = await importBatchService.find(id);
    await importBatchService.startUndo(batch, req.organization!, req.user!, (req.body as IUndoInput).reason);
    return this.send(res, "Undoing the import.", id, 202);
  }

  public async abandon(req: CustomRequest, res: Response) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);
    await importBatchService.abandon(await importBatchService.find(id));
    return this.send(res, "Import abandoned.", id);
  }

  // A photographed page, or one line of it beside its row (09 §5).
  public async page(req: CustomRequest, res: Response) {
    const { id, page } = utils.input<{ id: string; page: number }>(res, RequestSource.Params);
    const batch = await importBatchService.find(id);
    const file = batch.files.find((row) => row.page === page);
    if (batch.kind !== ImportSourceKind.Photo || !file) throw new AppError(404, "Page not found.");
    return this.image(res, await importBatchService.fileBytes(file.fileId));
  }

  public async crop(req: CustomRequest, res: Response) {
    const { id, rowId } = utils.input<{ id: string; rowId: string }>(res, RequestSource.Params);
    const batch = await importBatchService.find(id);
    const row = await importBatchService.findRow(batch, rowId);
    const file = batch.files.find((entry) => entry.page === row.page);
    if (!file || row.top === undefined || row.bottom === undefined) throw new AppError(404, "This row has no crop.");
    return this.image(res, await importPhotos.crop(await importBatchService.fileBytes(file.fileId), row.top, row.bottom));
  }

  private image(res: Response, bytes: Buffer) {
    // It can show a buyer's name and number: never kept by the browser
    // (18 §F2, correction 9; it was kept for ten minutes).
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("Content-Security-Policy", "default-src 'none'; sandbox");
    return sendFile(res, "image/jpeg", bytes);
  }

  // The rows that can't be imported, as they were, with why: fix and upload
  // again as a new import (09 §10).
  public async errors(req: CustomRequest, res: Response) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);
    const batch = await importBatchService.find(id);
    const rows = await importBatchService.rowErrors(batch);
    const width = Math.max(1, ...rows.map((row) => row.cells.length));
    const header = ["Row", ...Array.from({ length: width }, (_, index) => `Cell ${index + 1}`), "Error"];
    const lines = rows.map((row) => [
      row.ref,
      ...Array.from({ length: width }, (_, index) => row.cells[index]?.text ?? ""),
      [row.dryRunError, ...row.issues.filter((issue) => issue.blocking).map((issue) => issue.detail ?? issue.issue.replace(/_/g, " "))].filter(Boolean).join("; "),
    ]);
    const body = [header, ...lines].map((line) => line.map((cell) => exportService.cell(String(cell))).join(",")).join(CSV_LINE_END);
    res.status(200).type("text/csv; charset=utf-8").set("Content-Disposition", `attachment; filename="${batch.code}-errors.csv"`).set("Cache-Control", "private, no-store");
    return res.send(UTF8_BOM + body + CSV_LINE_END);
  }
}

export const importBatchController = new ImportBatchController();
