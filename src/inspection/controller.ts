import { Response } from "express";
import { ClientSession, Types } from "mongoose";
import { CustomRequest, IQueryId } from "../utils/interface";
import { MessageResponse, RequestSource } from "../utils/enum";
import { AppError } from "../utils/error";
import { utils } from "../utils";
import { transactionUtil } from "../utils/transaction";
import { auditEventService } from "../auditEvent/service";
import { AuditAction, AuditEntity } from "../auditEvent/enum";
import { IUser } from "../user/interface";
import { Role, UserStatus } from "../user/enum";
import { userService } from "../user/service";
import { estateService } from "../estate/service";
import { EstateStatus } from "../estate/enum";
import { unitService } from "../unit/service";
import { Unit } from "../unit/entity";
import { holdBuyer } from "../buyer/hold";
import { buyerService } from "../buyer/service";
import { BuyerStage } from "../buyer/enum";
import { IBuyer } from "../buyer/interface";
import { advanceStage, stageMove } from "../buyer/stage";
import { applyFollowUp } from "../buyer/followUp";
import { timelineService } from "../timeline/service";
import { SystemEventType } from "../timeline/enum";
import { inspectionDayService } from "../inspectionDay/service";
import { inspectionService } from "./service";
import { InspectionStatus } from "./enum";
import { isWrittenDown, needsOutcome } from "./written";
import { IAddOutcomeInput, IInspection, IInspectionStatusInput, IListInspectionsQuery, IOutcomeDraftInput, IOutcomeInput, IRescheduleInput, IScheduleInspectionInput } from "./interface";
import { inspectionOutcomeService } from "./outcome";
import { maskSensitive } from "../receipt/privacy";

const NOT_FOUND = "Inspection not found.";
const BUYER_NOT_FOUND = "Buyer not found.";
const ON_GROUP_DAY = "This visit is part of a group day. Moving it takes the buyer off that day.";
const NOT_SCHEDULED = "This inspection has already happened or was cancelled.";

const STATUS_SAVED: Record<InspectionStatus, string> = {
  [InspectionStatus.Scheduled]: "Saved.",
  [InspectionStatus.Completed]: "Inspection completed.",
  [InspectionStatus.NoShow]: "Marked as a no-show.",
  [InspectionStatus.Cancelled]: "Inspection cancelled.",
};

const blank = (value?: string | null) => (value && value.trim() ? value.trim() : undefined);
// Decision 2.1 (final fixes): account, card, BVN and NIN numbers out of an
// outcome's words before they are saved; phone numbers, emails and every
// other word as typed.
const masked = (value: string) => maskSensitive(value, { keepPhones: true }).text;

// The estate (active), the unit (in that estate) and who handles it: a
// sales rep handles their own; an Owner/Admin picks any active member.
const checkPlace = async (
  input: { estateId: string; unitId?: string | null; handledByUserId?: string | null },
  user: IUser,
  buyer: IBuyer,
  session: ClientSession
) => {
  const estate = await estateService.findById(input.estateId, session);
  if (!estate || estate.status !== EstateStatus.Active) throw new AppError(400, "Please choose an active estate.");
  if (input.unitId) {
    const unit = await unitService.findById(input.unitId, session);
    if (!unit || String(unit.estateId) !== String(estate._id)) throw new AppError(400, "Please choose a unit in this estate.");
  }
  const isOwner = user.role === Role.OwnerAdmin;
  if (!isOwner && input.handledByUserId && input.handledByUserId !== String(user._id)) {
    throw new AppError(403, "Only an Owner/Admin can give an inspection to someone else.");
  }
  let handledByUserId: Types.ObjectId | undefined = isOwner ? (buyer.assignedUserId ?? user._id) : user._id;
  if (isOwner && input.handledByUserId) {
    const member = await userService.findById(input.handledByUserId, session);
    if (!member || member.status !== UserStatus.Active) throw new AppError(400, "Please choose an active member of your team.");
    handledByUserId = member._id;
  }
  return { estate, unitId: input.unitId ? new Types.ObjectId(input.unitId) : undefined, handledByUserId };
};

const audit = (action: AuditAction, inspection: Pick<IInspection, "_id" | "buyerId">, details: Record<string, unknown> = {}) => ({
  action,
  entity: AuditEntity.Inspection,
  entityId: inspection._id,
  details: { buyerId: String(inspection.buyerId), ...details },
});

// What the person wrote about the visit, as it is kept.
const readOutcome = async (outcome: IOutcomeInput, inspection: IInspection, session: ClientSession) => {
  const unitIds = (outcome.unitIdsOfInterest ?? []).map((unitId) => new Types.ObjectId(unitId));
  // Units of interest are in this inspection's estate (13 §8).
  if (unitIds.length && (await Unit.countDocuments({ _id: { $in: unitIds }, estateId: inspection.estateId }).session(session)) !== unitIds.length) {
    throw new AppError(400, "Please choose units in this estate.");
  }
  const notes = blank(outcome.notes);
  const nextAction = blank(outcome.nextAction);
  return {
    interestLevel: outcome.interestLevel,
    objections: (outcome.objections ?? []).map((objection) => objection.trim()).filter(Boolean).map(masked),
    notes: notes && masked(notes),
    unitIdsOfInterest: unitIds,
    nextAction: nextAction && masked(nextAction),
    nextActionAt: nextAction ? outcome.nextActionAt : undefined,
    // The rep's note as typed (correction 2.7), only without account, card,
    // BVN and NIN numbers (decision 2.1); only blank is none.
    repNote: outcome.repNote && outcome.repNote.trim() ? masked(outcome.repNote) : undefined,
  };
};

// The outcome's follow-up becomes the buyer's next action.
const followOutcome = async (buyer: IBuyer, outcome: Pick<IOutcomeInput, "nextAction" | "nextActionAt"> | undefined, session: ClientSession) => {
  if (!outcome?.nextAction) return;
  const { nextAction, nextActionAt } = outcome;
  // They met: the count of moved follow-ups starts again (15 §4.4).
  buyer.set({ nextAction, nextActionAt, nextActionSetAt: new Date(), nextActionMoves: 0 });
  await buyer.save({ session });
  await auditEventService.record(
    { action: AuditAction.BuyerNextActionSet, entity: AuditEntity.Buyer, entityId: buyer._id, details: { cleared: false, via: "inspection", ...(nextActionAt && { nextActionAt: nextActionAt.toISOString() }) } },
    session
  );
};

// An inspection with the buyer the person may see, or 404.
const loadInspection = async (req: CustomRequest, id: string, session?: ClientSession) => {
  const inspection = await inspectionService.findById(id, session);
  if (!inspection) throw new AppError(404, NOT_FOUND);
  const buyer = await buyerService.findForUser(inspection.buyerId, req.user!, session);
  if (!buyer) throw new AppError(404, NOT_FOUND);
  return { inspection, buyer };
};

const respond = async (res: Response, status: number, description: string, inspection: IInspection, buyer?: IBuyer) => {
  const [names, buyerNames] = await Promise.all([
    inspectionService.names([inspection]),
    buyer ? userService.namesByIds([buyer.assignedUserId, buyer.optedOutBy, buyer.aiSummary?.keptBy].filter((id): id is Types.ObjectId => Boolean(id))) : Promise.resolve(new Map<string, string>()),
  ]);
  return utils.customResponse({
    status,
    res,
    message: MessageResponse.Success,
    description,
    data: { inspection: inspectionService.toPublic(inspection, names), ...(buyer && { buyer: buyerService.toPublic(buyer, buyerNames) }) },
  });
};

class InspectionController {
  // Upcoming (soonest first) or a buyer's (newest first); reps see their buyers'.
  public async list(req: CustomRequest, res: Response) {
    const query = utils.input<IListInspectionsQuery>(res, RequestSource.Query);
    if (query.buyerId && !(await buyerService.findForUser(query.buyerId, req.user!))) throw new AppError(404, BUYER_NOT_FOUND);
    const inspections = await inspectionService.list(query, req.user!);
    const names = await inspectionService.names(inspections);
    return utils.customResponse({
      status: 200,
      res,
      message: MessageResponse.Success,
      description: "Inspections fetched successfully.",
      data: { inspections: inspections.map((inspection) => inspectionService.toPublic(inspection, names)) },
    });
  }

  // Booking moves the buyer forward to Inspection scheduled.
  public async schedule(req: CustomRequest, res: Response) {
    const input: IScheduleInspectionInput = req.body;
    const user = req.user!;

    const { inspection, buyer } = await transactionUtil.run(async (session) => {
      const buyer = await holdBuyer(input.buyerId, session, { scope: buyerService.scopeFor(user) });
      if (!buyer) throw new AppError(404, BUYER_NOT_FOUND);
      const place = await checkPlace(input, user, buyer, session);
      const now = new Date();
      const inspection = await inspectionService.create(
        {
          buyerId: buyer._id,
          estateId: place.estate._id,
          unitId: place.unitId,
          type: input.type,
          scheduledAt: input.scheduledAt,
          timezone: buyer.timezone,
          status: InspectionStatus.Scheduled,
          statusChangedAt: now,
          handledByUserId: place.handledByUserId,
          createdBy: user._id,
        },
        session
      );
      const data = { inspectionId: String(inspection._id), type: input.type, scheduledAt: input.scheduledAt.toISOString(), estateName: place.estate.name };
      await timelineService.recordSystem(
        [{ buyerId: buyer._id, eventType: SystemEventType.InspectionScheduled, data, relatedEntity: "Inspection", relatedEntityId: inspection._id }],
        session
      );
      await auditEventService.record(audit(AuditAction.InspectionScheduled, inspection, { type: input.type, scheduledAt: data.scheduledAt, estateName: place.estate.name }), session);
      await advanceStage(buyer, BuyerStage.InspectionScheduled, "inspection", session);
      return { inspection, buyer };
    });

    return respond(res, 201, "Inspection booked.", inspection, buyer);
  }

  public async get(req: CustomRequest, res: Response) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);
    const { inspection } = await loadInspection(req, id);
    return respond(res, 200, "Inspection fetched successfully.", inspection);
  }

  // A new time, place, type or person, while it is still to come.
  public async reschedule(req: CustomRequest, res: Response) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);
    const input: IRescheduleInput = req.body;

    const inspection = await transactionUtil.run(async (session) => {
      const { inspection, buyer } = await loadInspection(req, id, session);
      if (inspection.status !== InspectionStatus.Scheduled) throw new AppError(409, NOT_SCHEDULED);
      const place = await checkPlace(input, req.user!, buyer, session);
      inspection.set({ estateId: place.estate._id, unitId: place.unitId, type: input.type, scheduledAt: input.scheduledAt, handledByUserId: place.handledByUserId });
      const changed = inspection.modifiedPaths();
      if (changed.length === 0) return inspection;
      // Another time, place or kind of visit is not the group day's any more
      // (17 §B5): said first, then their seats are free.
      if (inspection.isOnDay && ["scheduledAt", "estateId", "type"].some((field) => changed.includes(field))) {
        if (!input.leaveDay) throw new AppError(409, ON_GROUP_DAY, MessageResponse.OnGroupDay);
        await inspectionDayService.freeSeats(inspection, session);
        inspection.set({ inspectionDayId: undefined, isOnDay: undefined, onDaySince: undefined, guests: undefined });
      }
      await inspection.save({ session });
      const data = { inspectionId: String(inspection._id), type: input.type, scheduledAt: input.scheduledAt.toISOString(), estateName: place.estate.name, rescheduled: true };
      await timelineService.recordSystem(
        [{ buyerId: buyer._id, eventType: SystemEventType.InspectionScheduled, data, relatedEntity: "Inspection", relatedEntityId: inspection._id }],
        session
      );
      await auditEventService.record(audit(AuditAction.InspectionRescheduled, inspection, { fields: changed, scheduledAt: data.scheduledAt }), session);
      return inspection;
    });

    return respond(res, 200, "Inspection changed.", inspection);
  }

  // Completed (with what was learned), no-show, or cancelled (with why).
  // Completed moves the buyer forward to Inspection completed, and its
  // follow-up becomes the buyer's next action.
  public async setStatus(req: CustomRequest, res: Response) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);
    const input: IInspectionStatusInput = req.body;

    const { inspection, buyer } = await transactionUtil.run(async (session) => {
      const { inspection, buyer } = await loadInspection(req, id, session);
      if (inspection.status !== InspectionStatus.Scheduled) throw new AppError(409, NOT_SCHEDULED);

      const now = new Date();
      const completed = input.status === InspectionStatus.Completed;
      const leavesDay = Boolean(inspection.isOnDay) && input.status === InspectionStatus.Cancelled;
      const outcome = completed ? input.outcome ?? {} : undefined;
      const saved = outcome && (await readOutcome(outcome, inspection, session));
      // 5d (13 §8): the Fill in with AI draft this outcome came from.
      const suggestion = completed && input.outcomeSuggestionId ? await inspectionOutcomeService.loadFor(inspection, input.outcomeSuggestionId, session) : null;
      inspection.set({
        status: input.status,
        statusChangedAt: now,
        // On a group day, the same as marking them there, or taking them off.
        ...(inspection.isOnDay && (input.status === InspectionStatus.Cancelled ? { isOnDay: false } : { mark: { at: now, byUserId: req.user!._id, ...(completed && stageMove(buyer, BuyerStage.InspectionCompleted, now)) } })),
        cancelReason: input.status === InspectionStatus.Cancelled ? blank(input.cancelReason) : undefined,
        outcome: saved && { ...saved, aiSuggestionId: suggestion?._id },
      });
      if (leavesDay) await inspectionDayService.freeSeats(inspection, session);
      await inspection.save({ session });
      const decided = suggestion ? await inspectionOutcomeService.decide(suggestion, inspection, req.user!._id, session) : null;

      const data = { inspectionId: String(inspection._id), status: input.status, ...(outcome?.interestLevel && { interestLevel: outcome.interestLevel }) };
      await timelineService.recordSystem(
        [{ buyerId: buyer._id, eventType: SystemEventType.InspectionStatusChanged, data, relatedEntity: "Inspection", relatedEntityId: inspection._id }],
        session
      );
      await auditEventService.record(
        audit(AuditAction.InspectionStatusChanged, inspection, {
          from: InspectionStatus.Scheduled,
          to: input.status,
          ...(decided && { aiSuggestionId: String(decided._id), suggestion: decided.status }),
        }),
        session
      );

      if (completed) {
        await advanceStage(buyer, BuyerStage.InspectionCompleted, "inspection", session, now);
        await followOutcome(buyer, saved, session);
      }
      if (input.followUp) await applyFollowUp(buyer, input.followUp, { now: new Date(), timeZone: req.organization!.timezone, afterContact: false }, session);
      return { inspection, buyer };
    });

    return respond(res, 200, STATUS_SAVED[input.status], inspection, buyer);
  }

  // "How did it go?" for somebody marked as Came before anything was written
  // (17 §B4). Once: changing one that is there is another matter. The visit
  // is completed already, so no stage and no figure of it moves.
  public async addOutcome(req: CustomRequest, res: Response) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);
    const input: IAddOutcomeInput = req.body;

    const { inspection, buyer } = await transactionUtil.run(async (session) => {
      const { inspection, buyer } = await loadInspection(req, id, session);
      if (inspection.status !== InspectionStatus.Completed) throw new AppError(409, "Only a completed inspection has an outcome.");
      if (!needsOutcome(inspection)) throw new AppError(409, "How it went is written down already.");
      const suggestion = input.outcomeSuggestionId ? await inspectionOutcomeService.loadFor(inspection, input.outcomeSuggestionId, session) : null;
      inspection.set({ outcome: { ...(await readOutcome(input.outcome, inspection, session)), aiSuggestionId: suggestion?._id } });
      if (!isWrittenDown(inspection)) throw new AppError(400, "Please write how it went, or choose how interested they are.");
      await inspection.save({ session });
      const decided = suggestion ? await inspectionOutcomeService.decide(suggestion, inspection, req.user!._id, session) : null;
      const interestLevel = inspection.outcome!.interestLevel;
      await timelineService.recordSystem(
        [{ buyerId: buyer._id, eventType: SystemEventType.InspectionOutcomeAdded, data: { inspectionId: String(inspection._id), ...(interestLevel && { interestLevel }) }, relatedEntity: "Inspection", relatedEntityId: inspection._id }],
        session
      );
      await auditEventService.record(audit(AuditAction.InspectionOutcomeAdded, inspection, { ...(decided && { aiSuggestionId: String(decided._id), suggestion: decided.status }) }), session);
      await followOutcome(buyer, inspection.outcome, session);
      return { inspection, buyer };
    });

    return respond(res, 200, "Saved how it went.", inspection, buyer);
  }

  // 5d (13 §8): Estapath AI fills in the outcome form from the rep's note.
  // Nothing is saved but the suggestion; the rep checks it and saves.
  public async outcomeDraft(req: CustomRequest, res: Response) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);
    const { note }: IOutcomeDraftInput = req.body;
    const draft = await inspectionOutcomeService.draft(req.user!, req.organization!, id, note);
    return utils.customResponse({
      status: 201,
      res,
      message: MessageResponse.Success,
      description: "Estapath AI filled in the form. Check each field before you save.",
      data: { draft },
    });
  }
}

export const inspectionController = new InspectionController();
