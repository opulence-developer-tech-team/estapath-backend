import { Types } from "mongoose";
import { Buyer } from "../buyer/entity";
import { Estate } from "../estate/entity";
import { Unit } from "../unit/entity";
import { UnitStatus } from "../unit/enum";
import { PaymentPlan } from "../paymentPlan/entity";
import { Sale } from "../sale/entity";
import { Payment } from "../payment/entity";
import { PaymentMethod } from "../payment/enum";
import { PaymentState } from "../paymentState/entity";
import { ledgerService } from "../ledger/service";
import { scheduleGenerator } from "../ledger/schedule";
import { ILedgerActor } from "../ledger/interface";
import { storedFileService } from "../storedFile/service";
import { IOrganization } from "../organization/interface";
import { IUser } from "../user/interface";
import { phoneUtil } from "../utils/phone";
import { transactionUtil } from "../utils/transaction";
import { zonedTime } from "../utils/zonedTime";
import Logging from "../utils/loggin";
import { asUser, seedBuyer } from "./seedPipeline";
import { SEED_MONEY_CASES, SEED_MONEY_ESTATE, SEED_MONEY_UNITS } from "./seedSales.data";
import { unitService } from "../unit/service";
import { SeedMatch, SeedMoneyStep } from "./enum";
import { ISeedDay, ISeedMoneyCase } from "./interface";

const NAIRA = 100;
// A 1×1 PNG: the seeded receipt (its bytes are stored like any upload).
const RECEIPT_PNG = Buffer.from(
  "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8cfc0f01f0005000201a3a3d6f80000000049454e44ae426082",
  "hex"
);

const actorOf = (user: IUser): ILedgerActor => ({ _id: user._id, role: user.role, permissions: user.permissions });

// The calendar date some months and days from today in the zone.
const dayFrom = (today: string, offset: ISeedDay) => zonedTime.addCalendarDays(scheduleGenerator.addMonths(today, offset.months ?? 0), offset.days ?? 0);

// One case: its buyer, its sale, then each step in order, all through the
// ledger (one transaction per operation, as the app does it).
const seedCase = async (seed: ISeedMoneyCase, organization: IOrganization, owner: IUser, team: Map<string, IUser>) => {
  const { timezone } = organization;
  const today = zonedTime.calendarDate(new Date(), timezone);
  const at = (offset: ISeedDay = {}) => zonedTime.startOfDate(dayFrom(today, offset), timezone);
  const actor = actorOf(owner);
  const run = <T>(fn: () => Promise<T>) => asUser(organization._id, owner, fn);

  let buyerId: Types.ObjectId | undefined;
  if (seed.buyer) {
    const assignee = seed.buyer.assignee ? team.get(seed.buyer.assignee) : undefined;
    await asUser(organization._id, assignee ?? owner, () => transactionUtil.run((session) => seedBuyer(seed.buyer!, organization, assignee ?? owner, assignee, session)));
    const phoneE164 = phoneUtil.toE164(seed.buyer.phone, organization.country)!;
    buyerId = (await run(async () => await Buyer.findOne({ phoneE164 }).select("_id").lean()))!._id;
  }

  let saleId: Types.ObjectId | undefined;
  if (seed.sale && buyerId) {
    const { estateName, unitLabel, planName, saleDate, firstDueDate } = seed.sale;
    const sale = await run(async () => {
      const estate = await Estate.findOne({ name: estateName }).select("_id").lean();
      const unit = estate && (await Unit.findOne({ estateId: estate._id, label: unitLabel, status: UnitStatus.Available }).select("_id").lean());
      const plan = estate && (await PaymentPlan.findOne({ estateId: estate._id, name: planName }).select("_id").lean());
      if (!unit || !plan) throw new Error(`Seed: ${estateName} ${unitLabel} or its plan "${planName}" is missing or not available.`);
      return ledgerService.createSale(actor, {
        buyerId: String(buyerId),
        unitId: String(unit._id),
        paymentPlanId: String(plan._id),
        saleDate: dayFrom(today, saleDate),
        firstDueDate: dayFrom(today, firstDueDate),
      });
    });
    saleId = sale.sale._id;
  }

  const payments = new Map<string, string>();
  const paymentOf = (reference?: string) => {
    const id = reference && payments.get(reference);
    if (!id) throw new Error(`Seed: payment ${reference} was not recorded first.`);
    return id;
  };
  for (const step of seed.steps) {
    await run(async () => {
      switch (step.step) {
        case SeedMoneyStep.Record: {
          const match = step.matchTo ?? SeedMatch.Sale;
          const receipt = step.withReceipt ? await storedFileService.saveReceipt(owner, Buffer.concat([RECEIPT_PNG, Buffer.from(step.reference!)]), "seed-receipt.png") : undefined;
          const payment = await ledgerService.recordPayment(actor, {
            amountMinor: step.amountNaira! * NAIRA,
            paidAt: at(step.paidOn),
            method: PaymentMethod.BankTransfer,
            reference: step.reference,
            senderName: step.senderName,
            senderBank: "First Bank",
            ...(match !== SeedMatch.None && { buyerId: String(buyerId) }),
            ...(match === SeedMatch.Sale && saleId && { saleId: String(saleId) }),
            ...(receipt && { receiptFileId: new Types.ObjectId(receipt.file.id), receiptHash: receipt.file.sha256 }),
          });
          payments.set(step.reference!, String(payment._id));
          return;
        }
        case SeedMoneyStep.Confirm:
          await ledgerService.confirm(actor, { paymentId: paymentOf(step.reference) });
          return;
        case SeedMoneyStep.Reject:
          await ledgerService.reject(actor, { paymentId: paymentOf(step.reference), reason: step.reason });
          return;
        case SeedMoneyStep.CorrectToConfirmed: {
          const paymentId = paymentOf(step.reference);
          const state = await PaymentState.findOne({ paymentId }).select("currentVerificationEventId").lean();
          await ledgerService.confirm(actor, { paymentId, supersedesEventId: String(state!.currentVerificationEventId), reason: step.reason });
          return;
        }
        case SeedMoneyStep.Reverse:
          await ledgerService.reverse(actor, { paymentId: paymentOf(step.reference), amountMinor: step.amountNaira! * NAIRA, reason: step.reason! });
          return;
        case SeedMoneyStep.Refund:
          await ledgerService.refund(actor, {
            paymentId: paymentOf(step.reference),
            amountMinor: step.amountNaira! * NAIRA,
            method: PaymentMethod.BankTransfer,
            payoutReference: step.payoutReference!,
            paidOutAt: at(step.paidOn),
            reason: step.reason!,
            fromInstalments: step.fromInstalments,
          });
          return;
        case SeedMoneyStep.CancelSale:
          await ledgerService.cancelSale(actor, { saleId: String(saleId), reason: step.reason!, buyerStage: step.buyerStage, lostReason: step.lostReason });
          return;
      }
    });
  }
};

// Phase 4 for the first organisation (spec §11). Idempotent: a case whose
// first payment reference is already recorded is skipped, so it also tops
// up a database. Every payment's reference starts "SEED-".
export const seedSales = async (organization: IOrganization, team: IUser[], ownerEmail: string) => {
  const owner = team.find((user) => user.email === ownerEmail);
  if (!owner) return;
  const byEmail = new Map(team.map((user) => [user.email, user]));

  // The plots the seeded sales are on, added once (also to an existing database).
  const newUnits = await asUser(organization._id, owner, async () => {
    const estate = await Estate.findOne({ name: SEED_MONEY_ESTATE }).select("_id").lean();
    if (!estate) return -1;
    const existing = new Set((await Unit.find({ estateId: estate._id }).select("label").lean()).map((unit) => unit.label));
    const missing = SEED_MONEY_UNITS.filter((unit) => !existing.has(unit.label));
    if (missing.length) {
      await transactionUtil.run(async (session) => {
        for (const unit of missing) await unitService.createUnit({ ...unit, estateId: estate._id, currency: organization.currency, createdBy: owner._id }, session);
      });
    }
    return missing.length;
  });
  if (newUnits < 0) return;
  if (newUnits) Logging.info(`Seed: added ${newUnits} plots to ${SEED_MONEY_ESTATE} for the seeded sales`);

  let added = 0;
  for (const seed of SEED_MONEY_CASES) {
    const firstReference = seed.steps.find((step) => step.reference)?.reference;
    const exists = await asUser(organization._id, owner, async () => Boolean(await Payment.exists({ reference: firstReference })));
    if (exists) continue;
    // A case half-made by an earlier failed run: its buyer exists, its money doesn't.
    if (seed.buyer) {
      const phoneE164 = phoneUtil.toE164(seed.buyer.phone, organization.country)!;
      const buyer = await asUser(organization._id, owner, async () => await Buyer.exists({ phoneE164 }));
      if (buyer && (await asUser(organization._id, owner, async () => await Sale.exists({ buyerId: buyer._id })))) continue;
      if (buyer) {
        Logging.info(`Seed: skipping "${seed.title}": its buyer exists without its money`);
        continue;
      }
    }
    await seedCase(seed, organization, owner, byEmail);
    added++;
  }
  if (added) Logging.info(`Seed: added ${added} sales and payment cases to ${organization.name}`);
};
