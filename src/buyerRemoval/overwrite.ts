import { ClientSession, Types } from "mongoose";
import { BuyerContact } from "../buyerContact/entity";
import { IBuyer } from "../buyer/interface";
import { BuyerLocationType } from "../buyer/enum";
import { buyerService } from "../buyer/service";
import { Inspection } from "../inspection/entity";
import { IssuedReceiptParty } from "../issuedReceipt/entity";
import { IOrganization } from "../organization/interface";
import { Payment } from "../payment/entity";
import { PaymentParty } from "../paymentParty/entity";
import { PaymentState } from "../paymentState/entity";
import { StoredFile } from "../storedFile/entity";
import { REMOVED_NAME, REMOVED_WORDS } from "./constants";

const withDeleted = { withDeleted: true };

/** The buyer's own record: what figures use stays, everything personal goes. */
export const overwriteBuyer = async (buyer: IBuyer, organization: IOrganization, now: Date, session: ClientSession) => {
  buyer.set({
    name: REMOVED_NAME,
    nameLower: buyerService.nameKey(REMOVED_NAME),
    phoneE164: undefined,
    locationType: BuyerLocationType.InCountry,
    countryCode: organization.country,
    timezone: organization.timezone,
    city: undefined,
    language: undefined,
    "interests.notes": undefined,
    lostNote: undefined,
    nextAction: undefined,
    nextActionAt: undefined,
    nextActionSetAt: undefined,
    nextActionMoves: undefined,
    openMessages: undefined,
    messageDrafts: undefined,
    aiSummary: undefined,
    notes: undefined,
    importRef: undefined,
    salesAutomation: false,
    paymentReminders: false,
    paymentRemindersPausedUntil: undefined,
    pauseReason: undefined,
    removedAt: now,
  });
  await buyer.save({ session });
  await BuyerContact.updateMany({ buyerId: buyer._id }, { $set: { address: REMOVED_WORDS, active: false, isPreferred: false } }, { session });
};

/**
 * The names on their money: who sent it, whose receipt it is, and the photos.
 * Gives back what was there, for the locked record. A photo that another
 * buyer's payment also carries stays with that payment.
 */
export const overwriteMoneyNames = async (buyerId: Types.ObjectId, now: Date, session: ClientSession) => {
  const states = await PaymentState.find({ currentBuyerId: buyerId }).select("paymentId").session(session).lean();
  const paymentIds = states.map((state) => state.paymentId);
  const parties = paymentIds.length ? await PaymentParty.find({ paymentId: { $in: paymentIds }, anonymisedAt: { $exists: false } }).session(session).lean() : [];
  if (parties.length) await PaymentParty.updateMany({ _id: { $in: parties.map((party) => party._id) } }, { $set: { anonymisedAt: now }, $unset: { senderName: 1, senderBank: 1, senderAccountLast4: 1 } }, { session });
  await IssuedReceiptParty.updateMany({ buyerId, anonymisedAt: { $exists: false } }, { $set: { anonymisedAt: now, buyerName: REMOVED_NAME } }, { session });

  const payments = paymentIds.length ? await Payment.find({ _id: { $in: paymentIds }, receiptFileId: { $exists: true } }).select("receiptFileId receiptHash").session(session).lean() : [];
  const others = payments.length
    ? await Payment.find({ receiptHash: { $in: payments.flatMap((payment) => payment.receiptHash ?? []) }, _id: { $nin: paymentIds } }).select("receiptFileId").session(session).lean()
    : [];
  const shared = new Set(others.map((payment) => String(payment.receiptFileId)));
  const receiptFileIds = [...new Map(payments.map((payment) => [String(payment.receiptFileId), payment.receiptFileId as Types.ObjectId])).entries()].filter(([id]) => !shared.has(id)).map(([, id]) => id);
  if (receiptFileIds.length) await StoredFile.updateMany({ _id: { $in: receiptFileIds } }, { $set: { buyerRemovedAt: now }, $unset: { originalName: 1 } }, { session });

  const senderNames = [...new Set(parties.flatMap((party) => (party.senderName ? [party.senderName] : [])))];
  return { senderNames, receiptFileIds };
};

/** What was written about their visits. Dates, results and interest stay: figures count them. */
export const overwriteVisits = async (buyerId: Types.ObjectId, now: Date, session: ClientSession) => {
  await Inspection.updateMany({ buyerId }, { $set: { buyerRemovedAt: now }, $unset: { "mark.stageBefore.lostNote": 1 } }, { session }).setOptions(withDeleted);
  await Inspection.updateMany({ buyerId, outcome: { $exists: true } }, { $set: { "outcome.objections": [] }, $unset: { "outcome.notes": 1, "outcome.nextAction": 1, "outcome.repNote": 1 } }, { session }).setOptions(withDeleted);
  await Inspection.updateMany({ buyerId, cancelReason: { $exists: true } }, { $set: { cancelReason: REMOVED_WORDS } }, { session }).setOptions(withDeleted);
};
