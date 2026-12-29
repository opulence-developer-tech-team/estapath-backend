import { ClientSession, Types } from "mongoose";
import { marketConfig } from "../config/market";
import { IBuyer } from "../buyer/interface";
import { ChatImport } from "../chatImport/entity";
import { ChatImportStatus } from "../chatImport/enum";
import { ImportBatch } from "../importBatch/entity";
import { ImportBatchStatus } from "../importBatch/enum";
import { ImportRow } from "../importRow/entity";
import { Inspection } from "../inspection/entity";
import { InspectionStatus } from "../inspection/enum";
import { LedgerEntry } from "../ledgerEntry/entity";
import { IOrganization } from "../organization/interface";
import { Payment } from "../payment/entity";
import { PaymentState } from "../paymentState/entity";
import { IPaymentState } from "../paymentState/interface";
import { VerificationStatus } from "../paymentState/enum";
import { Sale } from "../sale/entity";
import { ISale } from "../sale/interface";
import { SaleAccount } from "../saleAccount/entity";
import { Unit } from "../unit/entity";
import { words } from "../utils/words";
import { RemovalBlock } from "./enum";
import { IRemovalBlocker } from "./interface";

const ENDED_IMPORTS = [ImportBatchStatus.Done, ImportBatchStatus.Undone, ImportBatchStatus.Abandoned, ImportBatchStatus.Failed];
// Only while the machine is at it: one that waits for a person goes with the buyer.
const OPEN_CHATS = [ChatImportStatus.Saving, ChatImportStatus.Reading];
const LAW_NOT_ANSWERED = "This buyer has paid you. The law may ask you to keep some of their details, and Estapath is waiting for a lawyer's answer, so their details can't be removed yet.";

export interface IRemovalCheck {
  blockers: IRemovalBlocker[];
  hadMoneyConfirmed: boolean;
  // The day the locked record is erased. None: nothing is kept.
  eraseAt?: Date;
  cancelledPaidMinor: number;
}

// What the caller has read already.
interface IKnownMoney {
  sales: Pick<ISale, "saleDate" | "cancelledAt">[];
  states: Pick<IPaymentState, "paymentId" | "verificationStatus">[];
}

/**
 * Whether money of theirs was ever confirmed, and until when their name must
 * then be kept (18 §E1): so many years after the last payment, or the end of
 * the last sale if that is later.
 */
export const mustKeep = async (buyerId: Types.ObjectId, organization: IOrganization, session: ClientSession | null, now = new Date(), known?: IKnownMoney): Promise<{ hadMoneyConfirmed: boolean; isAnswered: boolean; eraseAt?: Date }> => {
  // Even if it was reversed or refunded later: the ledger has a line for the
  // buyer only once money was confirmed on them.
  const hadMoneyConfirmed = Boolean(await LedgerEntry.exists({ buyerId }).session(session));
  const years = marketConfig.identityRecordYears(organization.country);
  const answer = { hadMoneyConfirmed, isAnswered: years !== undefined };
  if (!hadMoneyConfirmed || !years) return answer;

  const states = known?.states ?? (await PaymentState.find({ currentBuyerId: buyerId }).select("paymentId verificationStatus").session(session).lean());
  const paidIds = states.filter((state) => state.verificationStatus === VerificationStatus.Confirmed).map((state) => state.paymentId);
  const paid = paidIds.length ? await Payment.find({ _id: { $in: paidIds } }).select("paidAt").session(session).lean() : [];
  const sales = known?.sales ?? (await Sale.find({ buyerId }).setOptions({ withDeleted: true }).select("cancelledAt saleDate").session(session).lean());
  const ends = [...paid.map((payment) => payment.paidAt), ...sales.map((sale) => sale.cancelledAt ?? new Date(`${sale.saleDate}T00:00:00Z`))];
  // Money that has since moved to somebody else: from today, never too early.
  const eraseAt = ends.length ? new Date(Math.max(...ends.map((end) => end.getTime()))) : new Date(now);
  eraseAt.setUTCFullYear(eraseAt.getUTCFullYear() + years);
  // Their time is up already: nothing is kept.
  return eraseAt > now ? { ...answer, eraseAt } : answer;
};

/**
 * What stands in the way of removing a buyer's details, and what must be kept
 * (18 §E1, §E3). Read inside the removal's own transaction too, so what was
 * shown and what is true at that moment can't differ.
 */
export const checkRemoval = async (buyer: IBuyer, organization: IOrganization, session: ClientSession | null, now = new Date()): Promise<IRemovalCheck> => {
  const { currency } = organization;
  const money = (minor: number) => words.money(minor, currency, organization.locale);
  const blockers: IRemovalBlocker[] = [];

  // One at a time: a transaction runs its operations in order.
  const sales = await Sale.find({ buyerId: buyer._id }).setOptions({ withDeleted: true }).select("unitId cancelledAt saleDate").session(session).lean();
  const accounts = sales.length ? await SaleAccount.find({ saleId: { $in: sales.map((sale) => sale._id) } }).session(session).lean() : [];
  const units = sales.length ? await Unit.find({ _id: { $in: sales.map((sale) => sale.unitId) } }).setOptions({ withDeleted: true }).select("label").session(session).lean() : [];
  const plotOf = (saleId: Types.ObjectId) => {
    const sale = sales.find((row) => String(row._id) === String(saleId));
    return units.find((unit) => String(unit._id) === String(sale?.unitId))?.label ?? "a plot";
  };
  for (const account of accounts) {
    const saleId = String(account.saleId);
    if (account.isActive && account.balanceMinor > 0) blockers.push({ block: RemovalBlock.OwesOnSale, message: `They still owe ${money(account.balanceMinor)} on ${plotOf(account.saleId)}.`, saleId });
    if (account.creditMinor > 0) blockers.push({ block: RemovalBlock.RefundDue, message: `They paid ${money(account.creditMinor)} too much on ${plotOf(account.saleId)}. Refund it first.`, saleId });
  }
  const cancelledPaidMinor = accounts.filter((account) => !account.isActive).reduce((total, account) => total + account.paidMinor, 0);

  const states = await PaymentState.find({ currentBuyerId: buyer._id }).select("paymentId verificationStatus unappliedMinor amountMinor").session(session).lean();
  for (const state of states) {
    const paymentId = String(state.paymentId);
    if (state.verificationStatus === VerificationStatus.PendingVerification) blockers.push({ block: RemovalBlock.PaymentWaiting, message: `A payment of ${money(state.amountMinor)} is waiting to be checked.`, paymentId });
    else if (state.verificationStatus === VerificationStatus.Confirmed && state.unappliedMinor > 0) blockers.push({ block: RemovalBlock.MoneyHeld, message: `You hold ${money(state.unappliedMinor)} of theirs that isn't on any sale.`, paymentId });
  }

  const visits = await Inspection.find({ buyerId: buyer._id, status: InspectionStatus.Scheduled, scheduledAt: { $gt: now } }).select("isOnDay inspectionDayId").session(session).lean();
  for (const visit of visits) {
    if (visit.isOnDay) blockers.push({ block: RemovalBlock.VisitAhead, message: "They are on a group day that hasn't happened yet. Take them off it first.", inspectionDayId: String(visit.inspectionDayId) });
    else blockers.push({ block: RemovalBlock.VisitAhead, message: "They have an inspection that hasn't happened yet. Cancel it first.", inspectionId: String(visit._id) });
  }

  const chats = await ChatImport.find({ buyerId: buyer._id, $or: [{ status: { $in: OPEN_CHATS } }, { "job.state": { $exists: true } }] }).select("_id").session(session).lean();
  for (const chat of chats) blockers.push({ block: RemovalBlock.ChatOpen, message: "A chat with them is being read right now. Try again in a minute.", chatImportId: String(chat._id) });

  const batches = await ImportBatch.find({ $or: [{ status: { $nin: ENDED_IMPORTS } }, { "job.state": { $exists: true } }] }).select("code").session(session).lean();
  for (const batch of batches) {
    const theirs = await ImportRow.exists({ batchId: batch._id, $or: [{ "created.buyerId": buyer._id }, ...(buyer.phoneE164 ? [{ "values.phoneE164": buyer.phoneE164 }] : [])] }).session(session);
    if (theirs) blockers.push({ block: RemovalBlock.ImportOpen, message: `They are in import ${batch.code}, which isn't finished. Finish it, or abandon it, first.`, importId: String(batch._id) });
  }

  const { hadMoneyConfirmed, eraseAt, isAnswered } = await mustKeep(buyer._id, organization, session, now, { sales, states });
  if (hadMoneyConfirmed && !isAnswered) blockers.push({ block: RemovalBlock.LawNotAnswered, message: LAW_NOT_ANSWERED });
  return { blockers, hadMoneyConfirmed, cancelledPaidMinor, ...(eraseAt && { eraseAt }) };
};
