import { ClientSession, Types } from "mongoose";
import config from "../config";
import { IImportBatch, IDryRunBuyer, IDryRunSale, IImportTotals, IUndoBlocker } from "./interface";
import { IPlannedBuyer, IPlannedSale } from "./evaluate";
import { UndoBlock } from "./enum";
import { importAi } from "./ai";
import { ledgerService } from "../ledger/service";
import { ILedgerActor } from "../ledger/interface";
import { buyerService } from "../buyer/service";
import { Buyer } from "../buyer/entity";
import { BuyerLocationType, BuyerSource, BuyerStage } from "../buyer/enum";
import Logging from "../utils/loggin";
import { buyerContactService } from "../buyerContact/service";
import { ContactSource } from "../buyerContact/enum";
import { PreferredChannel } from "../buyer/enum";
import { unitService } from "../unit/service";
import { Unit } from "../unit/entity";
import { UnitStatus } from "../unit/enum";
import { Sale } from "../sale/entity";
import { CancelBuyerStage } from "../sale/enum";
import { saleService } from "../sale/service";
import { SaleAccount } from "../saleAccount/entity";
import { ISaleAccount } from "../saleAccount/interface";
import { Payment } from "../payment/entity";
import { PaymentMethod, PaymentSource } from "../payment/enum";
import { PaymentState } from "../paymentState/entity";
import { VerificationStatus } from "../paymentState/enum";
import { PaymentEvent } from "../paymentEvent/entity";
import { PaymentEventType } from "../paymentEvent/enum";
import { LedgerEntry } from "../ledgerEntry/entity";
import { ScheduleVersion } from "../scheduleVersion/entity";
import { ImportRow } from "../importRow/entity";
import { IOrganization } from "../organization/interface";
import { Role } from "../user/enum";
import { timelineService } from "../timeline/service";
import { SystemEventType } from "../timeline/enum";
import { auditEventService } from "../auditEvent/service";
import { AuditAction, AuditEntity } from "../auditEvent/enum";
import { transactionUtil } from "../utils/transaction";
import { zonedTime } from "../utils/zonedTime";
import { AppError } from "../utils/error";

export interface IExecution {
  batch: IImportBatch;
  organization: IOrganization;
  actor: ILedgerActor;
  today: string;
}

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
const DAY_MS = 24 * 60 * 60 * 1000;

// Buyers are independent: each is one transaction, several at a time. Two
// buyers never write the same record, so they don't wait for each other.
export const BUYERS_AT_ONCE = 16;

/**
 * Runs an import through the ledger's own operations (09 §1 rule 1): the
 * buyer, then each sale with createSale, each payment with recordPayment and,
 * when marked verified, confirm. One transaction per buyer: committed for
 * the import, rolled back for the dry run (09 §6), so the two can't disagree.
 */
class ImportExecutor {
  private async createBuyer(planned: IPlannedBuyer, run: IExecution, session: ClientSession) {
    const now = new Date();
    const buyer = await buyerService.create(
      {
        name: planned.name,
        nameLower: buyerService.nameKey(planned.name),
        phoneE164: planned.phoneE164,
        source: BuyerSource.Import,
        locationType: BuyerLocationType.InCountry,
        countryCode: run.organization.country,
        timezone: run.organization.timezone,
        currency: run.organization.currency,
        stage: BuyerStage.Enquiry,
        stageChangedAt: now,
        enquiredAt: now,
        createdBy: run.actor._id,
        importBatchId: run.batch._id,
        importRef: planned.firstRow.ref,
      },
      session
    );
    if (planned.phoneE164) await buyerContactService.addPhone(buyer._id, planned.phoneE164, PreferredChannel.WhatsApp, session, ContactSource.Import);
    await timelineService.recordSystem([{ buyerId: buyer._id, eventType: SystemEventType.BuyerCreated, data: { stage: buyer.stage, source: buyer.source, importBatch: run.batch.code } }], session);
    await auditEventService.record({ action: AuditAction.BuyerCreated, entity: AuditEntity.Buyer, entityId: buyer._id, details: { stage: buyer.stage, source: buyer.source, importBatch: run.batch.code } }, session);
    return buyer._id;
  }

  private async unitFor(sale: IPlannedSale, run: IExecution, session: ClientSession) {
    if (sale.existingUnitId) return { unitId: sale.existingUnitId, created: false };
    if (!sale.template) throw new AppError(409, `Plot ${sale.unitLabel} isn't on this estate.`);
    const unit = await unitService.createUnit(
      {
        label: sale.unitLabel,
        type: sale.template.type,
        size: sale.template.size,
        priceMinor: sale.priceMinor,
        estateId: run.batch.estateId,
        currency: run.organization.currency,
        createdBy: run.actor._id,
        importBatchId: run.batch._id,
        importRef: sale.firstRow.ref,
      } as Parameters<typeof unitService.createUnit>[0],
      session
    );
    await auditEventService.record({ action: AuditAction.UnitCreated, entity: AuditEntity.Unit, entityId: unit._id, details: { label: unit.label, estateId: String(run.batch.estateId), importBatch: run.batch.code } }, session);
    return { unitId: unit._id, created: true };
  }

  // One buyer, everything they have in the file. Returns what was made.
  private async buyer(planned: IPlannedBuyer, run: IExecution, session: ClientSession) {
    const buyerId = planned.existingBuyerId ?? (await this.createBuyer(planned, run, session));
    const made: { saleId: Types.ObjectId; unitId: Types.ObjectId; unitCreated: boolean; sale: IPlannedSale; payments: { rowId: Types.ObjectId; paymentId: Types.ObjectId; verified: boolean }[] }[] = [];
    for (const sale of planned.sales) {
      const { unitId, created } = await this.unitFor(sale, run, session);
      const terms = "paymentPlanId" in sale.plan ? { paymentPlanId: String(sale.plan.paymentPlanId) } : { terms: sale.plan.terms };
      const { sale: saved } = await ledgerService.createSale(run.actor, {
        buyerId: String(buyerId),
        unitId: String(unitId),
        priceMinor: sale.priceMinor,
        ...terms,
        saleDate: sale.saleDate,
        firstDueDate: sale.firstDueDate,
        importBatchId: run.batch._id,
        importRef: sale.firstRow.ref,
      });
      const payments = [];
      for (const payment of sale.payments) {
        const recorded = await ledgerService.recordPayment(run.actor, {
          amountMinor: payment.amountMinor,
          paidAt: zonedTime.startOfDate(payment.paidOn, run.organization.timezone),
          method: PaymentMethod.Other,
          reference: payment.reference ?? payment.ref,
          source: PaymentSource.Import,
          saleId: String(saved._id),
          importBatchId: run.batch._id,
          importRef: payment.ref,
        });
        // Q51: a person marked it verified against their records.
        if (payment.verified) await ledgerService.confirm(run.actor, { paymentId: String(recorded._id), reason: `Verified in import ${run.batch.code}` });
        payments.push({ rowId: payment.rowId, paymentId: recorded._id, verified: payment.verified });
      }
      made.push({ saleId: saved._id, unitId, unitCreated: created, sale, payments });
    }
    return { buyerId, made };
  }

  private async figures(saleIds: Types.ObjectId[], today: string, session: ClientSession) {
    const accounts = await SaleAccount.find({ saleId: { $in: saleIds } }).session(session).lean<ISaleAccount[]>();
    return new Map(accounts.map((account) => [String(account.saleId), saleService.figures(account, true, today)]));
  }

  // ---- the dry run ---------------------------------------------------------------

  private async rehearseBuyer(planned: IPlannedBuyer, run: IExecution): Promise<{ line: IDryRunBuyer; asImported: { balanceMinor: number; overdueMinor: number }[] }> {
    const line: IDryRunBuyer = {
      key: planned.key,
      name: planned.name,
      phoneE164: planned.phoneE164,
      existingBuyerId: planned.existingBuyerId,
      sales: [],
      priceMinor: 0,
      paidMinor: 0,
      balanceMinor: 0,
      overdueMinor: 0,
      creditMinor: 0,
      paidAsImportedMinor: 0,
      flagged: false,
    };
    const asImportedSales: { balanceMinor: number; overdueMinor: number }[] = [];
    try {
      return await transactionUtil.rehearse(async (session) => {
        const { made } = await this.buyer(planned, run, session);
        const saleIds = made.map((sale) => sale.saleId);
        const asImported = await this.figures(saleIds, run.today, session);
        // "If confirmed": the payments not marked verified confirmed too, by a
        // stand-in verifier (so Q22's different-person rule can't stop the
        // preview). All of it is rolled back with the rest.
        const stand: ILedgerActor = { _id: new Types.ObjectId(), role: Role.OwnerAdmin, permissions: [] };
        for (const sale of made) {
          for (const payment of sale.payments) if (!payment.verified) await ledgerService.confirm(stand, { paymentId: String(payment.paymentId) });
        }
        const confirmed = made.some((sale) => sale.payments.some((payment) => !payment.verified)) ? await this.figures(saleIds, run.today, session) : asImported;
        for (const sale of made) {
          const all = confirmed.get(String(sale.saleId));
          const own = asImported.get(String(sale.saleId));
          if (!all || !own) continue;
          const row: IDryRunSale = {
            unitLabel: sale.sale.unitLabel,
            priceMinor: sale.sale.priceMinor,
            paidMinor: all.figures.paidMinor,
            balanceMinor: all.figures.balanceMinor,
            overdueMinor: all.figures.overdueMinor,
            creditMinor: all.figures.creditMinor,
            instalments: all.instalments.map((instalment) => ({ dueDate: instalment.dueDate, amountDueMinor: instalment.amountDueMinor, paidMinor: instalment.paidMinor })),
          };
          line.sales.push(row);
          line.priceMinor += row.priceMinor;
          line.paidMinor += row.paidMinor;
          line.balanceMinor += row.balanceMinor;
          line.overdueMinor += row.overdueMinor;
          line.creditMinor += row.creditMinor;
          line.paidAsImportedMinor += own.figures.paidMinor;
          asImportedSales.push({ balanceMinor: own.figures.balanceMinor, overdueMinor: own.figures.overdueMinor });
        }
        line.flagged = line.creditMinor > 0 || line.paidMinor > line.priceMinor;
        return { line, asImported: asImportedSales };
      });
    } catch (error) {
      // The person sees a plain line; the reason is kept for whoever looks into it.
      if (!(error instanceof AppError)) Logging.warn(`Import ${run.batch.code} dry run, ${planned.firstRow.ref}: ${(error as Error).message}`);
      return { line: { ...line, error: `${planned.firstRow.ref}: ${error instanceof AppError ? error.message : "this buyer couldn't be imported."}` }, asImported: [] };
    }
  }

  public async dryRun(planned: IPlannedBuyer[], run: IExecution, onProgress: (done: number) => Promise<void>) {
    let done = 0;
    const results = await importAi.inParallel(planned, BUYERS_AT_ONCE, async (buyer) => {
      const result = await this.rehearseBuyer(buyer, run);
      done += 1;
      if (done % 10 === 0 || done === planned.length) await onProgress(done);
      return result;
    });
    const lines = results.map((result) => result.line);
    const good = lines.filter((line) => !line.error);
    const asImported = results.flatMap((result) => result.asImported);
    const payments = planned.flatMap((buyer) => buyer.sales.flatMap((sale) => sale.payments));
    const totals: IImportTotals = {
      buyers: planned.length,
      newBuyers: planned.filter((buyer) => !buyer.existingBuyerId).length,
      matchedBuyers: planned.filter((buyer) => buyer.existingBuyerId).length,
      sales: sum(planned.map((buyer) => buyer.sales.length)),
      payments: payments.length,
      verifiedPayments: payments.filter((payment) => payment.verified).length,
      verifiedMinor: sum(payments.filter((payment) => payment.verified).map((payment) => payment.amountMinor)),
      priceMinor: sum(good.map((line) => line.priceMinor)),
      paidMinor: sum(good.map((line) => line.paidMinor)),
      balanceMinor: sum(good.map((line) => line.balanceMinor)),
      overdueMinor: sum(good.map((line) => line.overdueMinor)),
      creditMinor: sum(good.map((line) => line.creditMinor)),
      paidAsImportedMinor: sum(good.map((line) => line.paidAsImportedMinor)),
      balanceAsImportedMinor: sum(asImported.map((row) => row.balanceMinor)),
      overdueAsImportedMinor: sum(asImported.map((row) => row.overdueMinor)),
      rowsSkipped: 0,
    };
    const buyers = [...lines];
    // Flagged buyers first, then the file's order.
    buyers.sort((a, b) => Number(Boolean(b.error) || b.flagged) - Number(Boolean(a.error) || a.flagged));
    return { totals, buyers };
  }

  // ---- the import ------------------------------------------------------------------

  public async importBuyer(planned: IPlannedBuyer, run: IExecution) {
    // A worker that restarted mid-batch: this buyer is already in (09 §7.3).
    const first = await ImportRow.findById(planned.firstRow.id).select("importedAt").lean();
    if (first?.importedAt) return { skipped: true, unitsCreated: 0 };
    return transactionUtil.together(async (session) => {
      const { buyerId, made } = await this.buyer(planned, run, session);
      const importedAt = new Date();
      const operations = planned.rowIds.map((rowId) => {
        const sale = made.find((row) => row.sale.rowIds.some((id) => String(id) === String(rowId)));
        const payment = sale?.payments.find((row) => String(row.rowId) === String(rowId));
        return {
          updateOne: {
            filter: { _id: rowId },
            update: { $set: { importedAt, created: { buyerId, ...(sale && { saleId: sale.saleId, unitId: sale.unitId }), ...(payment && { paymentId: payment.paymentId }) } } },
          },
        };
      });
      await ImportRow.bulkWrite(operations, { session });
      return { skipped: false, unitsCreated: made.filter((row) => row.unitCreated).length };
    });
  }

  // ---- undo --------------------------------------------------------------------------

  // Everything that stops an undo, all checked before anything is undone (09 §8).
  public async undoBlockers(batch: IImportBatch, organization: IOrganization, actorId: Types.ObjectId): Promise<IUndoBlocker[]> {
    const blockers: IUndoBlocker[] = [];
    if (batch.importedAt && Date.now() - batch.importedAt.getTime() > config.import.undoDays * DAY_MS) {
      blockers.push({ block: UndoBlock.TooOld, message: `It's more than ${config.import.undoDays} days since this import.` });
    }
    const [sales, payments] = await Promise.all([
      Sale.find({ importBatchId: batch._id }).select("isActive unitId").lean(),
      Payment.find({ importBatchId: batch._id }).select("_id createdBy").lean(),
    ]);
    const saleIds = sales.map((sale) => sale._id);
    const paymentIds = payments.map((payment) => payment._id);
    const [labels, versions, otherMoney, changed, pending] = await Promise.all([
      Unit.find({ _id: { $in: sales.map((sale) => sale.unitId) } }).setOptions({ withDeleted: true }).select("label").lean(),
      ScheduleVersion.aggregate<{ _id: Types.ObjectId; count: number }>([{ $match: { saleId: { $in: saleIds } } }, { $group: { _id: "$saleId", count: { $sum: 1 } } }, { $match: { count: { $gt: 1 } } }]),
      LedgerEntry.findOne({ saleId: { $in: saleIds }, paymentId: { $nin: paymentIds } }).select("saleId").lean(),
      PaymentEvent.findOne({ paymentId: { $in: paymentIds }, $or: [{ type: { $in: [PaymentEventType.Reversed, PaymentEventType.Refunded] } }, { type: PaymentEventType.Matched, sequence: { $gt: 1 } }] })
        .select("paymentId type")
        .lean(),
      PaymentState.find({ paymentId: { $in: paymentIds }, verificationStatus: VerificationStatus.PendingVerification }).select("paymentId").lean(),
    ]);
    const label = (unitId: unknown) => labels.find((unit) => String(unit._id) === String(unitId))?.label ?? "a plot";
    const cancelled = sales.filter((sale) => !sale.isActive);
    if (cancelled.length) blockers.push({ block: UndoBlock.SaleCancelled, message: `The sale of ${cancelled.map((sale) => label(sale.unitId)).join(", ")} was cancelled after the import.` });
    if (versions.length) {
      const names = versions.map((version) => label(sales.find((sale) => String(sale._id) === String(version._id))?.unitId)).join(", ");
      blockers.push({ block: UndoBlock.PlanChanged, message: `The plan of ${names} was changed after the import.` });
    }
    if (otherMoney) {
      blockers.push({ block: UndoBlock.OtherMoneyOnSale, message: `A payment recorded in Estapath is on the sale of ${label(sales.find((sale) => String(sale._id) === String(otherMoney.saleId))?.unitId)}.` });
    }
    if (changed) blockers.push({ block: UndoBlock.PaymentChanged, message: "An imported payment was refunded, reversed or moved to another buyer or sale after the import." });
    const pendingIds = new Set(pending.map((state) => String(state.paymentId)));
    if (organization.settings?.requireDifferentVerifier && payments.some((payment) => pendingIds.has(String(payment._id)) && String(payment.createdBy) === String(actorId))) {
      blockers.push({ block: UndoBlock.DifferentPersonNeeded, message: "Your organisation requires a different person to decide on payments you recorded. Ask another Owner/Admin to undo this import." });
    }
    return blockers;
  }

  // One buyer's imported records, undone with the correcting operations:
  // payments reversed in full (or rejected while pending), sales cancelled,
  // then imported plots and buyers with nothing else attached archived.
  public async undoBuyer(batch: IImportBatch, buyerId: Types.ObjectId, actor: ILedgerActor, reason: string) {
    return transactionUtil.together(async (session) => {
      const sales = await Sale.find({ importBatchId: batch._id, buyerId }).session(session).lean();
      const payments = await Payment.find({ importBatchId: batch._id, initialBuyerId: buyerId }).select("_id").session(session).lean();
      const states = await PaymentState.find({ paymentId: { $in: payments.map((payment) => payment._id) } }).session(session).lean();
      for (const state of states) {
        if (state.verificationStatus === VerificationStatus.Confirmed) {
          const left = state.amountMinor - state.reversedMinor - state.refundedMinor;
          if (left > 0) await ledgerService.reverse(actor, { paymentId: String(state.paymentId), amountMinor: left, reason });
        } else if (state.verificationStatus === VerificationStatus.PendingVerification) {
          await ledgerService.reject(actor, { paymentId: String(state.paymentId), reason });
        }
      }
      for (const sale of sales) {
        if (sale.isActive) await ledgerService.cancelSale(actor, { saleId: String(sale._id), reason, buyerStage: CancelBuyerStage.Negotiation });
      }
      const units = await Unit.find({ importBatchId: batch._id, _id: { $in: sales.map((sale) => sale.unitId) }, status: UnitStatus.Available }).session(session);
      for (const unit of units) {
        const others = await Sale.countDocuments({ unitId: unit._id, importBatchId: { $ne: batch._id } }).session(session);
        if (!others) await unit.softDelete(actor._id, session);
      }
      const buyer = await Buyer.findOne({ _id: buyerId, importBatchId: batch._id }).setOptions({ withRemoved: true }).session(session);
      if (buyer) {
        // One at a time: a transaction runs its operations in order.
        const otherSales = await Sale.countDocuments({ buyerId, importBatchId: { $ne: batch._id } }).session(session);
        const otherPayments = await PaymentState.countDocuments({ currentBuyerId: buyerId, paymentId: { $nin: payments.map((payment) => payment._id) } }).session(session);
        if (!otherSales && !otherPayments) {
          await buyer.softDelete(actor._id, session);
          // As removing a buyer by hand does: their numbers become free.
          await buyerContactService.detach(buyer._id, session);
        }
      }
    });
  }
}

export const importExecutor = new ImportExecutor();
