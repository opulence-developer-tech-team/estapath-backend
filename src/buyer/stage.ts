import { ClientSession } from "mongoose";
import { IBuyer } from "./interface";
import { BuyerStage, LostReason } from "./enum";
import { SALE_STAGES } from "./constants";
import { timelineService } from "../timeline/service";
import { SystemEventType } from "../timeline/enum";
import { auditEventService } from "../auditEvent/service";
import { AuditAction, AuditEntity } from "../auditEvent/enum";

// The pipeline in order, without Lost (spec §3).
const ORDER: readonly BuyerStage[] = [
  BuyerStage.Enquiry,
  BuyerStage.Contacted,
  BuyerStage.Qualified,
  BuyerStage.InspectionScheduled,
  BuyerStage.InspectionCompleted,
  BuyerStage.Negotiation,
];

// Something that happened moves the buyer forward (an inspection booked or
// done): only forward, from Lost too (they're back), never out of a sale
// stage. The move is on the timeline and in the audit log, in the caller's
// transaction. Returns whether the buyer moved.
export const advanceStage = async (buyer: IBuyer, to: BuyerStage, via: string, session: ClientSession) => {
  if (SALE_STAGES.includes(buyer.stage)) return false;
  const lost = buyer.stage === BuyerStage.Lost;
  if (!lost && ORDER.indexOf(buyer.stage) >= ORDER.indexOf(to)) return false;

  const from = buyer.stage;
  buyer.set({ stage: to, stageChangedAt: new Date(), lostReason: undefined, lostNote: undefined });
  await buyer.save({ session });
  const data = { from, to, via };
  await timelineService.recordSystem([{ buyerId: buyer._id, eventType: SystemEventType.StageChanged, data }], session);
  await auditEventService.record({ action: AuditAction.BuyerStageChanged, entity: AuditEntity.Buyer, entityId: buyer._id, details: data }, session);
  return true;
};

// Sales move the buyer into and out of the sale stages (Q32): Purchased at
// the sale, then Paying instalments and Fully paid from the ledger; back to
// Negotiation or Lost when their only sale is cancelled. Same timeline event
// and audit entry as a manual move, in the caller's transaction.
export const setStageBySale = async (buyer: IBuyer, to: BuyerStage, via: string, session: ClientSession, lostReason?: LostReason) => {
  if (buyer.stage === to) return false;
  const from = buyer.stage;
  buyer.set({ stage: to, stageChangedAt: new Date(), lostReason: to === BuyerStage.Lost ? lostReason : undefined, lostNote: undefined });
  await buyer.save({ session });
  const data = { from, to, via };
  await timelineService.recordSystem([{ buyerId: buyer._id, eventType: SystemEventType.StageChanged, data }], session);
  await auditEventService.record({ action: AuditAction.BuyerStageChanged, entity: AuditEntity.Buyer, entityId: buyer._id, details: data }, session);
  return true;
};
