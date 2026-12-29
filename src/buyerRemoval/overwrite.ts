import { ClientSession, Types } from "mongoose";
import { BuyerContact } from "../buyerContact/entity";
import { IBuyer } from "../buyer/interface";
import { BuyerLocationType } from "../buyer/enum";
import { buyerService } from "../buyer/service";
import { ImportBatch } from "../importBatch/entity";
import { ImportRow } from "../importRow/entity";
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

/**
 * Their rows in the imports whose rows are still kept (90 days), found by the
 * buyer they made, the phone number or the name; and their line in the trial
 * run. The files themselves can't be edited: they have their own last day.
 */
export const overwriteImports = async (buyer: Pick<IBuyer, "_id" | "name" | "nameLower" | "phoneE164">, session: ClientSession) => {
  const batches = await ImportBatch.find({ namesPurgedAt: { $exists: false } }).select("files sheetNames sheet notice undoReason dryRun.at").session(session).lean();
  if (!batches.length) return;
  const byName = `name:${buyer.nameLower}`;
  const theirs = {
    $or: [{ "created.buyerId": buyer._id }, { buyerKey: { $in: [byName, ...(buyer.phoneE164 ? [buyer.phoneE164] : [])] } }, ...(buyer.phoneE164 ? [{ "values.phoneE164": buyer.phoneE164 }] : [])],
  };
  const rows = await ImportRow.find({ batchId: { $in: batches.map((batch) => batch._id) }, ...theirs }).select("batchId number").session(session).lean();
  if (!rows.length) return;
  await ImportRow.updateMany(
    { _id: { $in: rows.map((row) => row._id) } },
    {
      $set: { cells: [], fields: [], issues: [], buyerKey: REMOVED_WORDS, saleKey: REMOVED_WORDS },
      $unset: { "values.buyerName": 1, "values.phoneE164": 1, "values.email": 1, "values.notes": 1, "values.reference": 1, dryRunError: 1 },
    },
    { session }
  );
  // A file, a sheet or a notice named after them.
  const clean = (text?: string) => (text && buyerService.nameKey(text).includes(buyer.nameLower) ? REMOVED_WORDS : text);
  for (const batch of batches.filter(({ _id }) => rows.some((row) => String(row.batchId) === String(_id)))) {
    const numbers = rows.filter((row) => String(row.batchId) === String(batch._id)).map((row) => row.number);
    const named = {
      ...(batch.files.some((file) => clean(file.name) !== file.name) && { files: batch.files.map((file) => ({ ...file, name: clean(file.name) })) }),
      ...(batch.sheetNames.some((name) => clean(name) !== name) && { sheetNames: batch.sheetNames.map((name) => clean(name)) }),
      ...(clean(batch.sheet) !== batch.sheet && { sheet: clean(batch.sheet) }),
      ...(clean(batch.undoReason) !== batch.undoReason && { undoReason: clean(batch.undoReason) }),
      ...(clean(batch.notice) !== batch.notice && { notice: clean(batch.notice) }),
    };
    if (Object.keys(named).length) await ImportBatch.updateOne({ _id: batch._id }, { $set: named }, { session, timestamps: false });
    if (!batch.dryRun) continue;
    await ImportBatch.updateOne(
      { _id: batch._id },
      { $set: { "dryRun.buyers.$[one].name": REMOVED_NAME, "dryRun.buyers.$[one].key": REMOVED_WORDS }, $unset: { "dryRun.buyers.$[one].phoneE164": 1, "dryRun.buyers.$[one].error": 1 }, $pull: { "dryRun.errors": { rowNumber: { $in: numbers } } } },
      { session, timestamps: false, arrayFilters: [{ $or: [{ "one.existingBuyerId": buyer._id }, { "one.key": { $in: [byName, ...(buyer.phoneE164 ? [buyer.phoneE164] : [])] } }] }] }
    );
  }
};
