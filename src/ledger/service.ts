import crypto from "crypto";
import { ClientSession, Types } from "mongoose";
import { LedgerOperation, ISaleBook } from "./operation";
import { book } from "./book";
import { scheduleGenerator } from "./schedule";
import { CALENDAR_DATE, LEDGER_LIMITS } from "./constants";
import {
  IApplyUnappliedInput,
  ICancelSaleInput,
  ICreateSaleInput,
  ILedgerActor,
  IMatchInput,
  IPlanChangeInput,
  IReallocateInput,
  IRecordPaymentInput,
  IRefundInput,
  IReverseInput,
  ITermsInput,
  IVerifyInput,
} from "./interface";
import { Sale } from "../sale/entity";
import { ISale, IPlanSnapshot } from "../sale/interface";
import { CancelBuyerStage } from "../sale/enum";
import { ScheduleVersion } from "../scheduleVersion/entity";
import { ScheduleVersionReason } from "../scheduleVersion/enum";
import { Instalment } from "../instalment/entity";

import { SaleAccount } from "../saleAccount/entity";
import { ISaleFigures } from "../saleAccount/interface";
import { Payment } from "../payment/entity";
import { PaymentSource } from "../payment/enum";
import { PaymentParty } from "../paymentParty/entity";
import { PaymentEvent } from "../paymentEvent/entity";
import { ChainPrefix, PaymentActorType, PaymentEventType } from "../paymentEvent/enum";
import { PaymentState } from "../paymentState/entity";
import { VerificationStatus } from "../paymentState/enum";
import { LedgerEntry } from "../ledgerEntry/entity";
import { LedgerEntryType } from "../ledgerEntry/enum";
import { Buyer } from "../buyer/entity";
import { holdBuyer } from "../buyer/hold";
import { removeAgain } from "../buyerRemoval/again";
import { BuyerStage } from "../buyer/enum";
import { setStageBySale } from "../buyer/stage";
import { Unit } from "../unit/entity";
import { UnitStatus } from "../unit/enum";
import { Estate } from "../estate/entity";
import { EstateStatus } from "../estate/enum";
import { PaymentPlan } from "../paymentPlan/entity";
import { Organization } from "../organization/entity";
import { IOrganization } from "../organization/interface";
import { Permission, Role } from "../user/enum";
import { timelineService } from "../timeline/service";
import { SystemEventType } from "../timeline/enum";
import { auditEventService } from "../auditEvent/service";
import { AuditAction, AuditEntity } from "../auditEvent/enum";
import { transactionUtil } from "../utils/transaction";
import { requestContext } from "../utils/requestContext";
import { zonedTime } from "../utils/zonedTime";
import { AppError, duplicateAs409 } from "../utils/error";
import { MessageResponse } from "../utils/enum";

const same = (a?: Types.ObjectId | string, b?: Types.ObjectId | string) => Boolean(a) && Boolean(b) && String(a) === String(b);
const chainKey = (prefix: ChainPrefix, supersedes?: Types.ObjectId) => `${prefix}:${supersedes ? String(supersedes) : "root"}`;
const APPLIED_AT_SALE_CREATION = "applied at sale creation";
const APPLIED_TO_SALE = "unapplied money applied to the sale";
const VIA_LEDGER = "ledger";

/**
 * Every money operation (spec §7.10–11, 04, 07 §10). Each runs in one
 * transaction: the events, ledger entries, caches (SaleAccount by version,
 * PaymentState by lastSequence), buyer stage, timeline and audit commit or
 * roll back together. Only this service writes ledger records.
 */
class LedgerService {
  // ---- who may act -----------------------------------------------------------

  private isOwner(actor: ILedgerActor) {
    return actor.role === Role.OwnerAdmin;
  }

  private requireOwner(actor: ILedgerActor) {
    if (!this.isOwner(actor)) throw new AppError(403, "Only an Owner/Admin can do this.");
  }

  private requirePermission(actor: ILedgerActor, permission: Permission) {
    if (!this.isOwner(actor) && !actor.permissions.includes(permission)) throw new AppError(403, "You don't have permission to do this.");
  }

  // A sales rep acts only on the buyers assigned to them; another buyer looks
  // the same as one that doesn't exist.
  // With `op`, the operation keeps the buyer for its stage sync (Part B).
  // `removedToo`: a buyer whose details were removed (18 §E3). Their money can
  // still be put right on a sale they have; nothing new is started with them.
  // `hold`: money is added for them, so a removal at the same moment must wait.
  private async requireBuyerInScope(actor: ILedgerActor, buyerId: Types.ObjectId | string, session: ClientSession, op?: LedgerOperation, removedToo = false, hold = true) {
    const buyer = hold ? await holdBuyer(buyerId, session, { removedToo }) : await Buyer.findById(buyerId).setOptions({ withRemoved: removedToo }).session(session);
    if (!buyer || (!this.isOwner(actor) && !same(buyer.assignedUserId, actor._id))) throw new AppError(404, "Buyer not found.");
    op?.rememberBuyer(buyer);
    return buyer;
  }

  private async organization(session: ClientSession): Promise<IOrganization> {
    // Once a sale has locked the currency it can't change, so the copy the
    // sign-in check loaded this request does as well as a fresh read (A3).
    const known = requestContext.knownOrganization();
    if (known?.currencyLockedAt) return known;
    const organization = await Organization.findById(requestContext.getOrganizationId()).session(session);
    if (!organization) throw new AppError(404, "Organisation not found.");
    return organization;
  }

  private conflict(description: string, data: unknown = null): never {
    throw new AppError(409, description, MessageResponse.Conflict, data);
  }

  // ---- terms -----------------------------------------------------------------

  // The terms of a sale or plan change: an active plan of the unit's estate,
  // or custom terms. Exactly one.
  private async resolveTerms(input: { paymentPlanId?: string; terms?: ITermsInput }, estateId: Types.ObjectId, session: ClientSession) {
    if (Boolean(input.paymentPlanId) === Boolean(input.terms)) throw new AppError(400, "Choose a payment plan or enter custom terms.");
    if (input.terms) return { terms: input.terms, paymentPlanId: undefined };
    const plan = await PaymentPlan.findById(input.paymentPlanId).session(session);
    if (!plan || !same(plan.estateId, estateId)) throw new AppError(404, "Payment plan not found.");
    if (!plan.isActive) this.conflict("This payment plan is no longer offered.");
    const terms: ITermsInput = {
      name: plan.name,
      depositType: plan.depositType,
      depositMinor: plan.depositMinor,
      depositBasisPoints: plan.depositBasisPoints,
      instalmentCount: plan.instalmentCount,
      instalmentAmountRule: plan.instalmentAmountRule,
      instalmentAmountMinor: plan.instalmentAmountMinor,
      frequency: plan.frequency,
    };
    return { terms, paymentPlanId: plan._id };
  }

  private snapshot(terms: ITermsInput, firstDueDate: string, paymentPlanId?: Types.ObjectId): IPlanSnapshot {
    return { ...terms, paymentPlanId, firstDueDate };
  }

  private requireDate(value: string, label: string) {
    if (!CALENDAR_DATE.test(value)) throw new AppError(400, `${label} must be a date like 2026-01-15.`);
  }

  // ---- buyer stage -------------------------------------------------------------

  // Q32: Purchased, Paying instalments or Fully paid, from the buyer's active
  // sales (all fully paid → Fully paid; any money on them → Paying
  // instalments).
  private stageFor(figures: ISaleFigures[]) {
    if (figures.every((row) => row.isFullyPaid)) return BuyerStage.FullyPaid;
    if (figures.some((row) => row.paidMinor > 0)) return BuyerStage.PayingInstalments;
    return BuyerStage.Purchased;
  }

  private async syncBuyerStages(op: LedgerOperation, session: ClientSession) {
    const buyerIds = [...new Set(op.loadedSales().map((entry) => String(entry.sale.buyerId)))];
    for (const buyerId of buyerIds) {
      const buyer = op.knownBuyer(buyerId) ?? (await Buyer.findById(buyerId).setOptions({ withRemoved: true }).session(session));
      if (!buyer) continue;
      const active = await Sale.find({ buyerId: buyer._id, isActive: true }).session(session).select("_id").lean();
      if (!active.length) continue;
      // The figures of sales this operation holds; the others' accounts in one read (Part B).
      const unloaded = active.filter(({ _id }) => !op.loadedSales().some((entry) => same(entry.sale._id, _id))).map(({ _id }) => _id);
      const stored = unloaded.length ? await SaleAccount.find({ saleId: { $in: unloaded } }).session(session).lean() : [];
      const figures: ISaleFigures[] = [];
      for (const { _id } of active) {
        const loaded = op.loadedSales().find((entry) => same(entry.sale._id, _id));
        const account = loaded ? op.saleFigures(loaded) : stored.find((row) => same(row.saleId, _id));
        if (account) figures.push(account);
      }
      await setStageBySale(buyer, this.stageFor(figures), VIA_LEDGER, session);
    }
  }

  private async audit(action: AuditAction, entity: AuditEntity, entityId: Types.ObjectId, details: Record<string, unknown>, session: ClientSession) {
    await auditEventService.record({ action, entity, entityId, details }, session);
  }

  // ---- create sale ---------------------------------------------------------------

  private checkSaleInput(actor: ILedgerActor, input: ICreateSaleInput) {
    this.requireOwner(actor);
    this.requireDate(input.saleDate, "The sale date");
    this.requireDate(input.firstDueDate, "The first due date");
    if (input.firstDueDate < input.saleDate) throw new AppError(400, "The first due date can't be before the sale date.");
  }

  // The buyer, unit and schedule a new sale would have: the same checks and
  // arithmetic for the preview and for saving.
  private async saleSchedule(input: ICreateSaleInput, session: ClientSession, saving = true) {
    const buyer = saving ? await holdBuyer(input.buyerId, session) : await Buyer.findById(input.buyerId).session(session);
    if (!buyer) throw new AppError(404, "Buyer not found.");
    const unit = await Unit.findById(input.unitId).session(session);
    if (!unit) throw new AppError(404, "Unit not found.");
    const estate = await Estate.findById(unit.estateId).session(session);
    if (!estate || estate.status !== EstateStatus.Active) this.conflict("This unit's estate is archived.");
    if (unit.status !== UnitStatus.Available) this.conflict("This unit is no longer available.");

    const { terms, paymentPlanId } = await this.resolveTerms(input, unit.estateId, session);
    const priceMinor = input.priceMinor ?? unit.priceMinor;
    if (!Number.isSafeInteger(priceMinor) || priceMinor < 1) throw new AppError(400, "The price must be a whole amount above zero.");
    const depositMinor = scheduleGenerator.depositFor(priceMinor, terms);
    const lines = scheduleGenerator.build({ totalMinor: priceMinor, depositMinor, depositDueDate: input.saleDate, terms, firstDueDate: input.firstDueDate, nextSequence: 1 });
    return { buyer, unit, estate: estate!, terms, paymentPlanId, priceMinor, depositMinor, lines };
  }

  // The buyer's money held on them (Q23): confirmed, not on any sale.
  private async unappliedFor(buyerId: Types.ObjectId, session: ClientSession) {
    const states = await PaymentState.find({ currentBuyerId: buyerId, verificationStatus: VerificationStatus.Confirmed, unappliedMinor: { $gt: 0 } })
      .session(session)
      .select("unappliedMinor")
      .lean();
    return states.reduce((total, state) => total + state.unappliedMinor, 0);
  }

  // The schedule a sale would get, before anything is saved, and the
  // buyer's unapplied money that could go on it.
  public async previewSale(actor: ILedgerActor, input: ICreateSaleInput) {
    this.checkSaleInput(actor, input);
    return transactionUtil.run(async (session) => {
      const organization = await this.organization(session);
      const { buyer, unit, estate, terms, paymentPlanId, priceMinor, depositMinor, lines } = await this.saleSchedule(input, session, false);
      return {
        buyerId: buyer._id,
        unit: { id: unit._id, label: unit.label, priceMinor: unit.priceMinor },
        estate: { id: estate._id, name: estate.name },
        currency: organization.currency,
        priceMinor,
        depositMinor,
        terms: this.snapshot(terms, input.firstDueDate, paymentPlanId),
        instalments: lines,
        unappliedMinor: await this.unappliedFor(buyer._id, session),
      };
    });
  }


  // 07 §10: Unit (available → sold, conditional) + Sale + ScheduleVersion +
  // Instalments + SaleAccount + Buyer + Organization.currencyLockedAt (first
  // sale) + the buyer's unapplied money if applied (Q23, example 9).
  public async createSale(actor: ILedgerActor, input: ICreateSaleInput) {
    this.checkSaleInput(actor, input);

    return transactionUtil.run(async (session) => {
      const organization = await this.organization(session);
      const { buyer, unit, terms, paymentPlanId, priceMinor, depositMinor, lines } = await this.saleSchedule(input, session);

      const op = new LedgerOperation(session, actor._id, organization.currency);
      const saleId = new Types.ObjectId();
      const versionId = new Types.ObjectId();
      const instalments = lines.map((line) => ({ _id: new Types.ObjectId(), saleId, scheduleVersionId: versionId, currency: organization.currency, ...line }));
      const planSnapshot = this.snapshot(terms, input.firstDueDate, paymentPlanId);

      // The unit lock (04 §6.4): only one sale can take an available unit.
      const taken = await Unit.updateOne(
        { _id: unit._id, status: UnitStatus.Available },
        { $set: { status: UnitStatus.Sold, statusChangedAt: op.now, currentSaleId: saleId } },
        { session }
      );
      if (taken.matchedCount !== 1) this.conflict("This unit is no longer available.");

      const [sale] = await Sale.create(
        [
          {
            _id: saleId,
            buyerId: buyer._id,
            unitId: unit._id,
            estateId: unit.estateId,
            assignedUserId: buyer.assignedUserId,
            priceMinor,
            depositMinor,
            currency: organization.currency,
            planSnapshot,
            saleDate: input.saleDate,
            currentScheduleVersionId: versionId,
            createdBy: actor._id,
            importBatchId: input.importBatchId,
            importRef: input.importRef,
          },
        ],
        { session }
      ).catch(duplicateAs409("This unit already has a sale."));
      await ScheduleVersion.create(
        [
          {
            _id: versionId,
            saleId,
            version: 1,
            reason: ScheduleVersionReason.Initial,
            effectiveAt: zonedTime.startOfDate(input.saleDate, organization.timezone),
            instalmentIds: instalments.map((row) => row._id),
            planSnapshot,
            priceMinor,
            depositMinor,
            createdBy: actor._id,
          },
        ],
        { session }
      );
      await Instalment.insertMany(instalments, { session });
      const saleEntry = op.addNewSale(sale, versionId, instalments);

      // The import's dry run leaves it out: rolled back anyway, and every
      // rehearsed buyer writing it at once would collide on one document.
      if (!organization.currencyLockedAt && !transactionUtil.rehearsing()) {
        await Organization.updateOne({ _id: organization._id, currencyLockedAt: { $exists: false } }, { $set: { currencyLockedAt: op.now } }, { session });
      }

      const appliedMinor = input.applyUnapplied ? await this.applyUnappliedToSale(op, saleEntry) : 0;
      await op.finish();

      // The first sale turns payment reminders on (spec §8), except an
      // imported one: reminders wait until the Owner turns them on (D2).
      if (!buyer.hasSale && !input.importBatchId) buyer.set({ paymentReminders: true });
      buyer.set({ hasSale: true });
      await buyer.save({ session });
      await setStageBySale(buyer, this.stageFor([op.saleFigures(saleEntry)]), VIA_LEDGER, session);

      const details = { unitId: String(unit._id), unitLabel: unit.label, priceMinor, depositMinor, currency: organization.currency, plan: terms.name, instalments: lines.length, appliedMinor };
      await timelineService.recordSystem([{ buyerId: buyer._id, eventType: SystemEventType.SaleCreated, data: details }], session);
      await this.audit(AuditAction.SaleCreated, AuditEntity.Sale, saleId, details, session);
      return { sale, appliedMinor };
    });
  }

  // Q23: each of the buyer's confirmed payments with money held on the buyer
  // is re-matched to the new sale and allocated (example 9). Reading their
  // unapplied money bumps their PaymentState (rule 7).
  private async applyUnappliedToSale(op: LedgerOperation, saleEntry: ISaleBook, reason = APPLIED_AT_SALE_CREATION) {
    const candidates = await PaymentState.find({ currentBuyerId: saleEntry.sale.buyerId, verificationStatus: VerificationStatus.Confirmed, unappliedMinor: { $gt: 0 } })
      .sort({ paidAt: 1, _id: 1 })
      .session(op.session)
      .lean();
    let applied = 0;
    for (const candidate of candidates) {
      const entry = await op.payment(candidate.paymentId);
      const figures = op.paymentFigures(entry);
      if (figures.unappliedMinor <= 0) continue;
      const tip = book.matchTip(entry.events);
      const event = op.addEvent(entry, {
        type: PaymentEventType.Matched,
        chainKey: chainKey(ChainPrefix.Match, tip?._id),
        supersedesEventId: tip?._id,
        buyerId: saleEntry.sale.buyerId,
        saleId: saleEntry.sale._id,
        reason,
      });
      op.allocate(entry, saleEntry, figures.unappliedMinor, { paymentEventId: event._id });
      applied += figures.unappliedMinor;
    }
    return applied;
  }

  // Q23 after the sale exists: an Owner/Admin applies the buyer's unapplied
  // money to one of their active sales (the same re-match and allocation as
  // at sale creation).
  public async applyUnapplied(actor: ILedgerActor, input: IApplyUnappliedInput) {
    this.requireOwner(actor);
    return transactionUtil.run(async (session) => {
      const organization = await this.organization(session);
      const op = new LedgerOperation(session, actor._id, organization.currency);
      const saleEntry = await op.sale(input.saleId);
      if (!saleEntry.sale.isActive) this.conflict("This sale is cancelled.");
      const appliedMinor = await this.applyUnappliedToSale(op, saleEntry, APPLIED_TO_SALE);
      if (appliedMinor === 0) this.conflict("This buyer has no unapplied money.");
      if (input.expectedMinor !== undefined && input.expectedMinor !== appliedMinor) {
        this.conflict("The buyer's unapplied money has changed. Reload to see the new amount.");
      }
      await op.finish();
      await this.syncBuyerStages(op, session);
      const details = { appliedMinor, currency: organization.currency, unitId: String(saleEntry.sale.unitId) };
      await timelineService.recordSystem([{ buyerId: saleEntry.sale.buyerId, eventType: SystemEventType.UnappliedApplied, data: details }], session);
      await this.audit(AuditAction.SaleUnappliedApplied, AuditEntity.Sale, saleEntry.sale._id, details, session);
      return { appliedMinor };
    });
  }

  // ---- record ------------------------------------------------------------------

  // The same buyer, amount, day and reference recorded a short while ago:
  // most likely the same payment sent twice (the first answer was lost, the
  // page reloaded). Held back with the earlier one shown; the person sends
  // it again with confirmDuplicate if the buyer really paid twice (A1).
  // Reads PaymentState only when such a payment exists.
  private async refuseLikelyDuplicate(
    buyerId: Types.ObjectId,
    input: IRecordPaymentInput,
    candidates: { _id: Types.ObjectId; amountMinor: number; paidAt: Date; reference?: string; createdAt: Date }[],
    session: ClientSession,
  ) {
    const since = Date.now() - LEDGER_LIMITS.duplicateWarningHours * 3_600_000;
    const reference = (value?: string) => (value ?? "").trim().toLowerCase();
    const alike = candidates.filter(
      (row) => row.amountMinor === input.amountMinor && row.createdAt.getTime() >= since && reference(row.reference) === reference(input.reference),
    );
    if (!alike.length) return;
    const sameBuyer = await PaymentState.findOne({ paymentId: { $in: alike.map((row) => row._id) }, currentBuyerId: buyerId })
      .select("paymentId")
      .session(session)
      .lean();
    if (!sameBuyer) return;
    const earlier = alike.find((row) => same(row._id, sameBuyer.paymentId))!;
    throw new AppError(
      409,
      "A payment with the same amount, date and reference was recorded for this buyer a short while ago. Record it again only if the buyer really paid twice.",
      MessageResponse.PossibleDuplicate,
      { existingPayment: { id: String(earlier._id), amountMinor: earlier.amountMinor, paidAt: earlier.paidAt, reference: earlier.reference ?? null, recordedAt: earlier.createdAt } },
    );
  }

  // 07 §10: Payment + PaymentParty + PaymentState + PaymentEvent(matched) if
  // the buyer is known. Pending verification; no balance changes.
  public async recordPayment(actor: ILedgerActor, input: IRecordPaymentInput) {
    this.requirePermission(actor, Permission.RecordPayments);
    if (!Number.isSafeInteger(input.amountMinor) || input.amountMinor < 1) throw new AppError(400, "The amount must be a whole amount above zero.");
    if (input.paidAt.getTime() > Date.now() + 60_000) throw new AppError(400, "The payment date can't be in the future.");

    return transactionUtil.run(async (session) => {
      const organization = await this.organization(session);
      let buyerId: Types.ObjectId | undefined;
      let saleId: Types.ObjectId | undefined;
      if (input.saleId) {
        const sale = await Sale.findById(input.saleId).session(session);
        if (!sale) throw new AppError(404, "Sale not found.");
        if (input.buyerId && !same(input.buyerId, sale.buyerId)) throw new AppError(400, "That sale belongs to another buyer.");
        if (!sale.isActive) this.conflict("This sale is cancelled.");
        buyerId = sale.buyerId;
        saleId = sale._id;
      } else if (input.buyerId) {
        buyerId = new Types.ObjectId(input.buyerId);
      }
      const buyer = buyerId && (await this.requireBuyerInScope(actor, buyerId, session, undefined, Boolean(saleId)));
      if (buyer && buyer.removedAt) await removeAgain(buyer._id, session);

      const dayStart = zonedTime.startOfDay(input.paidAt, organization.timezone);
      const dayEnd = zonedTime.addDays(dayStart, 1, organization.timezone);
      const duplicates = await Payment.find({
        $or: [...(input.receiptHash ? [{ receiptHash: input.receiptHash }] : []), { amountMinor: input.amountMinor, paidAt: { $gte: dayStart, $lt: dayEnd } }],
      })
        .sort({ createdAt: -1 })
        .limit(LEDGER_LIMITS.duplicates)
        .select("_id amountMinor paidAt reference createdAt")
        .session(session)
        .lean();
      if (buyerId && input.warnDuplicate) await this.refuseLikelyDuplicate(buyerId, input, duplicates, session);

      const now = new Date();
      const paymentId = new Types.ObjectId();
      const [payment] = await Payment.create(
        [
          {
            _id: paymentId,
            amountMinor: input.amountMinor,
            currency: organization.currency,
            paidAt: input.paidAt,
            method: input.method,
            reference: input.reference,
            source: input.source ?? PaymentSource.Manual,
            receiptFileId: input.receiptFileId,
            receiptHash: input.receiptHash,
            initialBuyerId: buyerId,
            initialSaleId: saleId,
            possibleDuplicateOfIds: duplicates.map((row) => row._id),
            createdBy: actor._id,
            importBatchId: input.importBatchId,
            importRef: input.importRef,
            aiSuggestionId: input.aiSuggestionId,
          },
        ],
        { session }
      );
      await PaymentParty.create(
        [{ paymentId, senderName: input.senderName, senderBank: input.senderBank, senderAccountLast4: input.senderAccountLast4 }],
        { session }
      );
      // Association is always an event, even when known at creation (example 1).
      const matchEventId = buyerId ? new Types.ObjectId() : undefined;
      if (buyerId) {
        await PaymentEvent.create(
          [
            {
              _id: matchEventId,
              paymentId,
              sequence: 1,
              type: PaymentEventType.Matched,
              chainKey: chainKey(ChainPrefix.Match),
              buyerId,
              saleId,
              effectiveAt: now,
              actorType: PaymentActorType.User,
              actorUserId: actor._id,
            },
          ],
          { session }
        );
      }
      await PaymentState.create(
        [
          {
            paymentId,
            lastSequence: buyerId ? 1 : 0,
            verificationStatus: VerificationStatus.PendingVerification,
            currentMatchEventId: matchEventId,
            currentBuyerId: buyerId,
            currentSaleId: saleId,
            isMatched: Boolean(buyerId),
            appliedMinor: 0,
            creditMinor: 0,
            unappliedMinor: 0,
            reversedMinor: 0,
            refundedMinor: 0,
            isDuplicateFlagged: duplicates.length > 0,
            paidAt: input.paidAt,
            amountMinor: input.amountMinor,
            lastOperationId: crypto.randomUUID(),
          },
        ],
        { session }
      );
      await this.audit(
        AuditAction.PaymentRecorded,
        AuditEntity.Payment,
        paymentId,
        { amountMinor: input.amountMinor, currency: organization.currency, method: input.method, matched: Boolean(buyerId), possibleDuplicates: duplicates.length },
        session
      );
      if (input.withinTransaction) await input.withinTransaction(session, paymentId);
      return payment;
    });
  }

  // ---- verification ------------------------------------------------------------

  // 07 §10: PaymentEvent + PaymentState + LedgerEntries + SaleAccount.
  // A decision with no outcome yet starts the chain (verify:root); a
  // correction names the outcome it saw, flips it and gives a reason (04 §6).
  public async confirm(actor: ILedgerActor, input: IVerifyInput) {
    return this.verify(actor, input, PaymentEventType.VerificationConfirmed);
  }

  public async reject(actor: ILedgerActor, input: IVerifyInput) {
    return this.verify(actor, input, PaymentEventType.VerificationRejected);
  }

  private async verify(actor: ILedgerActor, input: IVerifyInput, type: PaymentEventType) {
    this.requirePermission(actor, Permission.VerifyPayments);
    return transactionUtil.run(async (session) => {
      const organization = await this.organization(session);
      const op = new LedgerOperation(session, actor._id, organization.currency);
      const entry = await op.payment(input.paymentId);
      const figures = op.paymentFigures(entry);
      if (figures.currentBuyerId) await this.requireBuyerInScope(actor, figures.currentBuyerId, session, op, true, false);
      else if (!this.isOwner(actor)) throw new AppError(404, "Payment not found.");

      // Q22: the organisation may require someone other than the recorder.
      if (organization.settings?.requireDifferentVerifier && same(entry.payment.createdBy, actor._id)) {
        throw new AppError(403, "Your organisation requires a different person to verify a payment you recorded.");
      }

      const tip = book.verificationTip(entry.events);
      const current = { verificationStatus: figures.verificationStatus, currentVerificationEventId: tip ? String(tip._id) : null };
      if (tip) {
        if (!input.supersedesEventId) this.conflict("This payment already has a verification outcome. Reload to see it.", current);
        if (!same(input.supersedesEventId, tip._id)) this.conflict("This payment's outcome was changed by someone else. Reload to see it.", current);
        if (tip.type === type) this.conflict(`This payment is already ${figures.verificationStatus}.`, current);
        if (!input.reason) throw new AppError(400, "Please give a reason for the correction.");
      } else if (input.supersedesEventId) {
        this.conflict("This payment's outcome was changed by someone else. Reload to see it.", current);
      }
      const confirming = type === PaymentEventType.VerificationConfirmed;
      if (!confirming && !input.reason) throw new AppError(400, "Please give a reason for the rejection.");
      // Rule 8: confirmed money always has a buyer.
      if (confirming && !figures.currentBuyerId) this.conflict("Match this payment to a buyer before confirming it.");
      // Correcting confirmed → rejected releases its money (your decision of
      // 5 December 2026), refused once money has been refunded or reversed.
      if (!confirming && (figures.refundedMinor > 0 || figures.reversedMinor > 0)) {
        this.conflict("This payment has a refund or reversal, so it can't be rejected now.");
      }

      const event = op.addEvent(entry, { type, chainKey: chainKey(ChainPrefix.Verify, tip?._id), supersedesEventId: tip?._id, reason: input.reason });
      const cause = { paymentEventId: event._id };
      if (confirming && figures.currentSaleId) {
        const saleEntry = await op.sale(figures.currentSaleId);
        // A cancelled sale takes no new money: it stays unapplied on the buyer.
        if (saleEntry.sale.isActive) op.allocate(entry, saleEntry, op.paymentFigures(entry).unappliedMinor, cause);
      } else if (!confirming && tip) {
        for (const saleEntry of await op.releaseAll(entry, cause)) await op.applyCredit(saleEntry, cause);
      }
      await op.finish();
      await this.syncBuyerStages(op, session);

      const action = tip ? AuditAction.PaymentVerificationCorrected : confirming ? AuditAction.PaymentConfirmed : AuditAction.PaymentRejected;
      await this.audit(action, AuditEntity.Payment, entry.payment._id, { outcome: type, supersedesEventId: tip ? String(tip._id) : undefined, reason: input.reason }, session);
      return { eventId: event._id, entries: op.writtenEntries().length };
    });
  }

  // ---- match / re-match ----------------------------------------------------------

  // 07 §10: PaymentEvent + PaymentState + LedgerEntries + SaleAccount (old
  // and new sale). Confirmed money is released from the old sale and
  // allocated to the new one in the same transaction (example 7).
  public async match(actor: ILedgerActor, input: IMatchInput) {
    this.requirePermission(actor, Permission.RecordPayments);
    return transactionUtil.run(async (session) => {
      const organization = await this.organization(session);
      const op = new LedgerOperation(session, actor._id, organization.currency);
      const entry = await op.payment(input.paymentId);
      const figures = op.paymentFigures(entry);
      const tip = book.matchTip(entry.events);
      // Moving a payment that is already matched is an Owner/Admin decision.
      if (tip) this.requireOwner(actor);
      // A rep matches only what they can see: the unmatched ones they recorded.
      else if (!this.isOwner(actor) && !same(entry.payment.createdBy, actor._id)) throw new AppError(404, "Payment not found.");

      const buyer = await this.requireBuyerInScope(actor, input.buyerId, session, op, Boolean(input.saleId));
      if (buyer.removedAt) await removeAgain(buyer._id, session);
      let saleId: Types.ObjectId | undefined;
      if (input.saleId) {
        const sale = await Sale.findById(input.saleId).session(session);
        if (!sale || !same(sale.buyerId, buyer._id)) throw new AppError(404, "Sale not found.");
        if (!sale.isActive) this.conflict("This sale is cancelled.");
        saleId = sale._id;
      }

      const current = { currentMatchEventId: tip ? String(tip._id) : null };
      if (tip) {
        if (!same(input.supersedesEventId, tip._id)) this.conflict("This payment's match was changed by someone else. Reload to see it.", current);
        if (!input.reason) throw new AppError(400, "Please give a reason for the new match.");
        if (same(tip.buyerId, buyer._id) && String(tip.saleId ?? "") === String(saleId ?? "")) this.conflict("The payment is already matched to this buyer and sale.");
      } else if (input.supersedesEventId) {
        this.conflict("This payment's match was changed by someone else. Reload to see it.", current);
      }

      const event = op.addEvent(entry, {
        type: PaymentEventType.Matched,
        chainKey: chainKey(ChainPrefix.Match, tip?._id),
        supersedesEventId: tip?._id,
        buyerId: buyer._id,
        saleId,
        reason: input.reason,
      });
      const cause = { paymentEventId: event._id };
      if (figures.verificationStatus === VerificationStatus.Confirmed) {
        const released = await op.releaseAll(entry, cause);
        if (saleId) op.allocate(entry, await op.sale(saleId), op.paymentFigures(entry).unappliedMinor, cause);
        for (const saleEntry of released) await op.applyCredit(saleEntry, cause);
      }
      await op.finish();
      await this.syncBuyerStages(op, session);
      await this.audit(
        tip ? AuditAction.PaymentRematched : AuditAction.PaymentMatched,
        AuditEntity.Payment,
        entry.payment._id,
        { buyerId: String(buyer._id), saleId: saleId ? String(saleId) : undefined, fromBuyerId: tip?.buyerId ? String(tip.buyerId) : undefined, reason: input.reason },
        session
      );
      return { eventId: event._id, entries: op.writtenEntries().length };
    });
  }

  // ---- reverse and refund ---------------------------------------------------------

  private async confirmedPayment(op: LedgerOperation, paymentId: string, verb: string) {
    const entry = await op.payment(paymentId);
    const figures = op.paymentFigures(entry);
    if (figures.verificationStatus !== VerificationStatus.Confirmed) this.conflict(`Only a confirmed payment can be ${verb}.`);
    return { entry, figures };
  }

  // Rule 3: unapplied money, then credit (newest first), then instalments
  // (latest first). Dated the payment's paidAt: as if never received.
  public async reverse(actor: ILedgerActor, input: IReverseInput) {
    this.requireOwner(actor);
    if (!input.reason) throw new AppError(400, "Please say why the payment is being reversed.");
    return transactionUtil.run(async (session) => {
      const organization = await this.organization(session);
      const op = new LedgerOperation(session, actor._id, organization.currency);
      const { entry, figures } = await this.confirmedPayment(op, input.paymentId, "reversed");
      const limitMinor = figures.confirmedMinor - figures.reversedMinor - figures.refundedMinor;
      if (input.amountMinor > limitMinor) this.conflict("That is more than can still be reversed from this payment.", { limitMinor });

      const effectiveAt = entry.payment.paidAt;
      const event = op.addEvent(entry, { type: PaymentEventType.Reversed, amountMinor: input.amountMinor, currency: organization.currency, effectiveAt, reason: input.reason });
      const cause = { paymentEventId: event._id };
      const types = { unapplied: LedgerEntryType.UnappliedReversed, credit: LedgerEntryType.CreditReversed, instalment: LedgerEntryType.AllocationReversed };
      const left = await op.takeFromPayment(entry, input.amountMinor, types, effectiveAt, cause);
      if (left !== 0) throw new Error("Ledger invariant broken: reversal not fully placed.");
      for (const saleEntry of op.loadedSales()) await op.applyCredit(saleEntry, cause);
      await op.finish();
      await this.syncBuyerStages(op, session);
      await this.audit(AuditAction.PaymentReversed, AuditEntity.Payment, entry.payment._id, { amountMinor: input.amountMinor, currency: organization.currency, reason: input.reason }, session);
      return { eventId: event._id, entries: op.writtenEntries().length };
    });
  }

  // Rule 4: unapplied money, then credit; instalments only with an explicit
  // choice (Q24). Dated the payout date.
  public async refund(actor: ILedgerActor, input: IRefundInput) {
    this.requireOwner(actor);
    if (!input.reason) throw new AppError(400, "Please say why the money is being refunded.");
    if (!input.payoutReference) throw new AppError(400, "Please enter the payout reference.");
    return transactionUtil.run(async (session) => {
      const organization = await this.organization(session);
      const op = new LedgerOperation(session, actor._id, organization.currency);
      const { entry, figures } = await this.confirmedPayment(op, input.paymentId, "refunded");
      if (input.paidOutAt.getTime() < entry.payment.paidAt.getTime()) throw new AppError(400, "The payout date can't be before the payment date.");
      if (input.paidOutAt.getTime() > Date.now() + 60_000) throw new AppError(400, "The payout date can't be in the future.");
      const limitMinor = input.fromInstalments
        ? figures.confirmedMinor - figures.reversedMinor - figures.refundedMinor
        : figures.unappliedMinor + figures.creditMinor;
      if (input.amountMinor > limitMinor) this.conflict("That is more than can be refunded from this payment.", { limitMinor });

      const effectiveAt = input.paidOutAt;
      const event = op.addEvent(entry, {
        type: PaymentEventType.Refunded,
        amountMinor: input.amountMinor,
        currency: organization.currency,
        refund: { method: input.method, payoutReference: input.payoutReference, paidOutAt: input.paidOutAt },
        effectiveAt,
        reason: input.reason,
      });
      const cause = { paymentEventId: event._id };
      const types = {
        unapplied: LedgerEntryType.UnappliedRefunded,
        credit: LedgerEntryType.CreditRefunded,
        instalment: input.fromInstalments ? LedgerEntryType.AllocationRefunded : undefined,
      };
      const left = await op.takeFromPayment(entry, input.amountMinor, types, effectiveAt, cause);
      if (left !== 0) throw new Error("Ledger invariant broken: refund not fully placed.");
      // Q24: refunded instalments are owed again (unless the sale is cancelled).
      for (const saleEntry of op.loadedSales()) await op.applyCredit(saleEntry, cause);
      await op.finish();
      await this.syncBuyerStages(op, session);
      await this.audit(
        AuditAction.PaymentRefunded,
        AuditEntity.Payment,
        entry.payment._id,
        { amountMinor: input.amountMinor, currency: organization.currency, method: input.method, fromInstalments: Boolean(input.fromInstalments), reason: input.reason },
        session
      );
      return { eventId: event._id, entries: op.writtenEntries().length };
    });
  }

  // ---- plan change -------------------------------------------------------------

  // Q26 with your decision of 5 December 2026: instalments with money on them
  // are kept; new instalments cover the new price less the kept ones; the new
  // deposit applies only if the old one had nothing paid; open credit is then
  // applied (rule 2). The price is recorded on the new schedule version.
  private checkPlanChangeInput(actor: ILedgerActor, input: IPlanChangeInput, needsReason: boolean) {
    this.requireOwner(actor);
    if (needsReason && !input.reason) throw new AppError(400, "Please say why the plan is changing.");
    this.requireDate(input.firstDueDate, "The first due date");
    if (!Number.isSafeInteger(input.priceMinor) || input.priceMinor < 1) throw new AppError(400, "The price must be a whole amount above zero.");
  }

  // Q26: instalments with money on them are kept; the rest of the new price
  // is scheduled on the new terms after them. The same for the preview and
  // for saving.
  private async planChangeSchedule(op: LedgerOperation, saleEntry: ISaleBook, input: IPlanChangeInput, organization: IOrganization) {
    const sale = saleEntry.sale;
    if (!sale.isActive) this.conflict("This sale is cancelled.");
    if (input.firstDueDate < sale.saleDate) throw new AppError(400, "The first due date can't be before the sale date.");
    const { terms, paymentPlanId } = await this.resolveTerms(input, sale.estateId, op.session);

    const kept = op.saleFigures(saleEntry).instalments.filter((row) => row.paidMinor > 0);
    const keptDueMinor = kept.reduce((total, row) => total + row.amountDueMinor, 0);
    if (input.priceMinor < keptDueMinor) {
      throw new AppError(400, "The new price can't be less than the instalments that already have money on them.", MessageResponse.Error, { keptDueMinor });
    }
    const keptDeposit = kept.find((row) => row.sequence === 0);
    const today = zonedTime.calendarDate(op.now, organization.timezone);
    const newDepositMinor = keptDeposit ? 0 : Math.min(scheduleGenerator.depositFor(input.priceMinor, terms), input.priceMinor - keptDueMinor);
    const lines = scheduleGenerator.build({
      totalMinor: input.priceMinor - keptDueMinor,
      depositMinor: newDepositMinor,
      depositDueDate: today,
      terms,
      firstDueDate: input.firstDueDate,
      nextSequence: Math.max(0, ...kept.map((row) => row.sequence)) + 1,
    });
    if (kept.length + lines.length > LEDGER_LIMITS.instalmentsPerSchedule) throw new AppError(400, "A schedule can have at most 241 instalments.");
    const depositMinor = keptDeposit ? keptDeposit.amountDueMinor : newDepositMinor;
    return { terms, paymentPlanId, kept, keptDueMinor, lines, depositMinor };
  }

  // What a plan change would give, before anything is saved: the kept
  // instalments and the new ones.
  public async previewPlanChange(actor: ILedgerActor, input: IPlanChangeInput) {
    this.checkPlanChangeInput(actor, input, false);
    return transactionUtil.run(async (session) => {
      const organization = await this.organization(session);
      const op = new LedgerOperation(session, actor._id, organization.currency);
      const saleEntry = await op.sale(input.saleId);
      const { terms, paymentPlanId, kept, keptDueMinor, lines, depositMinor } = await this.planChangeSchedule(op, saleEntry, input, organization);
      return {
        saleId: saleEntry.sale._id,
        currency: organization.currency,
        priceMinor: input.priceMinor,
        depositMinor,
        keptDueMinor,
        terms: this.snapshot(terms, input.firstDueDate, paymentPlanId),
        kept: kept.map((row) => ({ sequence: row.sequence, dueDate: row.dueDate, amountDueMinor: row.amountDueMinor, paidMinor: row.paidMinor })),
        instalments: lines,
        creditMinor: op.saleFigures(saleEntry).creditMinor,
      };
    });
  }

  public async changePlan(actor: ILedgerActor, input: IPlanChangeInput) {
    this.checkPlanChangeInput(actor, input, true);

    return transactionUtil.run(async (session) => {
      const organization = await this.organization(session);
      const op = new LedgerOperation(session, actor._id, organization.currency);
      const saleEntry = await op.sale(input.saleId);
      const sale = saleEntry.sale;
      const { terms, paymentPlanId, kept, lines, depositMinor } = await this.planChangeSchedule(op, saleEntry, input, organization);

      const previous = await ScheduleVersion.findById(saleEntry.scheduleVersionId).session(session).lean();
      if (!previous) throw new Error("Ledger invariant broken: the current schedule version is missing.");
      const versionId = new Types.ObjectId();
      const instalments = lines.map((line) => ({ _id: new Types.ObjectId(), saleId: sale._id, scheduleVersionId: versionId, currency: organization.currency, ...line }));
      const planSnapshot = this.snapshot(terms, input.firstDueDate, paymentPlanId);
      await Instalment.insertMany(instalments, { session });
      await ScheduleVersion.create(
        [
          {
            _id: versionId,
            saleId: sale._id,
            version: previous.version + 1,
            reason: ScheduleVersionReason.PlanChange,
            effectiveAt: op.now,
            instalmentIds: [...kept.map((row) => row.instalmentId), ...instalments.map((row) => row._id)],
            planSnapshot,
            priceMinor: input.priceMinor,
            depositMinor,
            changeReason: input.reason,
            createdBy: actor._id,
          },
        ],
        { session }
      );
      const from = { priceMinor: sale.priceMinor, plan: sale.planSnapshot.name, instalmentCount: sale.planSnapshot.instalmentCount, depositMinor: sale.depositMinor };
      sale.set({ priceMinor: input.priceMinor, depositMinor, planSnapshot, currentScheduleVersionId: versionId });
      await sale.save({ session });

      const keptRows = saleEntry.schedule.filter((row) => kept.some((k) => same(k.instalmentId, row._id)));
      saleEntry.schedule = [...keptRows, ...instalments];
      saleEntry.scheduleVersionId = versionId;
      await op.applyCredit(saleEntry, { scheduleVersionId: versionId });
      await op.finish();
      await this.syncBuyerStages(op, session);

      const to = { priceMinor: input.priceMinor, plan: terms.name, instalmentCount: terms.instalmentCount, depositMinor };
      const details = { from, to, keptInstalments: kept.length, newInstalments: lines.length, currency: organization.currency, reason: input.reason };
      await timelineService.recordSystem([{ buyerId: sale.buyerId, eventType: SystemEventType.SalePlanChanged, data: details }], session);
      await this.audit(AuditAction.SalePlanChanged, AuditEntity.Sale, sale._id, details, session);
      return { scheduleVersionId: versionId, entries: op.writtenEntries().length };
    });
  }

  // ---- manual re-allocation ----------------------------------------------------

  // Q28: Owner/Admin moves money from one instalment to another with a
  // reason, recorded as release + allocation pairs (newest lot first).
  public async reallocate(actor: ILedgerActor, input: IReallocateInput) {
    this.requireOwner(actor);
    if (!input.reason) throw new AppError(400, "Please say why the money is being moved.");
    if (!Number.isSafeInteger(input.amountMinor) || input.amountMinor < 1) throw new AppError(400, "The amount must be a whole amount above zero.");
    return transactionUtil.run(async (session) => {
      const organization = await this.organization(session);
      const op = new LedgerOperation(session, actor._id, organization.currency);
      const saleEntry = await op.sale(input.saleId);
      if (!saleEntry.sale.isActive) this.conflict("This sale is cancelled.");
      const figures = op.saleFigures(saleEntry).instalments;
      const from = figures.find((row) => same(row.instalmentId, input.fromInstalmentId));
      const to = figures.find((row) => same(row.instalmentId, input.toInstalmentId));
      if (!from || !to) throw new AppError(404, "Instalment not found.");
      if (same(from.instalmentId, to.instalmentId)) throw new AppError(400, "Choose two different instalments.");
      if (input.amountMinor > from.paidMinor) this.conflict("That is more than has been paid on the first instalment.", { limitMinor: from.paidMinor });
      if (input.amountMinor > to.amountDueMinor - to.paidMinor) this.conflict("That is more than the second instalment still owes.", { limitMinor: to.amountDueMinor - to.paidMinor });

      const cause = { adminReallocationId: new Types.ObjectId(), reason: input.reason };
      const open = book.openAmounts(saleEntry.rows);
      const lots = saleEntry.rows
        .filter((row) => book.isInstalmentLot(row) && same(row.instalmentId, from.instalmentId) && (open.get(String(row._id)) ?? 0) > 0)
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || String(b._id).localeCompare(String(a._id)));
      let left = input.amountMinor;
      for (const lot of lots) {
        if (left === 0) break;
        const take = Math.min(left, open.get(String(lot._id)) as number);
        await op.payment(lot.paymentId);
        // Dated now: the money really sat on the first instalment until this
        // decision (unlike a wrong match, which is dated as never made).
        const base = { buyerId: lot.buyerId, paymentId: lot.paymentId, saleId: lot.saleId, amountMinor: take, effectiveAt: op.now };
        op.addEntry({ ...base, entryType: LedgerEntryType.AllocationReleased, instalmentId: lot.instalmentId, adjustsEntryId: lot._id }, cause);
        op.addEntry({ ...base, entryType: LedgerEntryType.Allocation, instalmentId: to.instalmentId }, cause);
        left -= take;
      }
      await op.applyCredit(saleEntry, cause);
      await op.finish();
      await this.syncBuyerStages(op, session);
      const details = { fromSequence: from.sequence, toSequence: to.sequence, amountMinor: input.amountMinor, currency: organization.currency, reason: input.reason, reallocationId: String(cause.adminReallocationId) };
      await timelineService.recordSystem([{ buyerId: saleEntry.sale.buyerId, eventType: SystemEventType.SaleReallocated, data: details }], session);
      await this.audit(AuditAction.SaleReallocated, AuditEntity.Sale, saleEntry.sale._id, details, session);
      return { entries: op.writtenEntries().length };
    });
  }

  // ---- cancel ------------------------------------------------------------------

  // Q25, 07 §10: Sale + Unit + Buyer + SaleAccount. Money paid stays on the
  // ledger until refunded; the unit is available again; reminders stop when
  // it was the buyer's only active sale, and the buyer goes to the stage the
  // person chose (Negotiation, or Lost with a reason).
  public async cancelSale(actor: ILedgerActor, input: ICancelSaleInput) {
    this.requireOwner(actor);
    if (!input.reason) throw new AppError(400, "Please say why the sale is cancelled.");
    if (input.buyerStage === CancelBuyerStage.Lost && !input.lostReason) throw new AppError(400, "A lost buyer needs a reason.");
    return transactionUtil.run(async (session) => {
      const organization = await this.organization(session);
      const op = new LedgerOperation(session, actor._id, organization.currency);
      const saleEntry = await op.sale(input.saleId);
      const sale: ISale = saleEntry.sale;
      if (!sale.isActive) this.conflict("This sale is already cancelled.");
      sale.set({ isActive: false, cancelledAt: op.now, cancelledBy: actor._id, cancelReason: input.reason });
      await sale.save({ session });
      const freed = await Unit.updateOne(
        { _id: sale.unitId, currentSaleId: sale._id },
        { $set: { status: UnitStatus.Available, statusChangedAt: op.now }, $unset: { currentSaleId: 1 } },
        { session }
      );
      if (freed.matchedCount !== 1) throw new Error("Ledger invariant broken: the sold unit doesn't point at its sale.");
      await op.finish();

      const buyer = await Buyer.findById(sale.buyerId).setOptions({ withRemoved: true }).session(session);
      const othersActive = await Sale.countDocuments({ buyerId: sale.buyerId, isActive: true }).session(session);
      if (buyer && othersActive === 0) {
        // A removed buyer goes nowhere: nobody is asked.
        if (!input.buyerStage && !buyer.removedAt) throw new AppError(400, "This is the buyer's only sale: choose where they go, Negotiation or Lost.");
        buyer.set({ hasSale: false, paymentReminders: false, paymentRemindersPausedUntil: undefined, pauseReason: undefined });
        await buyer.save({ session });
        const stage = input.buyerStage === CancelBuyerStage.Lost ? BuyerStage.Lost : BuyerStage.Negotiation;
        await setStageBySale(buyer, stage, VIA_LEDGER, session, input.lostReason);
      } else {
        await this.syncBuyerStages(op, session);
      }
      const figures = op.saleFigures(saleEntry);
      const details = { unitId: String(sale.unitId), paidMinor: figures.paidMinor, creditMinor: figures.creditMinor, currency: organization.currency, reason: input.reason };
      await timelineService.recordSystem([{ buyerId: sale.buyerId, eventType: SystemEventType.SaleCancelled, data: details }], session);
      await this.audit(AuditAction.SaleCancelled, AuditEntity.Sale, sale._id, details, session);
      return sale;
    });
  }

  // ---- rebuild ---------------------------------------------------------------

  // The caches are only caches: these recompute them from the ledger (the
  // same arithmetic every operation uses), creating them if missing.
  public async rebuildSaleAccount(saleId: Types.ObjectId | string) {
    return transactionUtil.run(async (session) => {
      const sale = await Sale.findById(saleId).session(session);
      if (!sale) throw new AppError(404, "Sale not found.");
      const version = await ScheduleVersion.findById(sale.currentScheduleVersionId).session(session).lean();
      const schedule = await Instalment.find({ _id: { $in: version?.instalmentIds ?? [] } }).session(session).lean();
      const rows = await LedgerEntry.find({ saleId: sale._id }).session(session).lean();
      const figures = book.saleFigures(sale.currentScheduleVersionId, schedule, rows, sale.isActive);
      const existing = await SaleAccount.findOne({ saleId: sale._id }).session(session).lean();
      const fields = { ...figures, currency: sale.currency, rebuiltAt: new Date(), lastOperationId: crypto.randomUUID() };
      if (!existing) {
        await SaleAccount.create([{ saleId: sale._id, version: 0, ...fields }], { session });
        return;
      }
      const result = await SaleAccount.updateOne({ saleId: sale._id, version: existing.version }, { $set: { ...fields, version: existing.version + 1 } }, { session });
      if (result.matchedCount !== 1) throw new AppError(409, "The sale changed while rebuilding. Please try again.");
    });
  }

  public async rebuildPaymentState(paymentId: Types.ObjectId | string) {
    return transactionUtil.run(async (session) => {
      const payment = await Payment.findById(paymentId).session(session);
      if (!payment) throw new AppError(404, "Payment not found.");
      const events = await PaymentEvent.find({ paymentId: payment._id }).sort({ sequence: 1 }).session(session).lean();
      const rows = await LedgerEntry.find({ paymentId: payment._id }).session(session).lean();
      const { confirmedMinor: _confirmed, ...figures } = book.paymentFigures(payment.amountMinor, events, rows);
      const lastSequence = events.length ? events[events.length - 1].sequence : 0;
      const existing = await PaymentState.findOne({ paymentId: payment._id }).session(session).lean();
      const fields = {
        ...figures,
        lastSequence,
        isDuplicateFlagged: payment.possibleDuplicateOfIds.length > 0,
        paidAt: payment.paidAt,
        amountMinor: payment.amountMinor,
        lastOperationId: crypto.randomUUID(),
      };
      if (!existing) {
        await PaymentState.create([{ paymentId: payment._id, ...fields }], { session });
        return;
      }
      const $unset = Object.fromEntries(Object.entries(fields).filter(([, value]) => value === undefined).map(([name]) => [name, 1]));
      const result = await PaymentState.updateOne({ paymentId: payment._id, lastSequence: existing.lastSequence }, { $set: fields, ...(Object.keys($unset).length && { $unset }) }, { session });
      if (result.matchedCount !== 1) throw new AppError(409, "The payment changed while rebuilding. Please try again.");
    });
  }
}

export const ledgerService = new LedgerService();

