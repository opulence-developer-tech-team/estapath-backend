import { Types } from "mongoose";
import { AuditEvent } from "../auditEvent/entity";
import { AuditAction, AuditEntity } from "../auditEvent/enum";
import { auditEventService } from "../auditEvent/service";
import { Buyer } from "../buyer/entity";
import { Sale } from "../sale/entity";
import { StoredFile } from "../storedFile/entity";
import { Unit } from "../unit/entity";
import { IUser } from "../user/interface";
import { userService } from "../user/service";
import { cursorUtil } from "../utils/cursor";
import { AppError } from "../utils/error";
import { storageUtil } from "../utils/storage";
import { transactionUtil } from "../utils/transaction";
import { LOCKED_OPEN_MS } from "./constants";
import { BuyerRemoval } from "./entity";
import { IBuyerRemoval, IHiddenBuyer, IListRemovalsQuery, IOpenedRecord, IPublicRemoval } from "./interface";

const NO_RECORD = "There is no locked record for this buyer.";
const PHOTO_NOT_FOUND = "Photo not found.";
const withDeleted = { withDeleted: true };

/**
 * Settings, "Removed buyers" (18 §E1, §E3): who was removed, who is only
 * hidden, and the locked record of one who paid. The lists never hold a
 * removed buyer's name; the record is opened one at a time, with a reason.
 */
class RemovalRegistry {
  public async list({ limit, cursor, buyerId }: IListRemovalsQuery) {
    const rows = await BuyerRemoval.find({ ...(buyerId && { buyerId }), ...cursorUtil.beforeBounded("requestedAt", cursor) })
      .sort({ requestedAt: -1, _id: -1 })
      .limit(limit + 1)
      .select("buyerId requestedBy requestedAt finishedAt sharedUntil eraseAt erasedAt")
      .lean<IBuyerRemoval[]>();
    const shown = rows.slice(0, limit);
    const [people, plots] = await Promise.all([userService.namesByIds(shown.map((row) => row.requestedBy)), this.plotsOf(shown.map((row) => row.buyerId))]);
    const last = shown[shown.length - 1];
    return {
      removals: shown.map((row): IPublicRemoval => ({
        id: String(row._id),
        buyerId: String(row.buyerId),
        requestedAt: row.requestedAt,
        requestedBy: people.get(String(row.requestedBy)),
        plots: plots.get(String(row.buyerId)) ?? [],
        ...(row.finishedAt && { finishedAt: row.finishedAt }),
        ...(row.sharedUntil && { sharedUntil: row.sharedUntil }),
        ...(row.eraseAt && { lockedUntil: row.eraseAt }),
        ...(row.erasedAt && { erasedAt: row.erasedAt }),
      })),
      nextCursor: rows.length > limit && last ? cursorUtil.encode(last.requestedAt, last._id) : null,
    };
  }

  // What they bought tells the Owner who a row is about, without a name.
  private async plotsOf(buyerIds: Types.ObjectId[]) {
    const plots = new Map<string, string[]>();
    const sales = buyerIds.length ? await Sale.find({ buyerId: { $in: buyerIds } }).setOptions(withDeleted).select("buyerId unitId").lean() : [];
    const units = sales.length ? await Unit.find({ _id: { $in: sales.map((sale) => sale.unitId) } }).setOptions(withDeleted).select("label").lean() : [];
    const labels = new Map(units.map((unit) => [String(unit._id), unit.label]));
    for (const { buyerId, unitId } of sales) plots.set(String(buyerId), [...(plots.get(String(buyerId)) ?? []), labels.get(String(unitId)) ?? ""].filter(Boolean));
    return plots;
  }

  // Hidden with "Remove buyer": every detail is still kept.
  public async hidden({ limit, cursor }: IListRemovalsQuery) {
    const rows = await Buyer.find({ isDeleted: true, removedAt: { $exists: false }, ...cursorUtil.beforeBounded("deletedAt", cursor) })
      .setOptions(withDeleted)
      .sort({ deletedAt: -1, _id: -1 })
      .limit(limit + 1)
      .select("name deletedAt")
      .lean();
    const shown = rows.slice(0, limit);
    const last = shown[shown.length - 1];
    return {
      buyers: shown.map((row): IHiddenBuyer => ({ id: String(row._id), name: row.name, hiddenAt: row.deletedAt! })),
      nextCursor: rows.length > limit && last ? cursorUtil.encode(last.deletedAt!, last._id) : null,
    };
  }

  // Of the buyers a phone still holds a name of, those that are gone. Another
  // company's buyer is simply not among them.
  public async goneAmong(ids: string[]) {
    const rows = await BuyerRemoval.find({ buyerId: { $in: ids } }).select("buyerId").lean();
    return rows.map((row) => String(row.buyerId));
  }

  /** The locked record, for a person who said why. Each opening is in the activity log. */
  public async open(user: IUser, id: string, reason: string): Promise<IOpenedRecord> {
    return transactionUtil.run(async (session) => {
      const removal = await BuyerRemoval.findById(id).session(session).lean<IBuyerRemoval>();
      if (!removal?.locked || !removal.eraseAt) throw new AppError(404, NO_RECORD);
      await auditEventService.record({ action: AuditAction.BuyerRecordOpened, entity: AuditEntity.Buyer, entityId: removal.buyerId, actorId: user._id, details: { reason } }, session);
      const { name, phoneE164, senderNames = [], receiptFileIds = [] } = removal.locked;
      return { name, phoneE164, senderNames, photoIds: receiptFileIds.map(String), keptUntil: removal.eraseAt, openUntil: new Date(Date.now() + LOCKED_OPEN_MS) };
    });
  }

  // A photo in the locked record: only for the person who opened the record,
  // and only for a while after.
  public async photo(user: IUser, id: string, fileId: string) {
    const removal = await BuyerRemoval.findById(id).select("buyerId locked").lean<IBuyerRemoval>();
    if (!removal?.locked?.receiptFileIds?.some((kept) => String(kept) === fileId)) throw new AppError(404, PHOTO_NOT_FOUND);
    const [opened, file] = await Promise.all([
      AuditEvent.exists({ entity: AuditEntity.Buyer, entityId: removal.buyerId, createdAt: { $gt: new Date(Date.now() - LOCKED_OPEN_MS) }, action: AuditAction.BuyerRecordOpened, actorId: user._id }),
      StoredFile.findById(fileId).select("storageKey mimeType purgedAt").lean(),
    ]);
    if (!opened) throw new AppError(403, "Open the locked record again, and say why, to see its photos.");
    const bytes = file && !file.purgedAt ? await storageUtil.get(file.storageKey) : null;
    if (!file || !bytes) throw new AppError(404, PHOTO_NOT_FOUND);
    return { mimeType: file.mimeType, bytes };
  }
}

export const removalRegistry = new RemovalRegistry();
