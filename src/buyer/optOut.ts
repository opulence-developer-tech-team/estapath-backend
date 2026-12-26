import { ClientSession, Types } from "mongoose";
import { IBuyer } from "./interface";
import { Buyer } from "./entity";
import { IUser } from "../user/interface";
import { Role } from "../user/enum";
import { AppError } from "../utils/error";
import { aiSuggestionService } from "../aiSuggestion/service";
import { timelineService } from "../timeline/service";
import { SystemEventType } from "../timeline/enum";
import { auditEventService } from "../auditEvent/service";
import { AuditAction, AuditEntity } from "../auditEvent/enum";

// A buyer who asked not to be contacted (13 §6.6, correction 2.3). Marked
// from an accepted stop request, undone by a person with a reason. The two
// automation switches never change here: opting out is its own fact, and
// every later sender checks `optedOut` first (PROJECT_SPEC §4).
class BuyerOptOutService {
  // Marked in the caller's transaction, conditionally: a buyer already
  // marked stays as they are (returns false).
  public async mark(buyer: IBuyer, by: Types.ObjectId, session: ClientSession, extra: Record<string, unknown> = {}) {
    const now = new Date();
    const marked = await Buyer.findOneAndUpdate(
      { _id: buyer._id, optedOut: false },
      { $set: { optedOut: true, optedOutAt: now, optedOutBy: by }, $unset: { messageDrafts: 1 } },
      { session, returnDocument: "before" }
    );
    if (!marked) return false;
    // A message being drafted for them goes too (15 §10).
    if (marked.messageDrafts?.length) await aiSuggestionService.expireDrafts(buyer._id, by, session);
    buyer.set({ optedOut: true, optedOutAt: now, optedOutBy: by });
    await timelineService.recordSystem([{ buyerId: buyer._id, eventType: SystemEventType.OptedOut, data: { ...extra } }], session);
    await auditEventService.record({ action: AuditAction.BuyerOptedOut, entity: AuditEntity.Buyer, entityId: buyer._id, details: { ...extra } }, session);
    return true;
  }

  // An Owner/Admin or the buyer's assigned rep.
  public canUndo(user: IUser, buyer: Pick<IBuyer, "assignedUserId">) {
    return user.role === Role.OwnerAdmin || String(buyer.assignedUserId ?? "") === String(user._id);
  }

  // Undone conditionally on optedOut: a second undo gets the buyer as it is.
  public async undo(buyer: IBuyer, user: IUser, reason: string, session: ClientSession) {
    if (!this.canUndo(user, buyer)) throw new AppError(403, "Only an Owner/Admin or the buyer's assigned rep can undo this.");
    const undone = await Buyer.findOneAndUpdate(
      { _id: buyer._id, optedOut: true },
      { $set: { optedOut: false }, $unset: { optedOutAt: 1, optedOutBy: 1 } },
      { session, returnDocument: "after" }
    );
    if (!undone) return { buyer, changed: false };
    const data = { reason: reason.trim() };
    await timelineService.recordSystem([{ buyerId: buyer._id, eventType: SystemEventType.OptOutUndone, data }], session);
    await auditEventService.record({ action: AuditAction.BuyerOptOutUndone, entity: AuditEntity.Buyer, entityId: buyer._id, details: data }, session);
    return { buyer: undone, changed: true };
  }
}

export const buyerOptOutService = new BuyerOptOutService();
