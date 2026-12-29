import { ClientSession, Types } from "mongoose";
import { auditEventService } from "../auditEvent/service";
import { AuditAction, AuditEntity } from "../auditEvent/enum";
import { addBuyer } from "../buyer/add";
import { Buyer } from "../buyer/entity";
import { holdBuyer } from "../buyer/hold";
import { BuyerLocationType, BuyerStage } from "../buyer/enum";
import { IBuyer } from "../buyer/interface";
import { buyerService } from "../buyer/service";
import { advanceStage, stageMove, undoStageMove } from "../buyer/stage";
import { Estate } from "../estate/entity";
import { Inspection } from "../inspection/entity";
import { InspectionStatus, InspectionType } from "../inspection/enum";
import { IInspection } from "../inspection/interface";
import { IOrganization } from "../organization/interface";
import { SystemEventType } from "../timeline/enum";
import { timelineService } from "../timeline/service";
import { Role, UserStatus } from "../user/enum";
import { IUser } from "../user/interface";
import { userService } from "../user/service";
import { MessageResponse } from "../utils/enum";
import { AppError, duplicateAs409 } from "../utils/error";
import { phoneUtil } from "../utils/phone";
import { requestContext } from "../utils/requestContext";
import { transactionUtil } from "../utils/transaction";
import { INSPECTION_DAY } from "./constants";
import { InspectionDay } from "./entity";
import { DayMark, GateFound, InspectionDayStatus } from "./enum";
import { DayVisit, IArriveInput, IFoundAtGate, IInspectionDay, IMarkInput } from "./interface";
import { isWrittenDown } from "../inspection/written";
import { inspectionDayService, opensAt, peopleIn } from "./service";

const NOT_COME_YET = "This group day hasn't come yet.";
const NOT_OPEN = "This group day is closed or was cancelled.";
const BUYER_NOT_FOUND = "Buyer not found.";
const NOT_ON_DAY = "This buyer isn't on this group day.";
const BAD_PHONE = "Please enter a valid phone number.";
const PHONE_TAKEN = "A buyer with this phone number already exists.";
const ON_THE_LIST = "This buyer is on the list already. Mark them there.";
const WRITTEN_DOWN = "How it went has been written down, so this can't be undone.";

const STATUS: Record<DayMark, InspectionStatus.Completed | InspectionStatus.NoShow> = { [DayMark.Came]: InspectionStatus.Completed, [DayMark.DidNotCome]: InspectionStatus.NoShow };
const WORDS: Record<InspectionStatus, string> = {
  [InspectionStatus.Scheduled]: "Coming",
  [InspectionStatus.Completed]: "Came",
  [InspectionStatus.NoShow]: "Didn't come",
  [InspectionStatus.Cancelled]: "Cancelled",
};

const same = (a: unknown, b: unknown) => String(a) === String(b);
const clock = (at: Date, timeZone: string) => new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone }).format(at);
const notSaved = (why: string) => new AppError(409, why, MessageResponse.MarkNotSaved);

const visitLine = (visit: Pick<IInspection, "_id" | "buyerId">, day: IInspectionDay, status: InspectionStatus, extra: Record<string, unknown> = {}) => ({
  buyerId: visit.buyerId,
  eventType: SystemEventType.InspectionStatusChanged,
  data: { inspectionId: String(visit._id), status, groupDayId: String(day._id), ...extra },
  relatedEntity: "Inspection",
  relatedEntityId: visit._id,
});
const visitAudit = (visit: Pick<IInspection, "_id" | "buyerId">, day: IInspectionDay, from: InspectionStatus | undefined, to: InspectionStatus, extra: Record<string, unknown> = {}) => ({
  action: AuditAction.InspectionStatusChanged,
  entity: AuditEntity.Inspection,
  entityId: visit._id,
  details: { buyerId: String(visit.buyerId), ...(from && { from }), to, groupDayId: String(day._id), ...extra },
});

/**
 * On the day itself (17 §B4): who came, who didn't, who turned up, and
 * closing it. The server decides who may mark whom, and when a tap was made.
 */
class InspectionDayMarkService {
  // The day, a buyer on it, and whether this person may work with the buyer.
  // Without that right, or the gate list at some time, they find nobody.
  private async forGate(user: IUser, id: string, buyerId: string, session: ClientSession) {
    const day = await inspectionDayService.load(id, session);
    if (day.status === InspectionDayStatus.Cancelled) throw new AppError(409, NOT_OPEN);
    const buyer = await Buyer.findById(buyerId).session(session);
    const isOwn = Boolean(buyer && buyerService.canSee(user, buyer));
    if (!buyer || (!isOwn && !day.gates.some((gate) => same(gate.userId, user._id)))) throw new AppError(404, BUYER_NOT_FOUND);
    const visit = await Inspection.findOne({ inspectionDayId: day._id, buyerId: buyer._id, isOnDay: true }).session(session);
    if (!visit) throw new AppError(404, NOT_ON_DAY);
    return { day, buyer, visit, isOwn };
  }

  // Who marked it first, and when, for the person who saw something else.
  private async markedAlready(day: IInspectionDay, buyer: IBuyer, visit: IInspection, session: ClientSession) {
    const { byUserId, at } = visit.mark ?? { at: visit.statusChangedAt, byUserId: undefined };
    const by = byUserId && (await userService.namesByIds([byUserId])).get(String(byUserId));
    const time = clock(at, day.timezone);
    const what = visit.status === InspectionStatus.Scheduled ? `Somebody undid the mark on ${buyer.name} at ${time}.` : `${by || "Somebody"} marked ${buyer.name} as ${WORDS[visit.status]} at ${time}.`;
    return new AppError(409, `${what} Change it?`, MessageResponse.MarkedAlready, { status: visit.status, by, at });
  }

  public async mark(user: IUser, id: string, input: IMarkInput) {
    return transactionUtil.run(async (session) => {
      const { day, buyer, visit, isOwn } = await this.forGate(user, id, input.buyerId, session);
      const now = new Date();
      // Back from when the request arrived, not from now: signing in and
      // reading the day take time, and must not make the tap look later.
      const arrivedAt = new Date(requestContext.arrivedAt());
      const tappedAt = new Date(arrivedAt.getTime() - input.tappedAgoMs);

      // A tap that waited on the phone (correction 10): judged by what this
      // person was allowed when they tapped.
      if (tappedAt < opensAt(day)) throw notSaved(input.tappedAgoMs > INSPECTION_DAY.lateMs ? "This was tapped before the day." : NOT_COME_YET);
      if (input.tappedAgoMs > INSPECTION_DAY.lateMs) throw notSaved("This was tapped more than 48 hours ago.");
      const isClosed = day.status === InspectionDayStatus.Closed;
      if (isClosed && !(day.closedAt && tappedAt < day.closedAt)) throw notSaved("The day was already closed when this was tapped.");
      if (!isOwn && !inspectionDayService.heldGate(day, user, tappedAt)) throw notSaved("You couldn't mark everyone when this was tapped.");
      const isLate = isClosed || (!isOwn && !inspectionDayService.heldGate(day, user, now));

      const target = STATUS[input.mark];
      // The same mark twice is one mark.
      if (visit.status === target) return { day, visit };
      const isMarked = visit.status !== InspectionStatus.Scheduled;
      const changedSince = visit.statusChangedAt > tappedAt;
      if (isLate && (isMarked || changedSince)) throw notSaved("Somebody else marked this buyer before this reached Estapath. Their mark stands.");
      if (isMarked ? visit.status !== input.seen : changedSince) throw await this.markedAlready(day, buyer, visit, session);
      if (isMarked && isWrittenDown(visit)) throw new AppError(409, WRITTEN_DOWN);

      const from = visit.status;
      if (isMarked) await undoStageMove(buyer, visit.mark, session);
      const isHere = target === InspectionStatus.Completed;
      visit.set({
        status: target,
        statusChangedAt: tappedAt,
        outcome: undefined,
        mark: { at: tappedAt, byUserId: user._id, ...(isLate && { lateAt: arrivedAt }), ...(isHere && stageMove(buyer, BuyerStage.InspectionCompleted, now)) },
      });
      await visit.save({ session });
      if (isHere) await advanceStage(buyer, BuyerStage.InspectionCompleted, "inspection", session, now);
      const said = { ...(isMarked && { from, corrected: true }), ...(isLate && { late: true, tappedAt: tappedAt.toISOString() }) };
      await timelineService.recordSystem([visitLine(visit, day, target, said)], session);
      await auditEventService.record(visitAudit(visit, day, from, target, said), session);
      return { day, visit };
    });
  }

  // A mark made by mistake (correction 12). Somebody who arrived without a
  // booking has none to go back to, so their visit is removed.
  public async undo(user: IUser, id: string, buyerId: string, seen: InspectionStatus) {
    return transactionUtil.run(async (session) => {
      const { day, buyer, visit, isOwn } = await this.forGate(user, id, buyerId, session);
      if (day.status !== InspectionDayStatus.Open) throw new AppError(409, NOT_OPEN);
      if (!isOwn && !inspectionDayService.heldGate(day, user, new Date())) throw new AppError(404, BUYER_NOT_FOUND);
      if (visit.status === InspectionStatus.Scheduled) return { day, removed: false };
      if (visit.status !== seen) throw await this.markedAlready(day, buyer, visit, session);
      if (isWrittenDown(visit)) throw new AppError(409, WRITTEN_DOWN);

      const from = visit.status;
      const removed = Boolean(visit.arrivedUnbooked);
      await undoStageMove(buyer, visit.mark, session);
      if (removed) {
        await inspectionDayService.takeSeats(day, -peopleIn(visit), session);
        day.seatsTaken -= peopleIn(visit);
        visit.isOnDay = false;
        await visit.softDelete(user._id, session);
      } else {
        visit.set({ status: InspectionStatus.Scheduled, statusChangedAt: new Date(), mark: undefined, outcome: undefined });
        await visit.save({ session });
      }
      const said = { from, undone: true, ...(removed && { removed: true }) };
      await timelineService.recordSystem([visitLine(visit, day, InspectionStatus.Scheduled, said)], session);
      await auditEventService.record(visitAudit(visit, day, from, InspectionStatus.Scheduled, said), session);
      return { day, removed };
    });
  }

  // ── Someone else came (§B2, correction 11) ──

  private async openToday(id: string, session?: ClientSession) {
    const day = await inspectionDayService.load(id, session);
    if (day.status !== InspectionDayStatus.Open) throw new AppError(409, NOT_OPEN);
    if (new Date() < opensAt(day)) throw new AppError(409, NOT_COME_YET);
    return day;
  }

  // Whose number it is. Another rep's buyer, without the gate list, is the
  // answer of Q34: taken, and who has them; never the buyer's name.
  public async find(user: IUser, organization: IOrganization, id: string, phone: string): Promise<IFoundAtGate> {
    const day = await this.openToday(id);
    const phoneE164 = phoneUtil.toE164(phone, organization.country);
    if (!phoneE164) throw new AppError(400, BAD_PHONE);
    const buyer = await buyerService.findByPhone(phoneE164);
    if (!buyer) return { found: GateFound.New };
    const assignedTo = buyer.assignedUserId && (await userService.namesByIds([buyer.assignedUserId])).get(String(buyer.assignedUserId));
    if (!buyerService.canSee(user, buyer) && !inspectionDayService.heldGate(day, user, new Date())) return { found: GateFound.Taken, assignedTo };
    const isOnDay = await Inspection.exists({ inspectionDayId: day._id, buyerId: buyer._id, isOnDay: true });
    return { found: isOnDay ? GateFound.OnTheList : GateFound.Known, buyer: { id: String(buyer._id), name: buyer.name }, assignedTo };
  }

  // A sales rep's new buyer is theirs; an Owner/Admin chooses a rep, or none.
  private async repFor(user: IUser, chosen: string | null | undefined, session: ClientSession) {
    if (user.role !== Role.OwnerAdmin) {
      if (chosen && chosen !== String(user._id)) throw new AppError(403, "Only an Owner/Admin can assign a buyer to someone else.");
      return user._id;
    }
    if (!chosen) return undefined;
    const rep = await userService.findById(chosen, session);
    if (!rep || rep.status !== UserStatus.Active) throw new AppError(400, "Please choose an active member of your team.");
    return rep._id;
  }

  // On the list and Came, with the buyer when they are new: one transaction.
  // Never refused for a seat: they are standing there.
  public async arrive(user: IUser, organization: IOrganization, id: string, input: IArriveInput) {
    return transactionUtil
      .run(async (session) => {
        const day = await this.openToday(id, session);
        const now = new Date();
        let buyer: IBuyer;
        if (input.buyerId) {
          const known = await holdBuyer(input.buyerId, session);
          if (!known || (!buyerService.canSee(user, known) && !inspectionDayService.heldGate(day, user, now))) throw new AppError(404, BUYER_NOT_FOUND);
          if (await Inspection.exists({ inspectionDayId: day._id, buyerId: known._id, isOnDay: true }).session(session)) throw new AppError(409, ON_THE_LIST, MessageResponse.OnTheList);
          buyer = known;
        } else {
          const phoneE164 = phoneUtil.toE164(input.phone!, organization.country);
          if (!phoneE164) throw new AppError(400, BAD_PHONE);
          if (await buyerService.findByPhone(phoneE164, undefined, session)) throw new AppError(409, PHONE_TAKEN, MessageResponse.DuplicatePhone);
          buyer = await addBuyer(
            {
              name: input.name!,
              nameLower: buyerService.nameKey(input.name!),
              phoneE164,
              source: input.source,
              locationType: BuyerLocationType.InCountry,
              countryCode: organization.country,
              currency: organization.currency,
              timezone: organization.timezone,
              stage: BuyerStage.Enquiry,
              stageChangedAt: now,
              enquiredAt: now,
              assignedUserId: await this.repFor(user, input.assignedUserId, session),
              createdBy: user._id,
            },
            session
          );
        }
        const visit = {
          _id: new Types.ObjectId(),
          buyerId: buyer._id,
          estateId: day.estateId,
          type: InspectionType.Physical,
          scheduledAt: day.startsAt,
          timezone: buyer.timezone,
          status: InspectionStatus.Completed,
          statusChangedAt: now,
          handledByUserId: buyer.assignedUserId ?? user._id,
          createdBy: user._id,
          inspectionDayId: day._id,
          isOnDay: true,
          onDaySince: now,
          guests: input.guests,
          arrivedUnbooked: true,
          mark: { at: now, byUserId: user._id, ...stageMove(buyer, BuyerStage.InspectionCompleted, now) },
        };
        await Inspection.create([visit], { session });
        await inspectionDayService.takeSeats(day, peopleIn(visit), session);
        day.seatsTaken += peopleIn(visit);
        await advanceStage(buyer, BuyerStage.InspectionCompleted, "inspection", session, now);
        const estate = await Estate.findById(day.estateId).setOptions({ withDeleted: true }).select("name").session(session).lean();
        await timelineService.recordSystem([visitLine(visit, day, InspectionStatus.Completed, { arrived: true, estateName: estate?.name ?? "" })], session);
        await auditEventService.record(visitAudit(visit, day, undefined, InspectionStatus.Completed, { arrived: true }), session);
        return { day, buyer: { id: String(buyer._id), name: buyer.name }, isNew: !input.buyerId };
      })
      .catch(duplicateAs409(input.buyerId ? ON_THE_LIST : PHONE_TAKEN));
  }

  // ── Closing, opening again, and who can mark everyone (§B3) ──

  // Those not marked become "Didn't come", or are left. Without the gate list
  // the person in charge marks only their own buyers (correction 9): whose
  // each one is, is read here, never taken from the screen.
  public async close(user: IUser, id: string, markRest: boolean) {
    return transactionUtil.run(async (session) => {
      const day = await inspectionDayService.loadOpen(id, session);
      const now = new Date();
      const rights = inspectionDayService.rights(day, user, now);
      if (!rights.canClose) throw new AppError(403, "Only the person in charge or an Owner/Admin can close the day.");
      if (now < opensAt(day)) throw new AppError(409, NOT_COME_YET);
      const waiting = await Inspection.find({ inspectionDayId: day._id, isOnDay: true, status: InspectionStatus.Scheduled }).select("buyerId").session(session).lean<Pick<DayVisit, "_id" | "buyerId">[]>();
      let marking = markRest ? waiting : [];
      if (marking.length && !rights.canMarkAll) {
        const own = new Set((await Buyer.find({ _id: { $in: marking.map((visit) => visit.buyerId) }, ...buyerService.scopeFor(user) }).select("_id").session(session).lean()).map((buyer) => String(buyer._id)));
        marking = marking.filter((visit) => own.has(String(visit.buyerId)));
      }
      if (marking.length) {
        await Inspection.updateMany(
          { _id: { $in: marking.map((visit) => visit._id) }, status: InspectionStatus.Scheduled },
          { $set: { status: InspectionStatus.NoShow, statusChangedAt: now, mark: { at: now, byUserId: user._id } } },
          { session }
        );
        await timelineService.recordSystem(marking.map((visit) => visitLine(visit, day, InspectionStatus.NoShow)), session);
      }
      day.set({ status: InspectionDayStatus.Closed, closedAt: now, gates: inspectionDayService.endedGates(day, now), version: day.version + 1 });
      await day.save({ session });
      await auditEventService.recordMany(
        [
          ...marking.map((visit) => visitAudit(visit, day, InspectionStatus.Scheduled, InspectionStatus.NoShow)),
          { action: AuditAction.InspectionDayClosed, entity: AuditEntity.InspectionDay, entityId: day._id, details: { marked: marking.length, left: waiting.length - marking.length } },
        ],
        session
      );
      return { day, marked: marking.length, left: waiting.length - marking.length };
    });
  }

  public async reopen(user: IUser, id: string) {
    inspectionDayService.ownerOnly(user);
    return transactionUtil.run(async (session) => {
      const day = await inspectionDayService.load(id, session);
      if (day.status === InspectionDayStatus.Cancelled) throw new AppError(409, "This group day was cancelled. Make a new one.");
      if (day.status === InspectionDayStatus.Open) return day;
      day.set({ status: InspectionDayStatus.Open, closedAt: undefined, version: day.version + 1 });
      await day.save({ session });
      await auditEventService.record({ action: AuditAction.InspectionDayReopened, entity: AuditEntity.InspectionDay, entityId: day._id, details: {} }, session);
      return day;
    });
  }

  // "Can mark everyone", for one person on this day only.
  public async setGate(user: IUser, id: string, userId: string | null) {
    inspectionDayService.ownerOnly(user);
    return transactionUtil.run(async (session) => {
      const day = await inspectionDayService.loadOpen(id, session);
      const now = new Date();
      const held = day.gates.find((gate) => gate.from <= now && now < gate.endsAt);
      if (userId ? held && same(held.userId, userId) : !held) return day;
      const gates = inspectionDayService.endedGates(day, now);
      if (userId) {
        const member = await userService.findById(userId, session);
        if (!member || member.status !== UserStatus.Active) throw new AppError(400, "Please choose an active member of your team.");
        const endsAt = inspectionDayService.gateEndsAt(day);
        if (now >= endsAt) throw new AppError(409, "The gate list ends the day after the group day, so it can't be turned on now.");
        if (gates.length >= INSPECTION_DAY.gates) throw new AppError(409, "The gate list was given too many times on this day.");
        gates.push({ userId: member._id, from: now, endsAt });
      }
      await InspectionDay.updateOne({ _id: day._id }, { $set: { gates } }, { session });
      const who = String(userId ?? held!.userId);
      await auditEventService.record({ action: userId ? AuditAction.InspectionDayGateOn : AuditAction.InspectionDayGateOff, entity: AuditEntity.InspectionDay, entityId: day._id, details: { userId: who } }, session);
      return inspectionDayService.load(id, session);
    });
  }
}

export const inspectionDayMarkService = new InspectionDayMarkService();
