import { Types } from "mongoose";
import config from "../config";
import { ImportBatch } from "./entity";
import { IBlockMapping, IImportBatch } from "./interface";
import { ImportBatchStatus, ImportField, ImportJobKind, ImportJobState, ImportSkipReason, ImportSourceKind, MappingSource, DecisionBy, ImportConfidence, ImportRowDecision, DateOrder } from "./enum";
import { sheetParser, columnLetter, columnIndex, ISheetBlock } from "./parse";
import { guessColumns } from "./headers";
import { importAi, IReaderCell } from "./ai";
import { importRows, READER_FIELDS, IReadContext } from "./rows";
import { importConvert } from "./convert";
import { IPlannedBuyer, importEvaluator } from "./evaluate";
import { importExecutor, BUYERS_AT_ONCE } from "./execute";
import { ImportRow } from "../importRow/entity";
import { IImportFieldValue, IImportRow } from "../importRow/interface";
import { Organization } from "../organization/entity";
import { Unit } from "../unit/entity";
import { IOrganization } from "../organization/interface";
import { User } from "../user/entity";
import { Role, UserStatus } from "../user/enum";
import { Sale } from "../sale/entity";
import { Payment } from "../payment/entity";
import { Buyer } from "../buyer/entity";
import { IAiRun } from "../aiRun/interface";
import { AuditAction } from "../auditEvent/enum";
import { ActorType, UnscopedReason } from "../utils/enum";
import { requestContext } from "../utils/requestContext";
import { zonedTime } from "../utils/zonedTime";
import { moneyUtil } from "../utils/money";
import { AppError, isPassingDatabaseError } from "../utils/error";
import Logging from "../utils/loggin";

const DAY_MS = 24 * 60 * 60 * 1000;
const SWEEP_EVERY_MS = 60 * 60 * 1000;
const UNAVAILABLE_NOTICE = "Estapath AI couldn't propose the columns just now, so they were guessed from the headers. Check each one.";
const ROWS_CHANGED_NOTICE = "The rows changed while the totals were being checked. Check them again.";

type RowDraft = Omit<Partial<IImportRow>, "_id"> & { number: number; ref: string };

// Messages from our own code are safe to show; anything else is not. A
// conflict that outlasted every retry is passing trouble too, said plainly.
const reason = (error: unknown) =>
  error instanceof AppError && !isPassingDatabaseError(error) ? error.message : "Something went wrong on our side.";

// One buyer's work, tried again on passing database trouble after each wait
// in config.import.rowRetryDelaysMs (A2). Safe to repeat: an import skips a
// buyer already in, and an undo reads each record's state afresh.
const withRetries = async <T>(what: string, fn: () => Promise<T>): Promise<T> => {
  const delays = config.import.rowRetryDelaysMs;
  for (let attempt = 0; ; attempt++) {
    try {
      return await fn();
    } catch (error) {
      if (attempt >= delays.length || !isPassingDatabaseError(error)) throw error;
      Logging.warn(`${what}: try ${attempt + 2} of ${delays.length + 1} after ${(error as Error).name}`);
      await new Promise((resolve) => setTimeout(resolve, delays[attempt]));
    }
  }
};

/**
 * The import's background work (09 §10): one job at a time per batch, taken
 * from a queue kept on the batch itself, so a restarted worker carries on
 * (a job not heard from for five minutes is taken over, and the import skips
 * buyers already in). The worker process runs it; the e2e server runs it in
 * the API (IMPORT_JOBS_IN_API). Every job runs as the batch's organisation
 * and as the person who started it.
 */
class ImportJobs {
  private timer: NodeJS.Timeout | null = null;
  private sweepTimer: NodeJS.Timeout | null = null;
  private claiming = false;
  private running = 0;

  public async enqueue(batch: IImportBatch, kind: ImportJobKind, by?: Types.ObjectId) {
    const actor = by ?? requestContext.get()?.actorId ?? batch.createdBy;
    const job = { kind, state: ImportJobState.Queued, by: actor, queuedAt: new Date(), attempts: 0 };
    const queued = await ImportBatch.updateOne({ _id: batch._id, "job.state": { $exists: false } }, { $set: { job, progress: { kind, done: 0, total: 0 } }, $unset: { notice: 1 } });
    if (queued.matchedCount !== 1) throw new AppError(409, "Estapath is still working on this import. Wait for it to finish.");
    batch.set({ job, progress: { kind, done: 0, total: 0 }, notice: undefined });
    if (this.timer) setImmediate(() => void this.tick());
  }

  public start() {
    if (this.timer) return;
    this.timer = setInterval(() => void this.tick(), config.import.pollMs);
    this.sweepTimer = setInterval(() => void this.sweep(), SWEEP_EVERY_MS);
    void this.tick();
  }

  public stop() {
    if (this.timer) clearInterval(this.timer);
    if (this.sweepTimer) clearInterval(this.sweepTimer);
    this.timer = null;
    this.sweepTimer = null;
  }

  // Tests: run every waiting job now.
  public async drain() {
    for (let batch = await this.claim(); batch; batch = await this.claim()) await this.process(batch);
  }

  // Up to config.import.jobConcurrency jobs side by side, so one company's
  // large import doesn't hold up everyone else's. Each claim is atomic, so
  // a job runs once however many workers poll.
  private async tick() {
    if (this.claiming) return;
    this.claiming = true;
    try {
      while (this.running < config.import.jobConcurrency) {
        const batch = await this.claim();
        if (!batch) break;
        this.running += 1;
        void this.process(batch)
          .catch((error) => Logging.error(`Import job stopped: ${(error as Error).message}`))
          .finally(() => {
            this.running -= 1;
            if (this.timer) setImmediate(() => void this.tick());
          });
      }
    } catch (error) {
      Logging.error(`Import jobs stopped: ${(error as Error).message}`);
    } finally {
      this.claiming = false;
    }
  }

  private async claim() {
    const now = new Date();
    return requestContext.runAsPlatform(() =>
      ImportBatch.findOneAndUpdate(
        {
          $or: [
            { "job.state": ImportJobState.Queued },
            { "job.state": ImportJobState.Running, "job.heartbeatAt": { $lt: new Date(now.getTime() - config.import.leaseMs) } },
          ],
        },
        { $set: { "job.state": ImportJobState.Running, "job.startedAt": now, "job.heartbeatAt": now }, $inc: { "job.attempts": 1 } },
        { new: true, sort: { "job.queuedAt": 1 } }
      ).setOptions({ unscoped: UnscopedReason.SchedulerSweep })
    );
  }

  private async process(claimed: IImportBatch) {
    const job = claimed.job!;
    await requestContext.runInOrganization(
      claimed.organizationId,
      async () => {
        const batch = (await ImportBatch.findById(claimed._id)) as IImportBatch;
        const organization = (await Organization.findById(batch.organizationId)) as IOrganization;
        try {
          await this.handlers[job.kind](batch, organization, job.by);
        } catch (error) {
          Logging.error(`Import ${batch.code} ${job.kind} failed: ${(error as Error).message}`);
          await this.failed(batch, job.kind, reason(error));
        } finally {
          await ImportBatch.updateOne({ _id: batch._id, "job.queuedAt": job.queuedAt }, { $unset: { job: 1 } });
        }
      },
      // A job isn't a request: no deadline, even when started from one.
      { actorType: ActorType.User, actorId: job.by, deadline: undefined }
    );
  }

  private async failed(batch: IImportBatch, kind: ImportJobKind, message: string) {
    const status =
      kind === ImportJobKind.Import ? ImportBatchStatus.Failed : kind === ImportJobKind.Undo ? ImportBatchStatus.Done : kind === ImportJobKind.DryRun ? ImportBatchStatus.Review : batch.status;
    await ImportBatch.updateOne({ _id: batch._id }, { $set: { status, notice: message.slice(0, 500) }, $unset: { progress: 1 } });
    if (kind === ImportJobKind.Import) await this.audit(batch, AuditAction.ImportFailed, { reason: message.slice(0, 200) });
  }

  private async progress(batch: IImportBatch, kind: ImportJobKind, done: number, total: number) {
    await ImportBatch.updateOne({ _id: batch._id }, { $set: { progress: { kind, done, total }, "job.heartbeatAt": new Date() } });
  }

  private async metered(batch: IImportBatch, run: IAiRun) {
    await ImportBatch.updateOne({ _id: batch._id }, { $inc: { aiCostMicroUsd: run.costMicroUsd }, $push: { aiRunIds: run._id } });
  }

  private async audit(batch: IImportBatch, action: AuditAction, details: Record<string, unknown>) {
    const { importBatchService } = await import("./service");
    await importBatchService.audit(action, batch, details);
  }

  private context(batch: IImportBatch, organization: IOrganization): IReadContext {
    return { currency: batch.currency, exponent: moneyUtil.exponent(batch.currency), country: organization.country, dateOrder: batch.dateOrder };
  }

  private async bytes(fileId: Types.ObjectId) {
    const { importBatchService } = await import("./service");
    return importBatchService.fileBytes(fileId);
  }

  private readonly handlers: Record<ImportJobKind, (batch: IImportBatch, organization: IOrganization, by: Types.ObjectId) => Promise<void>> = {
    [ImportJobKind.Read]: (batch, organization, by) => (batch.kind === ImportSourceKind.Sheet ? this.mapSheet(batch, organization, by) : this.readPhotos(batch, organization, by)),
    [ImportJobKind.Convert]: (batch, organization, by) => this.convertSheet(batch, organization, by),
    [ImportJobKind.DryRun]: (batch, organization, by) => this.dryRun(batch, organization, by),
    [ImportJobKind.Import]: (batch, organization) => this.importAll(batch, organization),
    [ImportJobKind.Undo]: (batch, organization) => this.undo(batch, organization),
  };

  // ---- sheets ----------------------------------------------------------------------

  // The AI's mapping, kept to columns that exist, each field once per table;
  // the header guess when the AI couldn't answer.
  private async mapSheet(batch: IImportBatch, organization: IOrganization, by: Types.ObjectId) {
    const parsed = await sheetParser.parse(await this.bytes(batch.files[0].fileId), batch.sheet);
    let proposedBy = MappingSource.Ai;
    let dateOrder: DateOrder | null = null;
    let fields = new Map<number, Map<string, ImportField>>();
    let notice: string | undefined;
    try {
      const { value, run } = await importAi.mapColumns(batch, organization, by, parsed.blocks);
      await this.metered(batch, run);
      dateOrder = value.dateOrder;
      fields = new Map(value.blocks.map((block) => [block.block, new Map(block.columns.map((column) => [column.column, column.field]))]));
    } catch (error) {
      proposedBy = MappingSource.Guess;
      notice = error instanceof AppError && error.status === 409 ? `${error.message} The columns were guessed from the headers: check each one.` : UNAVAILABLE_NOTICE;
    }
    const blocks: IBlockMapping[] = parsed.blocks.map((block) => {
      const guessed = guessColumns(block.header);
      const fromAi = fields.get(block.block);
      const taken = new Set<ImportField>();
      return {
        block: block.block,
        headerRow: block.headerRow,
        columns: block.header.map((header, index) => {
          const column = columnLetter(index);
          let field = proposedBy === MappingSource.Ai ? (fromAi?.get(column) ?? ImportField.Ignore) : guessed[index].field;
          if (field !== ImportField.Ignore && field !== ImportField.Notes && taken.has(field)) field = ImportField.Ignore;
          taken.add(field);
          return { column, header, field };
        }),
      };
    });
    await ImportBatch.updateOne(
      { _id: batch._id },
      {
        $set: { status: ImportBatchStatus.Mapping, mapping: { blocks, proposedBy }, dateOrder: dateOrder ?? batch.dateOrder, sheetNames: parsed.sheetNames, sheet: parsed.sheet, ...(notice && { notice }) },
        $unset: { progress: 1 },
      }
    );
  }

  private sheetRows(batch: IImportBatch, blocks: ISheetBlock[], loose: { rowNumber: number; cells: string[] }[], context: IReadContext) {
    const name = batch.files[0].name ?? "the sheet";
    const drafts: RowDraft[] = [];
    const ref = (rowNumber: number) => `${name} row ${rowNumber}`;
    const cellsOf = (cells: string[]) => cells.map((text, index) => ({ column: columnLetter(index), text })).filter((cell) => cell.text);
    for (const row of loose) drafts.push({ number: 0, ref: ref(row.rowNumber), sourceRow: row.rowNumber, cells: cellsOf(row.cells), fields: [], skipReason: ImportSkipReason.NotARecord });
    for (const block of blocks) {
      const mapping = batch.mapping?.blocks.find((row) => row.block === block.block);
      for (const row of block.rows) {
        const base: RowDraft = { number: 0, ref: ref(row.rowNumber), sourceRow: row.rowNumber, block: block.block, cells: cellsOf(row.cells), fields: [] };
        if (row.cells.every((cell) => importConvert.isBlank(cell))) {
          drafts.push({ ...base, skipReason: ImportSkipReason.Blank });
          continue;
        }
        if (row.cells.some((cell) => importConvert.isTotalsText(cell))) {
          drafts.push({ ...base, skipReason: ImportSkipReason.Totals });
          continue;
        }
        const fields: IImportFieldValue[] = [];
        for (const column of mapping?.columns ?? []) {
          if (column.field === ImportField.Ignore) continue;
          const text = row.cells[columnIndex(column.column)] ?? "";
          if (importConvert.isBlank(text)) continue;
          fields.push(importRows.read(column.field, text, context));
        }
        drafts.push({ ...base, fields });
      }
    }
    drafts.sort((a, b) => (a.sourceRow ?? 0) - (b.sourceRow ?? 0));
    drafts.forEach((draft, index) => (draft.number = index + 1));
    return drafts;
  }

  // Every cell converted with the accepted mapping; only cells code can't
  // read go to the AI row reader, 50 a call, 4 calls at a time.
  private async convertSheet(batch: IImportBatch, organization: IOrganization, by: Types.ObjectId) {
    const parsed = await sheetParser.parse(await this.bytes(batch.files[0].fileId), batch.sheet);
    const context = this.context(batch, organization);
    const drafts = this.sheetRows(batch, parsed.blocks, parsed.loose, context);
    await this.progress(batch, ImportJobKind.Convert, 0, drafts.length);

    const pending: (IReaderCell & { draft: RowDraft; index: number })[] = [];
    for (const draft of drafts) {
      (draft.fields ?? []).forEach((field, index) => {
        if (field.value === undefined && READER_FIELDS.has(field.field) && !importConvert.isBlank(field.text)) {
          const column = draft.cells?.find((cell) => cell.text === field.text)?.column ?? "X";
          pending.push({ ref: `r${draft.sourceRow}.${column}.${field.field}`, field: field.field, text: field.text, draft, index });
        }
      });
    }
    let readerNotice: string | undefined;
    let done = 0;
    const batches = importAi.readerBatches(pending);
    await importAi.inParallel(batches, config.import.readerConcurrency, async (cells) => {
      try {
        const { value, run } = await importAi.readCells(batch, organization, by, cells);
        await this.metered(batch, run);
        for (const answer of value.cells) {
          const cell = cells.find((row) => row.ref === answer.ref);
          if (!cell) continue;
          const checked = importRows.checkReading(cell.field, cell.text, answer.value, context);
          if (checked) (cell.draft.fields as IImportFieldValue[])[cell.index] = checked;
        }
      } catch (error) {
        readerNotice = `Estapath AI couldn't read some cells (${reason(error)}). They are marked for you to fill in.`;
      }
      done += cells.length;
      await this.progress(batch, ImportJobKind.Convert, Math.min(drafts.length, Math.round((done / Math.max(1, pending.length)) * drafts.length)), drafts.length);
    });

    await ImportRow.deleteMany({ batchId: batch._id });
    await this.insertRows(batch, drafts);
    const { counts } = await importEvaluator.evaluate(batch, organization.timezone);
    await ImportBatch.updateOne(
      { _id: batch._id },
      { $set: { status: ImportBatchStatus.Review, counts, ...(readerNotice && { notice: readerNotice }) }, $unset: { progress: 1, dryRun: 1 }, $inc: { revision: 1 } }
    );
  }

  private async insertRows(batch: IImportBatch, drafts: RowDraft[]) {
    const rows = drafts.map((draft) => ({
      ...draft,
      batchId: batch._id,
      confidence: ImportConfidence.High,
      decision: draft.skipReason ? ImportRowDecision.Skip : ImportRowDecision.Import,
      decidedBy: DecisionBy.Rules,
      verified: false,
      edited: false,
    }));
    for (let i = 0; i < rows.length; i += 500) await ImportRow.insertMany(rows.slice(i, i + 500), { ordered: true });
  }

  // ---- photos ----------------------------------------------------------------------

  // Each page read by the AI, 3 at a time; every value re-read by code from
  // the text the model saw (rows.readPhotoCell). A page that fails is named,
  // and is read again on the next try.
  private async readPhotos(batch: IImportBatch, organization: IOrganization, by: Types.ObjectId) {
    const context = this.context(batch, organization);
    const pages = batch.files.filter((file) => !file.readAt);
    const existing = await ImportRow.countDocuments({ batchId: batch._id });
    await this.progress(batch, ImportJobKind.Read, 0, pages.length);
    const failures: string[] = [];
    let done = 0;
    const read = await importAi.inParallel(pages, config.import.photoConcurrency, async (file) => {
      try {
        const { value, run } = await importAi.readPage(batch, organization, by, file.page as number, await this.bytes(file.fileId));
        await this.metered(batch, run);
        return { file, lines: value.lines };
      } catch (error) {
        failures.push(`page ${file.page}: ${reason(error)}`);
        return { file, lines: [] };
      } finally {
        done += 1;
        await this.progress(batch, ImportJobKind.Read, done, pages.length);
      }
    });
    const drafts: RowDraft[] = [];
    for (const { file, lines } of read) {
      if (failures.some((failure) => failure.startsWith(`page ${file.page}:`))) continue;
      for (const line of lines.sort((a, b) => a.line - b.line)) {
        const fields = line.cells.map((cell) => importRows.readPhotoCell(cell.field, cell.text, cell.value, cell.confidence, context));
        const onlyNotes = fields.every((field) => field.field === ImportField.Notes || field.field === ImportField.Ignore);
        drafts.push({
          number: 0,
          ref: `photo ${file.page} line ${line.line}`,
          page: file.page,
          line: line.line,
          top: Math.min(line.top, line.bottom),
          bottom: Math.max(line.top, line.bottom),
          cells: line.cells.map((cell, index) => ({ column: columnLetter(index), text: cell.text })),
          fields,
          ...(onlyNotes && { skipReason: ImportSkipReason.NotARecord }),
        });
      }
    }
    drafts.forEach((draft, index) => (draft.number = existing + index + 1));
    await this.insertRows(batch, drafts);
    const readAt = new Date();
    const readPages = read.filter(({ file }) => !failures.some((failure) => failure.startsWith(`page ${file.page}:`))).map(({ file }) => file.page);
    await ImportBatch.updateOne({ _id: batch._id }, { $set: { "files.$[page].readAt": readAt } }, { arrayFilters: [{ "page.page": { $in: readPages } }] });
    const { counts } = await importEvaluator.evaluate(batch, organization.timezone);
    const notice = failures.length ? `Some pages couldn't be read (${failures.join("; ")}). Read them again, or take a clearer photo.` : undefined;
    await ImportBatch.updateOne(
      { _id: batch._id },
      { $set: { status: ImportBatchStatus.Review, counts, ...(notice && { notice: notice.slice(0, 500) }) }, $unset: { progress: 1, dryRun: 1 }, $inc: { revision: 1 } }
    );
  }

  // ---- dry run, import, undo ----------------------------------------------------------

  private async actor(userId: Types.ObjectId) {
    const user = await User.findById(userId).select("role status permissions").lean();
    if (!user || user.role !== Role.OwnerAdmin || user.status !== UserStatus.Active) throw new AppError(403, "Only an Owner/Admin can import, and the person who started this no longer is one.");
    return { _id: user._id, role: user.role, permissions: user.permissions ?? [] };
  }

  private async dryRun(batch: IImportBatch, organization: IOrganization, by: Types.ObjectId) {
    const started = Date.now();
    const revision = batch.revision;
    const evaluation = await importEvaluator.evaluate(batch, organization.timezone);
    const run = { batch, organization, actor: await this.actor(by), today: zonedTime.calendarDate(new Date(), organization.timezone) };
    await this.progress(batch, ImportJobKind.DryRun, 0, evaluation.buyers.length);
    const { totals, buyers } = await importExecutor.dryRun(evaluation.buyers, run, (done) => this.progress(batch, ImportJobKind.DryRun, done, evaluation.buyers.length));
    totals.rowsSkipped = evaluation.counts.skipped;
    const errors = buyers.filter((buyer) => buyer.error).map((buyer) => ({ rowNumber: evaluation.buyers.find((row) => row.key === buyer.key)?.firstRow.number ?? 0, message: buyer.error as string }));
    await ImportRow.updateMany({ batchId: batch._id, dryRunError: { $exists: true } }, { $unset: { dryRunError: 1 } });
    for (const error of errors) await ImportRow.updateOne({ batchId: batch._id, number: error.rowNumber }, { $set: { dryRunError: error.message.slice(0, 300) } });
    const dryRun = { at: new Date(), revision: revision, ok: errors.length === 0 && evaluation.buyers.length > 0, totals, buyers, errors, durationMs: Date.now() - started };
    // Kept only if nobody changed the rows meanwhile; otherwise dropped, and
    // the import says so (a change saved while the check ran).
    const kept = await ImportBatch.updateOne(
      { _id: batch._id, revision },
      { $set: { status: ImportBatchStatus.DryRun, dryRun, counts: evaluation.counts }, $unset: { progress: 1, notice: 1 } }
    );
    if (kept.matchedCount === 0) {
      await ImportBatch.updateOne({ _id: batch._id }, { $set: { status: ImportBatchStatus.Review, notice: ROWS_CHANGED_NOTICE }, $unset: { progress: 1, dryRun: 1 } });
    }
  }

  private async importAll(batch: IImportBatch, organization: IOrganization) {
    const started = Date.now();
    await ImportBatch.updateOne({ _id: batch._id }, { $set: { status: ImportBatchStatus.Importing } });
    const actor = await this.actor(batch.confirmedBy as Types.ObjectId);
    const evaluation = await importEvaluator.evaluate(batch, organization.timezone, { save: false });
    const run = { batch, organization, actor, today: zonedTime.calendarDate(new Date(), organization.timezone) };
    let done = 0;
    const failures: string[] = [];
    // Exactly what the dry run showed: a buyer it checked that can't be
    // imported now (a plot sold by hand since, say) stops the import with
    // the reason, instead of being left out quietly.
    const planned = new Set(evaluation.buyers.map((buyer) => buyer.key));
    for (const checked of batch.dryRun?.buyers ?? []) {
      if (planned.has(checked.key)) continue;
      const rows = evaluation.rows.filter((row) => row.buyerKey === checked.key);
      const issue = rows.flatMap((row) => row.issues).find((found) => found.blocking);
      failures.push(`${rows[0]?.ref ?? checked.name}: ${issue?.detail ?? "this buyer can't be imported now"}`);
    }
    await this.progress(batch, ImportJobKind.Import, 0, evaluation.buyers.length);
    const one = async (buyer: IPlannedBuyer) => {
      try {
        await withRetries(`Import ${batch.code} ${buyer.firstRow.ref}`, () => importExecutor.importBuyer(buyer, run));
      } catch (error) {
        failures.push(`${buyer.firstRow.ref}: ${reason(error)}`);
      }
      done += 1;
      if (done % 5 === 0 || done === evaluation.buyers.length) await this.progress(batch, ImportJobKind.Import, done, evaluation.buyers.length);
    };
    // The first buyer alone: its sale locks the organisation's currency, which
    // the rest would otherwise all try to write at once.
    const [first, ...rest] = evaluation.buyers;
    if (first) await one(first);
    await importAi.inParallel(rest, BUYERS_AT_ONCE, one);
    if (failures.length) {
      const total = Math.max(evaluation.buyers.length, batch.dryRun?.buyers.length ?? 0);
      const message = `${total - failures.length} of ${total} buyers were imported. ${failures.slice(0, 3).join("; ")}${failures.length > 3 ? " …" : ""} Try again to import the rest.`;
      await this.failed(batch, ImportJobKind.Import, message);
      return;
    }
    const payments = evaluation.buyers.flatMap((buyer) => buyer.sales.flatMap((sale) => sale.payments));
    const result = {
      buyersCreated: evaluation.buyers.filter((buyer) => !buyer.existingBuyerId).length,
      buyersMatched: evaluation.buyers.filter((buyer) => buyer.existingBuyerId).length,
      // Counted from the records, so a resumed import counts both runs.
      unitsCreated: await Unit.countDocuments({ importBatchId: batch._id }),
      sales: evaluation.buyers.reduce((total, buyer) => total + buyer.sales.length, 0),
      payments: payments.length,
      verified: payments.filter((payment) => payment.verified).length,
      durationMs: Date.now() - started,
    };
    const importedAt = new Date();
    await ImportBatch.updateOne({ _id: batch._id }, { $set: { status: ImportBatchStatus.Done, importedAt, result }, $unset: { progress: 1, notice: 1 } });
    // D11: the raw rows go 90 days after the import; the records and totals stay.
    await ImportRow.updateMany({ batchId: batch._id }, { $set: { purgeAt: new Date(importedAt.getTime() + config.import.rowsKeptDays * DAY_MS) } });
    await this.audit(batch, AuditAction.ImportCompleted, { ...result });
  }

  private async undo(batch: IImportBatch, organization: IOrganization) {
    const actor = await this.actor(batch.undoneBy as Types.ObjectId);
    const blockers = await importExecutor.undoBlockers(batch, organization, actor._id);
    if (blockers.length) {
      await ImportBatch.updateOne({ _id: batch._id }, { $set: { status: ImportBatchStatus.Done, notice: blockers.map((blocker) => blocker.message).join(" ").slice(0, 500) }, $unset: { undoneBy: 1, undoReason: 1 } });
      return;
    }
    const [sales, payments, buyers] = await Promise.all([
      Sale.find({ importBatchId: batch._id }).select("buyerId").lean(),
      Payment.find({ importBatchId: batch._id }).select("initialBuyerId").lean(),
      Buyer.find({ importBatchId: batch._id }).setOptions({ withRemoved: true }).select("_id").lean(),
    ]);
    const buyerIds = [...new Set([...sales.map((sale) => String(sale.buyerId)), ...payments.map((payment) => String(payment.initialBuyerId)), ...buyers.map((buyer) => String(buyer._id))])].map((id) => new Types.ObjectId(id));
    const why = `Import ${batch.code} undone: ${batch.undoReason ?? "undone"}`.slice(0, 280);
    let done = 0;
    await this.progress(batch, ImportJobKind.Undo, 0, buyerIds.length);
    await importAi.inParallel(buyerIds, BUYERS_AT_ONCE, async (buyerId) => {
      await withRetries(`Undo ${batch.code}`, () => importExecutor.undoBuyer(batch, buyerId, actor, why));
      done += 1;
      if (done % 5 === 0 || done === buyerIds.length) await this.progress(batch, ImportJobKind.Undo, done, buyerIds.length);
    });
    await ImportBatch.updateOne({ _id: batch._id }, { $set: { status: ImportBatchStatus.Undone, undoneAt: new Date() }, $unset: { progress: 1, notice: 1 } });
    await this.audit(batch, AuditAction.ImportUndone, { buyers: buyerIds.length, sales: sales.length, payments: payments.length, reason: batch.undoReason });
  }

  // Batches nobody has touched for 7 days are abandoned; their rows go
  // 7 days after that (09 §7.2).
  private async sweep() {
    try {
      const cutoff = new Date(Date.now() - config.import.abandonedDays * DAY_MS);
      const stale = await requestContext.runAsPlatform(() =>
        ImportBatch.find({ status: { $in: [ImportBatchStatus.Uploaded, ImportBatchStatus.Mapping, ImportBatchStatus.Review, ImportBatchStatus.DryRun] }, updatedAt: { $lt: cutoff }, "job.state": { $exists: false } })
          .setOptions({ unscoped: UnscopedReason.SchedulerSweep })
          .select("_id organizationId")
          .limit(100)
          .lean()
      );
      for (const batch of stale) {
        await requestContext.runInOrganization(batch.organizationId, async () => {
          await ImportBatch.updateOne({ _id: batch._id }, { $set: { status: ImportBatchStatus.Abandoned } });
          await ImportRow.updateMany({ batchId: batch._id }, { $set: { purgeAt: new Date(Date.now() + config.import.abandonedDays * DAY_MS) } });
        });
      }
    } catch (error) {
      Logging.error(`Import clean-up did not run: ${(error as Error).message}`);
    }
  }
}

export const importJobs = new ImportJobs();
