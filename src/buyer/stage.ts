import { ClientSession } from "mongoose";
import { Buyer } from "./entity";
import { IBuyer } from "./interface";
import { BuyerStage, LostReason } from "./enum";
import { IMark } from "../inspection/interface";
import { MARK_UNDONE, SALE_STAGES } from "./constants";
import { IStageInput } from "./interface";
import { AppError } from "../utils/error";
import { timelineService } from "../timeline/service";
import { SystemEventType } from "../timeline/enum";
import { auditEventService } from "../auditEvent/service";
import { AuditAction, AuditEntity } from "../auditEvent/enum";

// The pipeline in order, without Lost (spec §3).
export const STAGE_ORDER: readonly BuyerStage[] = [
  BuyerStage.Enquiry,
  BuyerStage.Contacted,
  BuyerStage.Qualified,
  BuyerStage.InspectionScheduled,
  BuyerStage.InspectionCompleted,
  BuyerStage.Negotiation,
];

const movesForward = (from: BuyerStage, to: BuyerStage) => !SALE_STAGES.includes(from) && (from === BuyerStage.Lost || STAGE_ORDER.indexOf(from) < STAGE_ORDER.indexOf(to));

// What a mark on a group day keeps, so undoing it can put the stage back
// (17 §B4): nothing when it moves nothing.
export const stageMove = (buyer: Pick<IBuyer, "stage" | "stageChangedAt" | "lostReason" | "lostNote">, to: BuyerStage, now: Date) =>
  movesForward(buyer.stage, to) ? { stageBefore: { stage: buyer.stage, changedAt: buyer.stageChangedAt, lostReason: buyer.lostReason, lostNote: buyer.lostNote }, stageMovedAt: now } : {};

// Something that happened moves the buyer forward (an inspection booked or
// done): only forward, from Lost too (they're back), never out of a sale
// stage. The move is on the timeline and in the audit log, in the caller's
// transaction. Returns whether the buyer moved.
export const advanceStage = async (buyer: IBuyer, to: BuyerStage, via: string, session: ClientSession, now = new Date()) => {
  if (!movesForward(buyer.stage, to)) return false;

  const from = buyer.stage;
  buyer.set({ stage: to, stageChangedAt: now, lostReason: undefined, lostNote: undefined });
  await buyer.save({ session });
  const data = { from, to, via };
  await timelineService.recordSystem([{ buyerId: buyer._id, eventType: SystemEventType.StageChanged, data }], session);
  await auditEventService.record({ action: AuditAction.BuyerStageChanged, entity: AuditEntity.Buyer, entityId: buyer._id, details: data }, session);
  return true;
};

// The mark that moved this buyer was a mistake (17 §B4): the stage goes back
// only if nothing has changed it since. `via` tells the figures that the move
// never counted (metrics/story.ts).
export const undoStageMove = async (buyer: IBuyer, mark: Pick<IMark, "stageBefore" | "stageMovedAt"> | undefined, session: ClientSession) => {
  const before = mark?.stageBefore;
  if (!before || buyer.stage !== BuyerStage.InspectionCompleted || buyer.stageChangedAt.getTime() !== mark?.stageMovedAt?.getTime()) return false;
  const data = { from: buyer.stage, to: before.stage, via: MARK_UNDONE };
  buyer.set({ stage: before.stage, stageChangedAt: before.changedAt, lostReason: before.lostReason, lostNote: before.lostNote });
  await buyer.save({ session });
  await timelineService.recordSystem([{ buyerId: buyer._id, eventType: SystemEventType.StageChanged, data }], session);
  await auditEventService.record({ action: AuditAction.BuyerStageChanged, entity: AuditEntity.Buyer, entityId: buyer._id, details: data }, session);
  return true;
};

// The same for many buyers at once (17 §B2): one write, however many. Returns
// those who moved.
export const advanceStages = async (buyers: Pick<IBuyer, "_id" | "stage">[], to: BuyerStage, via: string, session: ClientSession) => {
  const moving = buyers.filter(({ stage }) => movesForward(stage, to));
  if (!moving.length) return [];
  await Buyer.updateMany({ _id: { $in: moving.map((buyer) => buyer._id) } }, { $set: { stage: to, stageChangedAt: new Date() }, $unset: { lostReason: 1, lostNote: 1 } }, { session });
  const data = (from: BuyerStage) => ({ from, to, via });
  await timelineService.recordSystem(moving.map((buyer) => ({ buyerId: buyer._id, eventType: SystemEventType.StageChanged, data: data(buyer.stage) })), session);
  await auditEventService.recordMany(moving.map((buyer) => ({ action: AuditAction.BuyerStageChanged, entity: AuditEntity.Buyer, entityId: buyer._id, details: data(buyer.stage) })), session);
  return moving;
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

const SALE_STAGE = "This buyer has a sale; their stage follows the sale and its payments.";

const blankToUndefined = (value?: string) => (value && value.trim() ? value.trim() : undefined);

// A person moves the buyer (Q32): PATCH /buyers/:id/stage and an accepted
// chat suggestion (13 §6.2) both come here. The stage, its timeline event
// and the audit entry are written in the caller's transaction. Returns
// whether anything changed.
export const setManualStage = async (buyer: IBuyer, input: IStageInput, session: ClientSession, extra: Record<string, unknown> = {}) => {
  if (SALE_STAGES.includes(buyer.stage)) throw new AppError(409, SALE_STAGE);
  const lostNote = blankToUndefined(input.lostNote);
  if (buyer.stage === input.stage && buyer.lostReason === input.lostReason && buyer.lostNote === lostNote) return false;

  const from = buyer.stage;
  buyer.set({
    stage: input.stage,
    stageChangedAt: new Date(),
    lostReason: input.stage === BuyerStage.Lost ? input.lostReason : undefined,
    lostNote: input.stage === BuyerStage.Lost ? lostNote : undefined,
  });
  await buyer.save({ session });
  const data = { from, to: input.stage, ...(input.lostReason && { lostReason: input.lostReason }), ...extra };
  await timelineService.recordSystem([{ buyerId: buyer._id, eventType: SystemEventType.StageChanged, data }], session);
  await auditEventService.record({ action: AuditAction.BuyerStageChanged, entity: AuditEntity.Buyer, entityId: buyer._id, details: data }, session);
  return true;
};
