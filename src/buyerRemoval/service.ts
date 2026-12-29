import { ClientSession, Types } from "mongoose";
import { AuditAction, AuditEntity } from "../auditEvent/enum";
import { auditEventService } from "../auditEvent/service";
import { Buyer } from "../buyer/entity";
import { IBuyer } from "../buyer/interface";
import { buyerService } from "../buyer/service";
import { Inspection } from "../inspection/entity";
import { InspectionDay } from "../inspectionDay/entity";
import { IOrganization } from "../organization/interface";
import { IUser } from "../user/interface";
import { utils } from "../utils";
import { MessageResponse } from "../utils/enum";
import { AppError, isDuplicateKeyError } from "../utils/error";
import { transactionUtil } from "../utils/transaction";
import { checkRemoval } from "./check";
import { IDENTITY_RECORD_KEEPS, REMOVAL_LIMITS } from "./constants";
import { BuyerRemoval } from "./entity";
import { IdentityRecordPart, RemovalStep } from "./enum";
import { IIdentityRecord, IRemovalPreview, IRemoveBuyerInput } from "./interface";
import { overwriteBuyer, overwriteImports, overwriteMoneyNames, overwriteVisits } from "./overwrite";

const NOT_FOUND = "Buyer not found.";
const WRONG_NAME = "That isn't the name on this buyer. Type it as it is shown.";
const CHANGED = "This buyer was changed since you opened this page. Look again before you remove their details.";
const NOT_YET = "This buyer's details can't be removed yet.";

/** What the locked record keeps, by the one list of it. */
export const identityRecord = (all: Required<IIdentityRecord> | IIdentityRecord): IIdentityRecord => {
  const keeps = (part: IdentityRecordPart) => IDENTITY_RECORD_KEEPS.includes(part);
  return {
    ...(keeps(IdentityRecordPart.Name) && { name: all.name }),
    ...(keeps(IdentityRecordPart.Phone) && { phoneE164: all.phoneE164 }),
    ...(keeps(IdentityRecordPart.SenderNames) && { senderNames: all.senderNames }),
    ...(keeps(IdentityRecordPart.ReceiptPhotos) && { receiptFileIds: all.receiptFileIds }),
  };
};

/**
 * Removing a buyer's personal details for good (18 §E). One transaction makes
 * them disappear from everything a screen can open by itself; the worker then
 * goes through what is reached only through the buyer. No payment, sale,
 * balance or ledger line is touched.
 */
class BuyerRemovalService {
  // Those already hidden with "Remove buyer" too: they still have every detail.
  private async load(id: string | Types.ObjectId, session: ClientSession | null) {
    const buyer = await Buyer.findOne({ _id: id, removedAt: { $exists: false } }).setOptions({ withDeleted: true }).session(session);
    if (!buyer) throw new AppError(404, NOT_FOUND);
    return buyer as IBuyer;
  }

  public async preview(organization: IOrganization, id: string): Promise<IRemovalPreview> {
    const buyer = await this.load(id, null);
    const [check, dayNotes] = await Promise.all([checkRemoval(buyer, organization, null), this.dayNotes(buyer)]);
    return {
      buyer: { id: String(buyer._id), name: buyer.name },
      version: buyer.updatedAt.toISOString(),
      blockers: check.blockers,
      ...(check.eraseAt && { keepUntil: check.eraseAt }),
      cancelledPaidMinor: check.cancelledPaidMinor,
      currency: organization.currency,
      dayNotes,
    };
  }

  // A note is about the whole day, so it isn't changed; the person is shown
  // those that seem to name this buyer, to edit them first.
  private async dayNotes(buyer: IBuyer) {
    const dayIds = await Inspection.find({ buyerId: buyer._id, inspectionDayId: { $exists: true } }).distinct("inspectionDayId");
    const names = buyer.nameLower.split(" ").filter((name) => name.length > 2);
    if (!dayIds.length || !names.length) return [];
    const days = await InspectionDay.find({ _id: { $in: dayIds }, note: { $regex: `(^|[^\\p{L}])(${names.map((name) => utils.escapeRegex(name)).join("|")})([^\\p{L}]|$)`, $options: "iu" } })
      .sort({ startsAt: -1 })
      .limit(REMOVAL_LIMITS.dayNotes)
      .select("startsAt note")
      .lean();
    return days.map((day) => ({ inspectionDayId: String(day._id), startsAt: day.startsAt, note: day.note ?? "" }));
  }

  public async remove(user: IUser, organization: IOrganization, id: string, input: IRemoveBuyerInput) {
    try {
      return await transactionUtil.run(async (session) => {
        const buyer = await this.load(id, session);
        if (buyerService.nameKey(input.name) !== buyer.nameLower) throw new AppError(400, WRONG_NAME);
        if (buyer.updatedAt.getTime() !== input.version.getTime()) throw new AppError(409, CHANGED, MessageResponse.Conflict);
        const now = new Date();
        const check = await checkRemoval(buyer, organization, session, now);
        if (check.blockers.length) throw new AppError(409, NOT_YET, MessageResponse.Conflict, { blockers: check.blockers });
        return this.start(buyer, organization, { requestedBy: user._id, requestedAt: now, hadMoneyConfirmed: check.hadMoneyConfirmed, eraseAt: check.eraseAt }, session);
      });
    } catch (error) {
      // Two people at once: the other one did it.
      if (isDuplicateKeyError(error)) throw new AppError(404, NOT_FOUND);
      throw error;
    }
  }

  /** The buyer disappears, now. Also used to remove them again after a restore. */
  public async start(buyer: IBuyer, organization: IOrganization, about: { requestedBy: Types.ObjectId; requestedAt: Date; hadMoneyConfirmed: boolean; eraseAt?: Date }, session: ClientSession) {
    const now = new Date();
    const { _id, name, phoneE164 } = buyer;
    await overwriteImports(buyer, session);
    const kept = await overwriteMoneyNames(_id, now, session);
    await overwriteVisits(_id, now, session);
    await overwriteBuyer(buyer, organization, now, session);
    const [removal] = await BuyerRemoval.create(
      [{ buyerId: _id, ...about, step: RemovalStep.List, dueAt: now, ...(about.eraseAt && { locked: identityRecord({ name, phoneE164, ...kept }) }) }],
      { session }
    );
    // Who, when and which buyer: never the name.
    await auditEventService.record(
      { action: AuditAction.BuyerDetailsRemoved, entity: AuditEntity.Buyer, entityId: _id, details: { hadMoneyConfirmed: about.hadMoneyConfirmed, ...(about.eraseAt && { keepUntil: about.eraseAt.toISOString() }) } },
      session
    );
    return removal;
  }
}

export const buyerRemovalService = new BuyerRemovalService();
