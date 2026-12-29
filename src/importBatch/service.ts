import crypto from "crypto";
import { Types } from "mongoose";
import config from "../config";
import { ImportBatch } from "./entity";
import {
  IBulkRowsInput,
  IEditRowInput,
  IImportBatch,
  IPlanChoiceInput,
  ISaveMappingInput,
  IUploadImportQuery,
} from "./interface";
import {
  BulkRowAction,
  DecisionBy,
  ImportBatchStatus,
  ImportConfidence,
  ImportField,
  ImportIssue,
  ImportJobKind,
  ImportRowDecision,
  ImportSkipReason,
  ImportSourceKind,
  ImportValueSource,
  MappingSource,
  SheetFormat,
  UndoBlock,
} from "./enum";
import { sheetParser } from "./parse";
import { importPhotos } from "./photos";
import { importEvaluator } from "./evaluate";
import { importRows } from "./rows";
import { importConvert } from "./convert";
import { importJobs } from "./jobs";
import { importExecutor } from "./execute";
import { ImportRow } from "../importRow/entity";
import { IImportRow } from "../importRow/interface";
import { StoredFile } from "../storedFile/entity";
import { ScanStatus, StoredFilePurpose } from "../storedFile/enum";
import { STORED_FILE_LIMITS } from "../storedFile/constants";
import { Estate } from "../estate/entity";
import { EstateStatus } from "../estate/enum";
import { PaymentPlan } from "../paymentPlan/entity";
import { IOrganization } from "../organization/interface";
import { IUser } from "../user/interface";
import { marketConfig } from "../config/market";
import { aiLimitService } from "../ai/limits";
import { auditEventService } from "../auditEvent/service";
import { AuditAction, AuditEntity } from "../auditEvent/enum";
import { storageUtil } from "../utils/storage";
import { fingerprintOf } from "../utils/fingerprint";
import { storedFileService } from "../storedFile/service";
import Logging from "../utils/loggin";
import { requestContext } from "../utils/requestContext";
import { moneyUtil } from "../utils/money";
import { AppError } from "../utils/error";
import { MessageResponse } from "../utils/enum";

const NOT_FOUND = "Import not found.";
const DAY_MS = 24 * 60 * 60 * 1000;
// What reading one photographed page costs on Opus 5.5 (09 §9.4: about 5K
// tokens in and 3K out), to ask before an import passes the allowance.
const PHOTO_PAGE_ESTIMATE_MICRO_USD = 80_000;
// Statuses a person can still change rows in.
const REVIEWABLE = [ImportBatchStatus.Review, ImportBatchStatus.DryRun];
const FINISHED = [ImportBatchStatus.Confirmed, ImportBatchStatus.Importing, ImportBatchStatus.Done, ImportBatchStatus.Undoing, ImportBatchStatus.Undone];
const XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

const sha256 = (data: string) => crypto.createHash("sha256").update(data).digest("hex");

class ImportBatchService {
  // ---- files -----------------------------------------------------------------------

  private async storeFile(user: IUser, bytes: Buffer, purpose: StoredFilePurpose, mimeType: string, name?: string) {
    const storageKey = `org/${String(requestContext.getOrganizationId())}/${purpose}/${crypto.randomUUID()}`;
    await storageUtil.put(storageKey, bytes);
    try {
      return await StoredFile.create({
        purpose,
        storageKey,
        originalName: name?.slice(0, STORED_FILE_LIMITS.originalName),
        mimeType,
        sizeBytes: bytes.length,
        sha256: await fingerprintOf(bytes),
        uploadedBy: user._id,
        scanStatus: ScanStatus.Clean,
      });
    } catch (error) {
      await storageUtil.remove(storageKey);
      throw error;
    }
  }

  public async fileBytes(fileId: Types.ObjectId) {
    const file = await StoredFile.findById(fileId).lean();
    const bytes = file && !file.purgedAt ? await storageUtil.get(file.storageKey) : null;
    if (!bytes) throw new AppError(404, "This file is no longer kept.");
    return bytes;
  }

  // ---- the batch -----------------------------------------------------------------------

  public async find(id: string) {
    const batch = await ImportBatch.findById(id);
    if (!batch) throw new AppError(404, NOT_FOUND);
    return batch;
  }

  private async nextCode() {
    const count = await ImportBatch.countDocuments();
    return `IMP-${String(count + 1).padStart(4, "0")}`;
  }

  private async estate(estateId: string) {
    const estate = await Estate.findById(estateId).select("name status").lean();
    if (!estate) throw new AppError(404, "Estate not found.");
    if (estate.status !== EstateStatus.Active) throw new AppError(409, "This estate is archived. Import into an active estate.");
    return estate;
  }

  // The same content twice adds nothing (09 §7.3): an earlier batch still
  // in use is named instead.
  private async refuseSameContent(contentHash: string, exceptId?: Types.ObjectId) {
    const earlier = await ImportBatch.findOne({
      contentHash,
      status: { $nin: [ImportBatchStatus.Abandoned, ImportBatchStatus.Undone] },
      ...(exceptId && { _id: { $ne: exceptId } }),
    })
      .sort({ createdAt: -1 })
      .select("code status importedAt")
      .lean();
    if (!earlier) return;
    const when = earlier.importedAt ? earlier.importedAt.toISOString().slice(0, 10) : null;
    const description = when ? `This file was imported on ${when} as ${earlier.code}. Open that import instead.` : `This file is already being imported as ${earlier.code}. Open that import instead.`;
    throw new AppError(409, description, MessageResponse.Conflict, { batch: { id: String(earlier._id), code: earlier.code, status: earlier.status } });
  }

  private async create(user: IUser, organization: IOrganization, fields: Partial<IImportBatch>) {
    const dateOrder = marketConfig.get(organization.country)?.dateOrder;
    if (!dateOrder) throw new AppError(409, "This organisation's market is not configured.");
    for (let attempt = 0; ; attempt++) {
      try {
        return await ImportBatch.create({ ...fields, code: await this.nextCode(), dateOrder, currency: organization.currency, createdBy: user._id, revision: 0 });
      } catch (error) {
        if ((error as { code?: number }).code === 11000 && attempt < 3) continue;
        throw error;
      }
    }
  }

  // A sheet: stored, parsed at once (bad files are refused now, in words),
  // then mapped in the background.
  public async uploadSheet(user: IUser, organization: IOrganization, query: IUploadImportQuery, bytes: Buffer) {
    await this.estate(query.estateId);
    const parsed = await sheetParser.parse(bytes, query.sheet);
    const contentHash = sha256(JSON.stringify([parsed.sheet, ...parsed.blocks.flatMap((block) => [block.header, ...block.rows.map((row) => row.cells)])]));
    await this.refuseSameContent(contentHash);
    const file = await this.storeFile(user, bytes, StoredFilePurpose.Spreadsheet, parsed.format === SheetFormat.Csv ? "text/csv" : XLSX_MIME, query.name);
    const batch = await this.create(user, organization, {
      estateId: new Types.ObjectId(query.estateId),
      kind: ImportSourceKind.Sheet,
      status: ImportBatchStatus.Uploaded,
      files: [{ fileId: file._id, name: query.name, format: parsed.format }],
      sheetNames: parsed.sheetNames,
      sheet: parsed.sheet,
      contentHash,
    });
    await this.audit(AuditAction.ImportUploaded, batch, { kind: batch.kind, rows: parsed.rowCount, format: parsed.format });
    await importJobs.enqueue(batch, ImportJobKind.Read);
    return this.find(String(batch._id));
  }

  // Photos: the first page makes the batch; more are added before reading.
  public async uploadPage(user: IUser, organization: IOrganization, query: IUploadImportQuery | null, bytes: Buffer, batch?: IImportBatch, name?: string) {
    const page = await importPhotos.prepare(bytes);
    if (batch) {
      if (batch.kind !== ImportSourceKind.Photo || batch.status !== ImportBatchStatus.Uploaded || batch.job?.state) throw new AppError(409, "Pages can be added only before the photos are read.");
      if (batch.files.length >= config.import.maxPhotos) throw new AppError(409, `An import can have at most ${config.import.maxPhotos} pages.`);
    } else await this.estate((query as IUploadImportQuery).estateId);
    const pageHash = await fingerprintOf(bytes);
    const contentHash = batch ? sha256(`${batch.contentHash}:${pageHash}`) : sha256(`photos:${pageHash}`);
    await this.refuseSameContent(contentHash, batch?._id);
    const file = await this.storeFile(user, page, StoredFilePurpose.LedgerPhoto, "image/jpeg", name ?? query?.name);
    if (batch) {
      batch.files.push({ fileId: file._id, name, page: batch.files.length + 1 });
      batch.contentHash = contentHash;
      await batch.save();
      return batch;
    }
    const created = await this.create(user, organization, {
      estateId: new Types.ObjectId((query as IUploadImportQuery).estateId),
      kind: ImportSourceKind.Photo,
      status: ImportBatchStatus.Uploaded,
      files: [{ fileId: file._id, name: query?.name, page: 1 }],
      contentHash,
    });
    await this.audit(AuditAction.ImportUploaded, created, { kind: created.kind, pages: 1 });
    return created;
  }

  // Photos: read every page with the AI. Asks first when it would pass the
  // organisation's allowance (09 §9.4).
  public async startRead(batch: IImportBatch, organization: IOrganization, acceptCost: boolean) {
    if (batch.kind !== ImportSourceKind.Photo) throw new AppError(409, "A sheet is read when it is uploaded.");
    if (batch.status !== ImportBatchStatus.Uploaded && batch.status !== ImportBatchStatus.Review) throw new AppError(409, "These photos have already been read.");
    this.requireIdle(batch);
    const estimate = PHOTO_PAGE_ESTIMATE_MICRO_USD * batch.files.length;
    const limit = await aiLimitService.organization(organization);
    const left = Math.max(0, limit.allowanceMicroUsd - limit.spentMicroUsd);
    if (estimate > left && !acceptCost) {
      throw new AppError(409, "Reading these pages may use more than this month's Estapath AI allowance has left. Read them anyway?", MessageResponse.Conflict, {
        estimateMicroUsd: estimate,
        leftMicroUsd: left,
      });
    }
    batch.notice = undefined;
    await batch.save();
    await importJobs.enqueue(batch, ImportJobKind.Read);
    return batch;
  }

  public async chooseSheet(batch: IImportBatch, sheet: string) {
    if (batch.kind !== ImportSourceKind.Sheet || ![ImportBatchStatus.Mapping, ImportBatchStatus.Review, ImportBatchStatus.DryRun].includes(batch.status)) throw new AppError(409, "The sheet can't be changed now.");
    this.requireIdle(batch);
    if (!batch.sheetNames.includes(sheet)) throw new AppError(400, "That sheet isn't in this file.");
    batch.sheet = sheet;
    batch.mapping = undefined;
    batch.dryRun = undefined;
    batch.revision += 1;
    await batch.save();
    await importJobs.enqueue(batch, ImportJobKind.Read);
    return batch;
  }

  // The Owner's mapping replaces the proposal; every row is converted again.
  public async saveMapping(batch: IImportBatch, input: ISaveMappingInput) {
    if (batch.kind !== ImportSourceKind.Sheet || ![ImportBatchStatus.Mapping, ImportBatchStatus.Review, ImportBatchStatus.DryRun].includes(batch.status)) throw new AppError(409, "The columns can't be changed now.");
    this.requireIdle(batch);
    const known = batch.mapping?.blocks ?? [];
    const blocks = input.blocks.map((block) => {
      const proposed = known.find((row) => row.block === block.block);
      if (!proposed) throw new AppError(400, `Table ${block.block} isn't in this sheet.`);
      const fields = block.columns.map((column) => column.field).filter((field) => field !== ImportField.Ignore && field !== ImportField.Notes);
      if (new Set(fields).size !== fields.length) throw new AppError(400, `Table ${block.block} uses a field for two columns. Each field can be used once.`);
      return {
        block: block.block,
        headerRow: proposed.headerRow,
        columns: block.columns.map((column) => ({ column: column.column, field: column.field, header: proposed.columns.find((row) => row.column === column.column)?.header ?? "" })),
      };
    });
    const used = blocks.flatMap((block) => block.columns.map((column) => column.field));
    if (!used.includes(ImportField.Amount) && !used.includes(ImportField.BuyerName) && !used.includes(ImportField.Phone)) {
      throw new AppError(400, "Choose at least the column with the buyers' names or phones, or the amounts paid.");
    }
    batch.mapping = { blocks, proposedBy: MappingSource.Person };
    batch.dateOrder = input.dateOrder;
    batch.dryRun = undefined;
    batch.revision += 1;
    await batch.save();
    await this.audit(AuditAction.ImportMappingSaved, batch, { columns: used.filter((field) => field !== ImportField.Ignore).length, dateOrder: input.dateOrder });
    await importJobs.enqueue(batch, ImportJobKind.Convert);
    return batch;
  }

  // ---- review ------------------------------------------------------------------------

  private requireIdle(batch: IImportBatch) {
    if (batch.job?.state) throw new AppError(409, "Estapath is still working on this import. Wait for it to finish.");
  }

  private requireReviewable(batch: IImportBatch) {
    if (!REVIEWABLE.includes(batch.status)) throw new AppError(409, "This import can't be changed now.");
    this.requireIdle(batch);
  }

  // After any change: the dry run no longer describes the batch.
  public async reevaluate(batch: IImportBatch, organization: IOrganization) {
    const { counts } = await importEvaluator.evaluate(batch, organization.timezone);
    batch.counts = counts;
    if (batch.status === ImportBatchStatus.DryRun) batch.status = ImportBatchStatus.Review;
    batch.dryRun = undefined;
    batch.revision += 1;
    await batch.save();
    return batch;
  }

  // D3: a plan name in the file that matches no plan, answered with one of
  // the estate's plans or with terms typed in.
  public async choosePlan(batch: IImportBatch, organization: IOrganization, input: IPlanChoiceInput) {
    this.requireReviewable(batch);
    let paymentPlanId: Types.ObjectId | undefined;
    if (input.paymentPlanId) {
      const plan = await PaymentPlan.findById(input.paymentPlanId).select("estateId isActive").lean();
      if (!plan || String(plan.estateId) !== String(batch.estateId) || !plan.isActive) throw new AppError(404, "Payment plan not found.");
      paymentPlanId = plan._id;
    }
    const key = importRows.planKey(input.name);
    batch.planChoices = [...batch.planChoices.filter((choice) => importRows.planKey(choice.name) !== key), { name: input.name, paymentPlanId, terms: input.terms }];
    return this.reevaluate(batch, organization);
  }

  public async editRow(batch: IImportBatch, organization: IOrganization, rowId: string, input: IEditRowInput) {
    this.requireReviewable(batch);
    const row = await ImportRow.findOne({ _id: rowId, batchId: batch._id });
    if (!row) throw new AppError(404, "Row not found.");
    if (input.verified && organization.settings?.requireDifferentVerifier) throw this.differentVerifier();
    const context = this.readContext(batch, organization);
    if (input.values) {
      for (const [field, text] of Object.entries(input.values) as [ImportField, string][]) {
        const reading = importRows.read(field, text, context, ImportValueSource.Person);
        if (!importConvert.isBlank(text) && reading.value === undefined) throw new AppError(400, this.unreadable(field));
        row.fields = [...row.fields.filter((existing) => !(existing.field === field && existing.source === ImportValueSource.Person)), reading];
      }
      row.edited = true;
      if (row.skipReason === ImportSkipReason.NotARecord) row.skipReason = undefined;
    }
    if (input.decision) {
      row.decision = input.decision;
      row.decidedBy = DecisionBy.Person;
      row.skipReason = input.decision === ImportRowDecision.Skip ? ImportSkipReason.Person : row.skipReason === ImportSkipReason.Person ? undefined : row.skipReason;
    }
    if (input.verified !== undefined) row.verified = input.verified;
    await row.save();
    await this.reevaluate(batch, organization);
    return ImportRow.findById(row._id);
  }

  public async bulk(batch: IImportBatch, organization: IOrganization, input: IBulkRowsInput) {
    this.requireReviewable(batch);
    if (input.action === BulkRowAction.VerifyAll && organization.settings?.requireDifferentVerifier) throw this.differentVerifier();
    const base = { batchId: batch._id };
    if (input.action === BulkRowAction.AcceptHigh) {
      await ImportRow.updateMany({ ...base, confidence: ImportConfidence.High, skipReason: { $exists: false } }, { $set: { decision: ImportRowDecision.Import, decidedBy: DecisionBy.Person } });
    } else if (input.action === BulkRowAction.SkipIssue) {
      await ImportRow.updateMany({ ...base, "issues.issue": input.issue }, { $set: { decision: ImportRowDecision.Skip, decidedBy: DecisionBy.Person, skipReason: ImportSkipReason.Person } });
    } else {
      // Q51 for all at once: only the payments that will be imported.
      await ImportRow.updateMany({ ...base, "values.amountMinor": { $exists: true } }, { $set: { verified: input.action === BulkRowAction.VerifyAll } });
    }
    return this.reevaluate(batch, organization);
  }

  private differentVerifier() {
    return new AppError(403, "Your organisation requires a different person to verify payments. Imported payments stay pending for another person to verify.");
  }

  private unreadable(field: ImportField) {
    if (field === ImportField.Amount || field === ImportField.Price) return "Enter the amount in figures, for example 1,200,000.";
    if (field === ImportField.PaymentDate || field === ImportField.SaleDate) return "Enter the date like 05/07/2026 or 2026-07-05.";
    if (field === ImportField.Phone) return "That isn't a phone number for this country.";
    if (field === ImportField.BuyerName) return "Enter the buyer's name, without numbers.";
    if (field === ImportField.Email) return "That isn't an email address.";
    return "That value can't be used.";
  }

  public readContext(batch: IImportBatch, organization: IOrganization) {
    return { currency: batch.currency, exponent: moneyUtil.exponent(batch.currency), country: organization.country, dateOrder: batch.dateOrder };
  }

  // ---- dry run, confirm, undo ------------------------------------------------------------

  public async startDryRun(batch: IImportBatch) {
    this.requireReviewable(batch);
    if (batch.counts.toImport === 0) throw new AppError(409, "No rows are set to be imported.");
    await importJobs.enqueue(batch, ImportJobKind.DryRun);
    return batch;
  }

  // One person confirms exactly what the dry run showed (09 §4 step 6).
  public async confirm(batch: IImportBatch, user: IUser, revision: number) {
    if (batch.status === ImportBatchStatus.Confirmed || batch.status === ImportBatchStatus.Importing || batch.status === ImportBatchStatus.Done) return batch;
    // An import that stopped part-way: Try again imports the rest (the
    // buyers already in are skipped, 09 §7.3).
    if (batch.status === ImportBatchStatus.Failed) {
      this.requireIdle(batch);
      batch.status = ImportBatchStatus.Confirmed;
      batch.confirmedBy = user._id;
      batch.confirmedAt = new Date();
      await batch.save();
      await this.audit(AuditAction.ImportConfirmed, batch, { resumed: true });
      await importJobs.enqueue(batch, ImportJobKind.Import);
      return batch;
    }
    if (batch.status !== ImportBatchStatus.DryRun || !batch.dryRun) throw new AppError(409, "Run the check of the totals before confirming.");
    this.requireIdle(batch);
    if (batch.dryRun.revision !== batch.revision || revision !== batch.revision) throw new AppError(409, "The rows changed since the totals were checked. Check them again.");
    if (!batch.dryRun.ok) throw new AppError(409, "Some buyers can't be imported. Fix or skip their rows, then check the totals again.");
    batch.status = ImportBatchStatus.Confirmed;
    batch.confirmedBy = user._id;
    batch.confirmedAt = new Date();
    await batch.save();
    const totals = batch.dryRun.totals;
    await this.audit(AuditAction.ImportConfirmed, batch, {
      buyers: totals.buyers,
      sales: totals.sales,
      payments: totals.payments,
      verifiedPayments: totals.verifiedPayments,
      paidMinor: totals.paidAsImportedMinor,
      currency: batch.currency,
    });
    await importJobs.enqueue(batch, ImportJobKind.Import);
    return batch;
  }

  public async undoCheck(batch: IImportBatch, organization: IOrganization, user: IUser) {
    if (batch.status !== ImportBatchStatus.Done) return { canUndo: false, blockers: [{ block: UndoBlock.NotFinished, message: "Only a finished import can be undone." }] };
    const blockers = await importExecutor.undoBlockers(batch, organization, user._id);
    return { canUndo: blockers.length === 0, blockers };
  }

  public async startUndo(batch: IImportBatch, organization: IOrganization, user: IUser, reason: string) {
    if (batch.status !== ImportBatchStatus.Done) throw new AppError(409, "Only a finished import can be undone.");
    this.requireIdle(batch);
    const blockers = await importExecutor.undoBlockers(batch, organization, user._id);
    if (blockers.length) throw new AppError(409, "This import can't be undone.", MessageResponse.Conflict, { blockers });
    batch.status = ImportBatchStatus.Undoing;
    batch.undoneBy = user._id;
    batch.undoReason = reason;
    await batch.save();
    await importJobs.enqueue(batch, ImportJobKind.Undo);
    return batch;
  }

  public async abandon(batch: IImportBatch) {
    // Abandoned already (the first answer was lost): the same success (A1).
    if (batch.status === ImportBatchStatus.Abandoned) return batch;
    if (FINISHED.includes(batch.status)) throw new AppError(409, "This import can't be abandoned now.");
    this.requireIdle(batch);
    batch.status = ImportBatchStatus.Abandoned;
    // The names in its trial run; its rows go in 7 days (09 §7.2).
    batch.dryRun = undefined;
    batch.notice = undefined;
    await batch.save();
    await this.purgeFiles(batch);
    await ImportRow.updateMany({ batchId: batch._id }, { $set: { purgeAt: new Date(Date.now() + config.import.abandonedDays * DAY_MS) } });
    await this.audit(AuditAction.ImportAbandoned, batch, {});
    return batch;
  }

  // Given up: its file goes at once, as the screen says. If the store is down,
  // the clean-up does it (storedFile/retention.ts).
  private async purgeFiles(batch: IImportBatch) {
    try {
      for (const { fileId } of batch.files) await storedFileService.purge(fileId);
      await ImportBatch.updateOne({ _id: batch._id }, { $set: { filesPurgedAt: new Date() } });
    } catch (error) {
      Logging.error(`Import ${batch.code}: its file could not be erased yet; the clean-up will: ${(error as Error).message}`);
    }
  }

  public async audit(action: AuditAction, batch: IImportBatch, details: Record<string, unknown>) {
    await auditEventService.record({ action, entity: AuditEntity.ImportBatch, entityId: batch._id, details: { code: batch.code, ...details } });
  }

  // ---- reading -----------------------------------------------------------------------------

  public async list() {
    return ImportBatch.find().sort({ createdAt: -1 }).limit(30).lean<IImportBatch[]>();
  }

  public async rows(batch: IImportBatch, confidence: ImportConfidence | undefined, offset: number, limit: number) {
    const filter = { batchId: batch._id, ...(confidence && { confidence, $or: [{ skipReason: { $exists: false } }, { skipReason: { $in: [ImportSkipReason.Person, ImportSkipReason.Duplicate] } }] }) };
    const [rows, total] = await Promise.all([ImportRow.find(filter).sort({ number: 1 }).skip(offset).limit(limit).lean<IImportRow[]>(), ImportRow.countDocuments(filter)]);
    return { rows, total };
  }

  // Plan names in the file that need an answer (D3), with how many rows.
  public async plansNeeded(batch: IImportBatch) {
    return ImportRow.aggregate<{ _id: string | null; rows: number }>([
      { $match: { organizationId: batch.organizationId, batchId: batch._id, "issues.issue": ImportIssue.PlanUnknown } },
      { $group: { _id: "$values.planName", rows: { $sum: 1 } } },
      { $sort: { _id: 1 } },
    ]);
  }

  public async rowErrors(batch: IImportBatch) {
    return ImportRow.find({ batchId: batch._id, $or: [{ "issues.blocking": true }, { dryRunError: { $exists: true } }] })
      .sort({ number: 1 })
      .lean<IImportRow[]>();
  }

  public async findRow(batch: IImportBatch, rowId: string) {
    const row = await ImportRow.findOne({ _id: rowId, batchId: batch._id }).lean<IImportRow>();
    if (!row) throw new AppError(404, "Row not found.");
    return row;
  }
}

export const importBatchService = new ImportBatchService();
