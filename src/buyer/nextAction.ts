import { ClientSession } from "mongoose";
import { IBuyer } from "./interface";
import { auditEventService } from "../auditEvent/service";
import { AuditAction, AuditEntity } from "../auditEvent/enum";

// The buyer's next action, by hand (PATCH /buyers/:id/next-action) or from
// an accepted chat suggestion (13 §6.3), so the daily list (Phase 6) sees
// both the same way. In the caller's transaction; returns whether anything
// changed.
export const setNextAction = async (
  buyer: IBuyer,
  input: { nextAction?: string; nextActionAt?: Date },
  session: ClientSession,
  extra: Record<string, unknown> = {},
  { afterContact = false }: { afterContact?: boolean } = {}
) => {
  const { nextAction, nextActionAt } = input;
  if (buyer.nextAction === nextAction && buyer.nextActionAt?.getTime() === nextActionAt?.getTime()) return false;
  // Phase 6 (15 §4.4): put off to a later date with no contact in between.
  // A contact starts the count again.
  const putOff = Boolean(buyer.nextActionAt && nextActionAt && nextActionAt > buyer.nextActionAt);
  buyer.set({
    nextAction,
    nextActionAt,
    nextActionSetAt: nextActionAt ? new Date() : undefined,
    nextActionMoves: afterContact ? 0 : (buyer.nextActionMoves ?? 0) + (putOff ? 1 : 0),
  });
  await buyer.save({ session });
  await auditEventService.record(
    {
      action: AuditAction.BuyerNextActionSet,
      entity: AuditEntity.Buyer,
      entityId: buyer._id,
      details: { cleared: !nextAction, ...(nextActionAt && { nextActionAt: nextActionAt.toISOString() }), ...extra },
    },
    session
  );
  return true;
};
