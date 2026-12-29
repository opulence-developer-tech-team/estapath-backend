import { Types } from "mongoose";
import { overwriteSuggestions } from "../aiSuggestion/overwrite";
import { Buyer } from "../buyer/entity";
import { BuyerContact } from "../buyerContact/entity";
import { ChatImport } from "../chatImport/entity";
import { ChatImportStatus } from "../chatImport/enum";
import { IdempotencyRecord } from "../idempotency/entity";
import { Inspection } from "../inspection/entity";
import { IOrganization } from "../organization/interface";
import { Payment } from "../payment/entity";
import { PaymentState } from "../paymentState/entity";
import { Sale } from "../sale/entity";
import { StoredFile } from "../storedFile/entity";
import { storedFileService } from "../storedFile/service";
import { overwriteTimeline } from "../timeline/overwrite";
import { transactionUtil } from "../utils/transaction";
import { mustKeep } from "./check";
import { REMOVED_ANSWER, REMOVED_WORDS } from "./constants";
import { BuyerRemoval } from "./entity";
import { RemovalStep } from "./enum";
import { IBuyerRemoval } from "./interface";
import { overwriteImportsOf } from "./imports";
import { overwriteMoneyNames, overwriteVisits } from "./overwrite";
import { identityRecord } from "./record";

const withDeleted = { withDeleted: true };
const IDS_AT_ONCE = 200;

type Step = (removal: IBuyerRemoval, organization: IOrganization) => Promise<void>;

const chatsOf = (buyerId: Types.ObjectId) => ChatImport.find({ buyerId }).select("storedFileId status removedAt").lean();
const visitsOf = (buyerId: Types.ObjectId) => Inspection.find({ buyerId }).setOptions(withDeleted).distinct("_id");
const paymentsOf = async (buyerId: Types.ObjectId) => {
  const ids = await PaymentState.find({ currentBuyerId: buyerId }).distinct("paymentId");
  return ids.length ? Payment.find({ _id: { $in: ids } }).select("receiptFileId receiptHash aiSuggestionId").lean() : [];
};

/**
 * What the first transaction overwrites, once more: a payment recorded since,
 * a visit booked in the same second. New names join the locked record, whose
 * last day is worked out again.
 */
const records: Step = async (removal, organization) => {
  const { _id, buyerId } = removal;
  const now = new Date();
  await transactionUtil.run(async (session) => {
    const found = await overwriteMoneyNames(buyerId, now, session);
    await overwriteVisits(buyerId, now, session);
    await overwriteImportsOf(buyerId, session);
    await BuyerContact.updateMany({ buyerId, address: { $ne: REMOVED_WORDS } }, { $set: { address: REMOVED_WORDS, active: false, isPreferred: false } }, { session });
    // Anything a save put back on the buyer in the same moment.
    await Buyer.updateOne({ _id: buyerId }, { $unset: { aiSummary: 1, messageDrafts: 1, openMessages: 1, notes: 1, nextAction: 1, nextActionAt: 1 } }, { session, timestamps: false }).setOptions(withDeleted);

    const { hadMoneyConfirmed, eraseAt } = await mustKeep(buyerId, organization, session, now);
    const current = (await BuyerRemoval.findById(_id).session(session)) as IBuyerRemoval;
    if (current.erasedAt && !found.senderNames.length && !found.receiptFileIds.length) return;
    current.hadMoneyConfirmed ||= hadMoneyConfirmed;
    if (eraseAt) {
      const locked = current.locked;
      const union = <T extends { toString(): string }>(one: T[] = [], two: T[] = []) => [...new Map([...one, ...two].map((value) => [String(value), value])).values()];
      current.locked = identityRecord({
        name: locked?.name,
        phoneE164: locked?.phoneE164,
        senderNames: union(locked?.senderNames, found.senderNames),
        receiptFileIds: union(locked?.receiptFileIds, found.receiptFileIds),
      });
      if (!current.eraseAt || eraseAt > current.eraseAt) current.eraseAt = eraseAt;
      current.erasedAt = undefined;
    }
    await current.save({ session });
  });
};

const suggestions: Step = async ({ buyerId }) => {
  const [visits, payments] = [await visitsOf(buyerId), await paymentsOf(buyerId)];
  await overwriteSuggestions(buyerId, {
    inspectionIds: visits,
    suggestionIds: payments.flatMap((payment) => payment.aiSuggestionId ?? []),
    receiptHashes: payments.flatMap((payment) => payment.receiptHash ?? []),
  });
};

const chats: Step = async ({ buyerId, requestedBy, requestedAt }) => {
  await ChatImport.updateMany({ buyerId, removedAt: { $exists: false } }, { $set: { removedAt: requestedAt, removedBy: requestedBy } });
  await ChatImport.updateMany(
    { buyerId },
    { $set: { status: ChatImportStatus.Removed, senders: [], unreadableLines: [] }, $unset: { originalName: 1, aiOutput: 1, notice: 1, removeReason: 1, dateExample: 1, job: 1 } }
  );
};

const timeline: Step = ({ buyerId }) => overwriteTimeline(buyerId);

/**
 * Answers kept for 48 hours, so that a save sent twice is saved once. Those
 * that speak of this buyer say nothing now; the record stays, so a save sent
 * again still isn't made twice.
 */
const answers: Step = async ({ buyerId, importIds }) => {
  const payments = await paymentsOf(buyerId);
  const ids = [
    buyerId,
    ...importIds,
    ...(await Sale.find({ buyerId }).setOptions(withDeleted).distinct("_id")),
    ...payments.map(({ _id }) => _id),
    ...payments.flatMap(({ receiptFileId }) => receiptFileId ?? []),
    ...(await visitsOf(buyerId)),
    ...(await chatsOf(buyerId)).flatMap(({ _id, storedFileId }) => [_id, storedFileId]),
  ].map(String);
  for (let from = 0; from < ids.length; from += IDS_AT_ONCE) {
    const theirs = { $regex: ids.slice(from, from + IDS_AT_ONCE).join("|") };
    // By what was asked too: the answer to a note holds the note, and no id of theirs.
    await IdempotencyRecord.updateMany({ $or: [{ route: theirs }, { responseBody: theirs }], responseBody: { $exists: true } }, { $set: { responseBody: REMOVED_ANSWER } }, { timestamps: false });
  }
};

// Whole chats, and photos nothing must keep. Last of all, so that a store
// that is down doesn't keep the words in the database waiting.
const files: Step = async (removal) => {
  const { buyerId } = removal;
  const chatFiles = (await chatsOf(buyerId)).map(({ storedFileId }) => storedFileId);
  await StoredFile.updateMany({ _id: { $in: chatFiles } }, { $unset: { originalName: 1 } });
  const locked = new Set(((await BuyerRemoval.findById(removal._id).select("locked").lean())?.locked?.receiptFileIds ?? []).map(String));
  const photos = await StoredFile.find({ _id: { $in: (await paymentsOf(buyerId)).flatMap(({ receiptFileId }) => receiptFileId ?? []) }, buyerRemovedAt: { $exists: true } }).distinct("_id");
  for (const fileId of [...chatFiles, ...photos.filter((id) => !locked.has(String(id)))]) await storedFileService.purge(fileId);
};

/** Everything there is to do, each safe to repeat. The last two only wait. */
export const removalSteps: Record<Exclude<RemovalStep, RemovalStep.SecondLook | RemovalStep.SharedFiles>, Step> = {
  [RemovalStep.Records]: records,
  [RemovalStep.Suggestions]: suggestions,
  [RemovalStep.Chats]: chats,
  [RemovalStep.Timeline]: timeline,
  [RemovalStep.Answers]: answers,
  [RemovalStep.Files]: files,
};
