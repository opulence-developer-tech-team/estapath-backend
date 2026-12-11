import config from "../config";
import { IImportBatch } from "./interface";
import { ImportBatchStatus } from "./enum";
import { IImportRow } from "../importRow/interface";
import { Estate } from "../estate/entity";
import { userService } from "../user/service";

const DAY_MS = 24 * 60 * 60 * 1000;
const id = (value: unknown) => (value ? String(value) : undefined);

// What the import screens get. Raw cells and values only for an Owner/Admin
// of the organisation (the routes allow nobody else).
class ImportPresenter {
  public async batch(batch: IImportBatch, extra: Record<string, unknown> = {}) {
    const [estate, names] = await Promise.all([
      Estate.findById(batch.estateId).setOptions({ withDeleted: true }).select("name").lean(),
      userService.namesByIds([batch.confirmedBy, batch.undoneBy].filter(Boolean) as never[]),
    ]);
    const undoUntil = batch.importedAt ? new Date(batch.importedAt.getTime() + config.import.undoDays * DAY_MS) : undefined;
    return {
      id: String(batch._id),
      code: batch.code,
      estate: { id: String(batch.estateId), name: estate?.name ?? "" },
      kind: batch.kind,
      status: batch.status,
      files: batch.files.map((file) => ({ name: file.name, format: file.format, page: file.page, read: Boolean(file.readAt) })),
      sheetNames: batch.sheetNames,
      sheet: batch.sheet,
      dateOrder: batch.dateOrder,
      currency: batch.currency,
      mapping: batch.mapping ? { proposedBy: batch.mapping.proposedBy, blocks: batch.mapping.blocks } : null,
      planChoices: batch.planChoices.map((choice) => ({ name: choice.name, paymentPlanId: id(choice.paymentPlanId), terms: choice.terms })),
      revision: batch.revision,
      counts: batch.counts,
      dryRun: batch.dryRun
        ? {
            ...batch.dryRun,
            stale: batch.dryRun.revision !== batch.revision,
            buyers: batch.dryRun.buyers.map((buyer) => ({ ...buyer, existingBuyerId: id(buyer.existingBuyerId) })),
          }
        : null,
      working: batch.job?.state ? { kind: batch.job.kind, state: batch.job.state } : null,
      progress: batch.progress?.kind ? batch.progress : null,
      notice: batch.notice ?? null,
      aiCostMicroUsd: batch.aiCostMicroUsd,
      aiRuns: batch.aiRunIds.length,
      confirmedBy: batch.confirmedBy ? { id: String(batch.confirmedBy), name: names.get(String(batch.confirmedBy)) ?? "" } : null,
      confirmedAt: batch.confirmedAt,
      importedAt: batch.importedAt,
      result: batch.result ?? null,
      undoneBy: batch.undoneBy ? { id: String(batch.undoneBy), name: names.get(String(batch.undoneBy)) ?? "" } : null,
      undoneAt: batch.undoneAt,
      undoReason: batch.undoReason,
      undoUntil: batch.status === ImportBatchStatus.Done ? undoUntil : undefined,
      createdAt: batch.createdAt,
      ...extra,
    };
  }

  public summary(batch: IImportBatch, estates: Map<string, string>) {
    return {
      id: String(batch._id),
      code: batch.code,
      estate: { id: String(batch.estateId), name: estates.get(String(batch.estateId)) ?? "" },
      kind: batch.kind,
      status: batch.status,
      name: batch.files[0]?.name,
      pages: batch.files.length,
      counts: batch.counts,
      paidMinor: batch.dryRun?.totals.paidAsImportedMinor,
      importedAt: batch.importedAt,
      createdAt: batch.createdAt,
    };
  }

  public row(row: IImportRow) {
    return {
      id: String(row._id),
      number: row.number,
      ref: row.ref,
      page: row.page,
      line: row.line,
      hasCrop: row.page !== undefined && row.top !== undefined && row.bottom !== undefined,
      cells: row.cells,
      fields: row.fields.map((field) => ({ field: field.field, text: field.text, source: field.source, value: field.value, confidence: field.confidence, ambiguous: field.ambiguous })),
      values: row.values,
      inheritedFrom: row.inheritedFrom,
      issues: row.issues,
      confidence: row.confidence,
      skipReason: row.skipReason,
      decision: row.decision,
      decidedBy: row.decidedBy,
      verified: row.verified,
      edited: row.edited,
      dryRunError: row.dryRunError,
      created: row.created ? { buyerId: id(row.created.buyerId), saleId: id(row.created.saleId), paymentId: id(row.created.paymentId) } : undefined,
    };
  }
}

export const importPresenter = new ImportPresenter();
