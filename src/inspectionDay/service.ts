import { ClientSession, Types } from "mongoose";
import { auditEventService } from "../auditEvent/service";
import { AuditAction, AuditEntity } from "../auditEvent/enum";
import { Buyer } from "../buyer/entity";
import { holdBuyers } from "../buyer/hold";
import { buyerRef } from "../buyer/ref";
import { BuyerStage } from "../buyer/enum";
import { contactGate } from "../buyer/contactGate";
import { ContactStop } from "../buyer/enum";
import { IBuyer } from "../buyer/interface";
import { buyerService } from "../buyer/service";
import { advanceStages } from "../buyer/stage";
import { Estate } from "../estate/entity";
import { EstateStatus } from "../estate/enum";
import { estateService } from "../estate/service";
import { INSPECTION_LIMITS } from "../inspection/constants";
import { Inspection } from "../inspection/entity";
import { InspectionStatus, InspectionType } from "../inspection/enum";
import { IInspection } from "../inspection/interface";
import { isWrittenDown, needsOutcome } from "../inspection/written";
import { IOrganization } from "../organization/interface";
import { SystemEventType } from "../timeline/enum";
import { timelineService } from "../timeline/service";
import { Sale } from "../sale/entity";
import { Role, UserStatus } from "../user/enum";
import { IUser } from "../user/interface";
import { userService } from "../user/service";
import { MessageResponse } from "../utils/enum";
import { AppError, LockConflictError } from "../utils/error";
import { transactionUtil } from "../utils/transaction";
import { byBuyer, saidAbout, standingWith } from "./telling";
import { zonedTime } from "../utils/zonedTime";
import { INSPECTION_DAY, TAKEN_OFF } from "./constants";
import { InspectionDay } from "./entity";
import { AddResult, EarlierVisit, InspectionDayStatus } from "./enum";
import { DayBuyer, DayVisit, IAddBuyersInput, IAddedBuyer, IChangeDayInput, IDayFigures, IDayRights, IInspectionDay, IListDaysQuery, IMakeDayInput, IPublicDayBuyer, IPublicDayPage, IPublicInspectionDay } from "./interface";

const NOT_FOUND = "Group day not found.";
const NOT_OPEN = "This group day is closed or was cancelled.";
const BUYER_NOT_FOUND = "Buyer not found.";
const NOT_ON_DAY = "This buyer isn't on this group day.";
const MARKED = "Some buyers are already marked, so this day can't be moved. Cancel it and make a new one, or undo the marks first.";
const OWNER_ONLY = "Only an Owner/Admin can do this.";
const CHANGED = "This group day was changed a moment ago. Look at it again, then make your change.";
export const VISIT = "inspectionDayId isOnDay onDaySince statusChangedAt buyerId estateId status scheduledAt guests arrivedUnbooked handledByUserId createdAt mark.at mark.byUserId outcome";

const blank = (value?: string) => (value && value.trim() ? value.trim() : undefined);
const same = (a: unknown, b: unknown) => String(a) === String(b);
// Marking opens at midnight on the day's own date, at the estate.
export const opensAt = (day: Pick<IInspectionDay, "startsAt" | "timezone">) => zonedTime.startOfDay(day.startsAt, day.timezone);
// A buyer and those with them.
export const peopleIn = (visit: Pick<IInspection, "guests">) => 1 + (visit.guests ?? 0);

// The line on each buyer's timeline, and in the activity log, for a visit
// booked on a day or moved with it.
type Booked = Pick<IInspection, "_id" | "buyerId">;
const bookedLines = async (day: IInspectionDay, visits: Booked[], estateName: string, session: ClientSession, action = AuditAction.InspectionScheduled) => {
  if (!visits.length) return;
  const scheduledAt = day.startsAt.toISOString();
  const rescheduled = action === AuditAction.InspectionRescheduled && { rescheduled: true };
  await timelineService.recordSystem(
    visits.map((visit) => ({
      buyerId: visit.buyerId,
      eventType: SystemEventType.InspectionScheduled,
      data: { inspectionId: String(visit._id), type: InspectionType.Physical, scheduledAt, estateName, groupDayId: String(day._id), ...rescheduled },
      relatedEntity: "Inspection",
      relatedEntityId: visit._id,
    })),
    session
  );
  await auditEventService.recordMany(
    visits.map((visit) => ({ action, entity: AuditEntity.Inspection, entityId: visit._id, details: { buyerId: String(visit.buyerId), scheduledAt, estateName, groupDayId: String(day._id) } })),
    session
  );
};

// Visits cancelled together: the day's own reason on each.
const cancelledLines = async (day: Pick<IInspectionDay, "_id">, visits: Booked[], session: ClientSession) => {
  if (!visits.length) return;
  await timelineService.recordSystem(
    visits.map((visit) => ({
      buyerId: visit.buyerId,
      eventType: SystemEventType.InspectionStatusChanged,
      data: { inspectionId: String(visit._id), status: InspectionStatus.Cancelled, groupDayId: String(day._id) },
      relatedEntity: "Inspection",
      relatedEntityId: visit._id,
    })),
    session
  );
  await auditEventService.recordMany(
    visits.map((visit) => ({
      action: AuditAction.InspectionStatusChanged,
      entity: AuditEntity.Inspection,
      entityId: visit._id,
      details: { buyerId: String(visit.buyerId), from: InspectionStatus.Scheduled, to: InspectionStatus.Cancelled, groupDayId: String(day._id) },
    })),
    session
  );
};

const dayAudit = (action: AuditAction, day: Pick<IInspectionDay, "_id">, details: Record<string, unknown>) => ({ action, entity: AuditEntity.InspectionDay, entityId: day._id, details });

/**
 * Group inspection days (17 Part B). Every query runs in the request's
 * organisation (tenant plugin). Who may do what is decided here, never by
 * the screen.
 */
class InspectionDayService {
  // ── Who may do what (§B3) ──

  public rights(day: IInspectionDay, user: IUser, now = new Date()): IDayRights {
    const isOpen = day.status === InspectionDayStatus.Open;
    const isOwner = user.role === Role.OwnerAdmin;
    return {
      canChange: isOwner && isOpen,
      canClose: isOpen && (isOwner || same(day.inChargeUserId, user._id)),
      canReopen: isOwner && day.status === InspectionDayStatus.Closed,
      canMarkAll: isOpen && (isOwner || this.heldGate(day, user, now)),
    };
  }

  // Whether this person had the gate list at that moment.
  public heldGate(day: Pick<IInspectionDay, "gates">, user: Pick<IUser, "_id">, at: Date) {
    return day.gates.some((gate) => same(gate.userId, user._id) && gate.from <= at && at < gate.endsAt);
  }

  public ownerOnly(user: IUser) {
    if (user.role !== Role.OwnerAdmin) throw new AppError(403, OWNER_ONLY);
  }

  public async load(id: string | Types.ObjectId, session?: ClientSession) {
    const day = await InspectionDay.findById(id).session(session ?? null);
    if (!day) throw new AppError(404, NOT_FOUND);
    return day;
  }

  public async loadOpen(id: string | Types.ObjectId, session: ClientSession) {
    const day = await this.load(id, session);
    if (day.status !== InspectionDayStatus.Open) throw new AppError(409, NOT_OPEN);
    return day;
  }

  // The buyer's visit on this day, for someone who may work with the buyer.
  private async loadVisit(day: IInspectionDay, buyerId: string, user: IUser, session: ClientSession) {
    const buyer = await buyerService.findForUser(buyerId, user, session);
    if (!buyer) throw new AppError(404, BUYER_NOT_FOUND);
    const visit = await Inspection.findOne({ inspectionDayId: day._id, buyerId: buyer._id, isOnDay: true }).session(session);
    if (!visit) throw new AppError(404, NOT_ON_DAY);
    return visit;
  }

  // ── Making and changing a day (Owner/Admin only, correction 8) ──

  private checkWhen(startsAt: Date) {
    const now = Date.now();
    if (startsAt.getTime() > now + INSPECTION_LIMITS.aheadMs) throw new AppError(400, "A group day can be at most a year ahead.");
    if (startsAt.getTime() < now - INSPECTION_LIMITS.behindMs) throw new AppError(400, "A group day more than a week ago can't be added.");
  }

  private async checkInCharge(id: string, session: ClientSession) {
    const member = await userService.findById(id, session);
    if (!member || member.status !== UserStatus.Active) throw new AppError(400, "Please choose an active member of your team.");
    return member;
  }

  public async make(user: IUser, organization: IOrganization, input: IMakeDayInput) {
    this.ownerOnly(user);
    this.checkWhen(input.startsAt);
    return transactionUtil.run(async (session) => {
      const estate = await estateService.findById(input.estateId, session);
      if (!estate || estate.status !== EstateStatus.Active) throw new AppError(400, "Please choose an active estate.");
      const inCharge = await this.checkInCharge(input.inChargeUserId, session);
      const [day] = await InspectionDay.create(
        [{ estateId: estate._id, startsAt: input.startsAt, timezone: organization.timezone, meetingPoint: input.meetingPoint, inChargeUserId: inCharge._id, seats: input.seats ?? undefined, note: blank(input.note), createdBy: user._id }],
        { session }
      );
      await auditEventService.record(dayAudit(AuditAction.InspectionDayMade, day, { estateName: estate.name, startsAt: day.startsAt.toISOString(), ...(day.seats && { seats: day.seats }) }), session);
      return this.publicOne(day, estate.name, `${inCharge.firstName} ${inCharge.lastName}`.trim());
    });
  }

  public async change(user: IUser, id: string, input: IChangeDayInput) {
    this.ownerOnly(user);
    return transactionUtil.run(async (session) => {
      const day = await this.loadOpen(id, session);
      if (day.version !== input.version) throw new AppError(409, CHANGED, MessageResponse.Conflict);
      const seats = input.seats ?? undefined;
      if (seats !== undefined && seats !== day.seats && seats < day.seatsTaken) throw new AppError(400, `${day.seatsTaken} seats are taken already, so there can't be fewer.`);
      const isMoved = input.startsAt.getTime() !== day.startsAt.getTime();
      if (isMoved) this.checkWhen(input.startsAt);
      const inChargeUserId = same(input.inChargeUserId, day.inChargeUserId) ? day.inChargeUserId : (await this.checkInCharge(input.inChargeUserId, session))._id;

      day.set({ startsAt: input.startsAt, meetingPoint: input.meetingPoint, inChargeUserId, seats, note: blank(input.note) });
      const fields = day.modifiedPaths();
      if (!fields.length) return day;
      const now = new Date();
      if (isMoved || fields.includes("meetingPoint")) day.set({ changedAt: now, detailsVersion: day.version + 1 });
      // The gate list goes with the day to its new date.
      if (isMoved) day.gates = day.gates.map((gate) => ({ userId: gate.userId, from: gate.from, endsAt: gate.endsAt > now ? this.gateEndsAt(day) : gate.endsAt }));
      day.version += 1;

      if (isMoved) {
        const visits = await Inspection.find({ inspectionDayId: day._id, isOnDay: true }).select("buyerId status").session(session).lean<Pick<DayVisit, "_id" | "buyerId" | "status">[]>();
        if (visits.some((visit) => visit.status !== InspectionStatus.Scheduled)) throw new AppError(409, MARKED);
        if (visits.length) {
          await Inspection.updateMany({ inspectionDayId: day._id, isOnDay: true }, { $set: { scheduledAt: day.startsAt } }, { session });
          const estate = await Estate.findById(day.estateId).setOptions({ withDeleted: true }).select("name").session(session).lean();
          await bookedLines(day, visits, estate?.name ?? "", session, AuditAction.InspectionRescheduled);
        }
      }
      await day.save({ session });
      await auditEventService.record(dayAudit(AuditAction.InspectionDayChanged, day, { fields, startsAt: day.startsAt.toISOString() }), session);
      return day;
    });
  }

  // The day is off: everyone still coming is cancelled with it, and keeps
  // their place on the list, so they can be told (§B5).
  public async cancel(user: IUser, id: string, reason: string) {
    this.ownerOnly(user);
    return transactionUtil.run(async (session) => {
      const day = await this.loadOpen(id, session);
      const visits = await Inspection.find({ inspectionDayId: day._id, isOnDay: true }).select("buyerId status").session(session).lean<Pick<DayVisit, "_id" | "buyerId" | "status">[]>();
      if (visits.some((visit) => visit.status !== InspectionStatus.Scheduled)) throw new AppError(409, "Some buyers are already marked, so this day can't be cancelled. Undo the marks first, or close the day.");
      const now = new Date();
      if (visits.length) {
        await Inspection.updateMany({ inspectionDayId: day._id, isOnDay: true }, { $set: { status: InspectionStatus.Cancelled, statusChangedAt: now, cancelReason: reason } }, { session });
        await cancelledLines(day, visits, session);
      }
      day.set({ status: InspectionDayStatus.Cancelled, cancelReason: reason, changedAt: now, seatsTaken: 0, gates: this.endedGates(day, now), detailsVersion: day.version + 1, version: day.version + 1 });
      await day.save({ session });
      await auditEventService.record(dayAudit(AuditAction.InspectionDayCancelled, day, { startsAt: day.startsAt.toISOString(), buyers: visits.length }), session);
      return day;
    });
  }

  // It lasts to the end of the day after the group day, at the estate.
  public gateEndsAt(day: Pick<IInspectionDay, "startsAt" | "timezone">) {
    return zonedTime.addDays(zonedTime.startOfDay(day.startsAt, day.timezone), 2, day.timezone);
  }

  // Every turn with the gate list is over now.
  public endedGates(day: IInspectionDay, now: Date) {
    return day.gates.map((gate) => ({ userId: gate.userId, from: gate.from, endsAt: gate.endsAt < now ? gate.endsAt : now }));
  }

  // ── Who is coming (§B2) ──

  /**
   * Up to 50 buyers in one transaction, each with its own answer. Those who
   * can be added are added together. The seats are counted on the day itself
   * and written only if it still stands as read, so the last seat goes to one.
   */
  public async add(user: IUser, id: string, { buyers: wanted }: IAddBuyersInput) {
    return transactionUtil.run(async (session) => {
      const day = await this.loadOpen(id, session);
      const ids = wanted.map((row) => new Types.ObjectId(row.buyerId));
      const buyers = await Buyer.find({ _id: { $in: ids }, ...buyerService.scopeFor(user) }).select("assignedUserId stage timezone").session(session).lean<IBuyer[]>();
      await holdBuyers(buyers.map((buyer) => buyer._id), session);
      const near = { $gte: new Date(day.startsAt.getTime() - INSPECTION_DAY.nearMs), $lte: new Date(day.startsAt.getTime() + INSPECTION_DAY.nearMs) };
      const visits = await Inspection.find({
        $or: [
          { inspectionDayId: day._id, isOnDay: true },
          { buyerId: { $in: ids }, status: InspectionStatus.Scheduled, estateId: day.estateId, type: InspectionType.Physical, scheduledAt: near },
        ],
      }).select(VISIT).sort({ scheduledAt: 1, _id: 1 }).session(session).lean<DayVisit[]>();

      const isHere = (visit: DayVisit) => Boolean(visit.isOnDay) && same(visit.inspectionDayId, day._id);
      const known = new Map(buyers.map((buyer) => [String(buyer._id), buyer]));
      const here = new Set(visits.filter(isHere).map((visit) => String(visit.buyerId)));
      const elsewhere = new Map(visits.filter((visit) => !isHere(visit)).reverse().map((visit) => [String(visit.buyerId), visit]));

      const now = new Date();
      const booked: Partial<IInspection>[] = [];
      const moved: { visit: DayVisit; guests: number }[] = [];
      const joining: IBuyer[] = [];
      let taken = day.seatsTaken;
      const answers = wanted.map(({ buyerId, guests, earlierVisit }): IAddedBuyer => {
        const buyer = known.get(buyerId);
        const earlier = elsewhere.get(buyerId);
        if (!buyer) return { buyerId, result: AddResult.NotYours };
        if (here.has(buyerId)) return { buyerId, result: AddResult.AlreadyOn };
        if (earlier && !earlierVisit) return { buyerId, result: AddResult.HasVisit, visitAt: earlier.scheduledAt };
        if (day.seats !== undefined && taken + 1 + guests > day.seats) return { buyerId, result: AddResult.NoSeat };
        taken += 1 + guests;
        joining.push(buyer);
        if (earlier && earlierVisit === EarlierVisit.Move) {
          moved.push({ visit: earlier, guests });
          return { buyerId, result: AddResult.Moved };
        }
        booked.push({
          _id: new Types.ObjectId(),
          buyerId: buyer._id,
          estateId: day.estateId,
          type: InspectionType.Physical,
          scheduledAt: day.startsAt,
          timezone: buyer.timezone,
          status: InspectionStatus.Scheduled,
          statusChangedAt: now,
          // Their rep, as for any visit; never the person in charge (§B7).
          handledByUserId: buyer.assignedUserId ?? user._id,
          createdBy: user._id,
          inspectionDayId: day._id,
          isOnDay: true,
          onDaySince: now,
          guests,
        });
        return { buyerId, result: AddResult.Added };
      });

      if (joining.length) {
        if (here.size + joining.length > INSPECTION_DAY.maxBuyers) throw new AppError(409, `A group day can have at most ${INSPECTION_DAY.maxBuyers} buyers. Make a second day for the others.`);
        if (booked.length) await Inspection.insertMany(booked, { session });
        if (moved.length) {
          await Inspection.bulkWrite(
            moved.map(({ visit, guests }) => ({
              updateOne: { filter: { _id: visit._id }, update: { $set: { inspectionDayId: day._id, isOnDay: true, onDaySince: now, guests, scheduledAt: day.startsAt } } },
            })),
            { session }
          );
          // Moved here from another group day: their seats there are free.
          for (const { visit } of moved) if (visit.isOnDay) await this.freeSeats(visit, session);
        }
        await this.takeSeats(day, taken - day.seatsTaken, session);
        const estate = await Estate.findById(day.estateId).setOptions({ withDeleted: true }).select("name").session(session).lean();
        const estateName = estate?.name ?? "";
        await bookedLines(day, booked as Booked[], estateName, session);
        await bookedLines(day, moved.map(({ visit }) => visit), estateName, session, AuditAction.InspectionRescheduled);
        await advanceStages(joining, BuyerStage.InspectionScheduled, "inspection", session);
      }
      day.seatsTaken = taken;
      return { day, answers };
    });
  }

  // Seats taken, or given back when negative: only on the day as it was read.
  public async takeSeats(day: IInspectionDay, seats: number, session: ClientSession) {
    const { matchedCount } = await InspectionDay.updateOne({ _id: day._id, version: day.version, seatsTaken: day.seatsTaken }, { $inc: { seatsTaken: seats } }, { session });
    if (!matchedCount) throw new LockConflictError("The group day changed while its seats were counted.");
  }

  // A visit left the day it was on.
  public async freeSeats(visit: Pick<IInspection, "inspectionDayId" | "guests">, session: ClientSession) {
    await InspectionDay.updateOne({ _id: visit.inspectionDayId }, { $inc: { seatsTaken: -peopleIn(visit) } }, { session });
  }

  public async setGuests(user: IUser, id: string, buyerId: string, guests: number) {
    return transactionUtil.run(async (session) => {
      const day = await this.loadOpen(id, session);
      const visit = await this.loadVisit(day, buyerId, user, session);
      const more = guests - (visit.guests ?? 0);
      if (!more) return day;
      // Someone already here is never refused for a seat.
      const isComing = visit.status === InspectionStatus.Scheduled;
      if (more > 0 && isComing && day.seats !== undefined && day.seatsTaken + more > day.seats) throw new AppError(409, `Full: ${day.seatsTaken} of ${day.seats}.`, MessageResponse.NoSeat);
      visit.guests = guests;
      await visit.save({ session });
      await this.takeSeats(day, more, session);
      await auditEventService.record({ action: AuditAction.InspectionRescheduled, entity: AuditEntity.Inspection, entityId: visit._id, details: { buyerId: String(visit.buyerId), fields: ["guests"], guests, groupDayId: String(day._id) } }, session);
      day.seatsTaken += more;
      return day;
    });
  }

  public async takeOff(user: IUser, id: string, buyerId: string, reason?: string) {
    return transactionUtil.run(async (session) => {
      const day = await this.loadOpen(id, session);
      const visit = await this.loadVisit(day, buyerId, user, session);
      if (visit.status !== InspectionStatus.Scheduled) throw new AppError(409, "This buyer is already marked. Undo the mark first.");
      visit.set({ status: InspectionStatus.Cancelled, statusChangedAt: new Date(), cancelReason: blank(reason) ?? TAKEN_OFF, isOnDay: false });
      await visit.save({ session });
      await this.takeSeats(day, -peopleIn(visit), session);
      await cancelledLines(day, [visit], session);
      day.seatsTaken -= peopleIn(visit);
      return day;
    });
  }

  // ── Reading ──

  public async list({ estateId }: IListDaysQuery) {
    const at = estateId ? { estateId: new Types.ObjectId(estateId) } : {};
    const [open, ended] = await Promise.all([
      InspectionDay.find({ ...at, status: InspectionDayStatus.Open }).sort({ startsAt: 1, _id: 1 }).limit(INSPECTION_DAY.openDays).lean<IInspectionDay[]>(),
      InspectionDay.find({ ...at, status: { $in: [InspectionDayStatus.Closed, InspectionDayStatus.Cancelled] } }).sort({ startsAt: -1, _id: -1 }).limit(INSPECTION_DAY.endedDays).lean<IInspectionDay[]>(),
    ]);
    return this.toPublic([...open, ...ended]);
  }

  // The day, and the buyers on it this person may see: their own, or
  // everyone while they have the gate list, with only what the gate needs of
  // another rep's (§B3).
  public async page(user: IUser, id: string): Promise<IPublicDayPage> {
    const dayId = new Types.ObjectId(id);
    const [day, visits, said] = await Promise.all([this.load(id), Inspection.find({ inspectionDayId: dayId }).select(VISIT).sort({ createdAt: 1, _id: 1 }).lean<DayVisit[]>(), saidAbout(dayId)]);
    const visitsOf = byBuyer(visits);
    const saidTo = byBuyer(said);
    const now = new Date();
    const can = this.rights(day, user);
    const [buyers, [publicDay], bought] = await Promise.all([
      visits.length || said.length
        ? Buyer.find({ _id: { $in: [...visits, ...said].map((row) => row.buyerId) }, ...(can.canMarkAll ? {} : buyerService.scopeFor(user)) }).setOptions({ withRemoved: true }).select("name nameLower phoneE164 optedOut assignedUserId removedAt").sort({ nameLower: 1, _id: 1 }).lean<DayBuyer[]>()
        : [],
      this.toPublic([day]),
      this.boughtSince(day, visits),
    ]);
    const held = day.gates.find((gate) => gate.from <= now && now < gate.endsAt);
    const isOwner = user.role === Role.OwnerAdmin;
    const people = [...buyers.map((buyer) => buyer.assignedUserId), ...visits.map((visit) => visit.mark?.byUserId), isOwner ? held?.userId : undefined];
    const names = await userService.namesByIds([...new Set(people.filter(Boolean).map(String))].map((userId) => new Types.ObjectId(userId)));
    const nameOf = (userId?: Types.ObjectId) => userId && names.get(String(userId));

    // Taken off and put back: only the visit that stands.
    const standing = (buyerId: Types.ObjectId) => {
      const theirs = visitsOf.get(String(buyerId))!;
      return theirs.find((one) => one.isOnDay) ?? theirs[theirs.length - 1];
    };
    const listed = buyers.filter((buyer) => visitsOf.has(String(buyer._id)));
    const mine = buyers.filter((buyer) => buyerService.canSee(user, buyer));
    const own = mine.filter((buyer) => visitsOf.has(String(buyer._id))).map((buyer) => standing(buyer._id));
    // Theirs only, even with the gate list: that is for marking (§B3).
    const stands = mine.filter((buyer) => !buyer.removedAt).map((buyer) => ({ buyer, ...standingWith(day, visitsOf.get(String(buyer._id)) ?? [], saidTo.get(String(buyer._id)) ?? [], now) }));
    const who = (buyer: DayBuyer) => ({ buyer: buyerRef(buyer._id, buyer), assignedTo: nameOf(buyer.assignedUserId) });
    const rows = listed.flatMap((buyer): IPublicDayBuyer[] => {
      const visit = standing(buyer._id);
      const isOwn = buyerService.canSee(user, buyer);
      if (!isOwn && !visit.isOnDay) return [];
      return [
        {
          inspectionId: String(visit._id),
          buyer: { ...buyerRef(buyer._id, buyer), ...(isOwn ? { phoneE164: buyer.phoneE164, optedOut: Boolean(buyer.optedOut) } : { phoneEnd: buyer.phoneE164?.slice(-3) }) },
          isOwn,
          assignedTo: isOwn ? nameOf(buyer.assignedUserId) : undefined,
          status: visit.status,
          isOnDay: Boolean(visit.isOnDay),
          guests: visit.guests ?? 0,
          arrivedUnbooked: Boolean(visit.arrivedUnbooked),
          mark: visit.mark && { at: visit.mark.at, by: nameOf(visit.mark.byUserId) },
          isWrittenDown: isOwn && isWrittenDown(visit),
          needsOutcome: isOwn && Boolean(visit.isOnDay) && needsOutcome(visit),
        },
      ];
    });
    const notMarked = (list: DayVisit[]) => list.filter((visit) => visit.isOnDay && visit.status === InspectionStatus.Scheduled).length;
    return {
      day: publicDay,
      can,
      buyers: rows,
      asked: stands.flatMap(({ buyer, askedAt }) => (askedAt ? [{ ...who(buyer), askedAt }] : [])),
      toTell: stands.filter(({ isToTell }) => isToTell).map(({ buyer, isComing }) => {
        const gate = contactGate(buyer);
        const stop = gate.stop ?? (gate.canMessage ? undefined : ContactStop.NoPhone);
        return { ...who(buyer), isComing, ...(stop && { stop }) };
      }),
      figures: this.figures(own, bought),
      // Other reps' buyers nobody has marked: how many, never who (correction 9).
      othersNotMarked: can.canClose && !can.canMarkAll ? notMarked(visits) - notMarked(own) : 0,
      gate: isOwner && held ? { id: String(held.userId), name: nameOf(held.userId) ?? "" } : undefined,
    };
  }

  // Those who came and have a sale dated on or after the day, not cancelled.
  private async boughtSince(day: IInspectionDay, visits: DayVisit[]) {
    const came = visits.filter((visit) => visit.isOnDay && visit.status === InspectionStatus.Completed).map((visit) => visit.buyerId);
    if (!came.length) return new Set<string>();
    const sales = await Sale.find({ buyerId: { $in: came }, isActive: true, saleDate: { $gte: zonedTime.calendarDate(day.startsAt, day.timezone) } }).select("buyerId").lean<{ buyerId: Types.ObjectId }[]>();
    return new Set(sales.map((sale) => String(sale.buyerId)));
  }

  // The day's own page (§B7): this person's buyers, each once.
  private figures(visits: DayVisit[], bought: Set<string>): IDayFigures {
    const here = visits.filter((visit) => visit.isOnDay && visit.status !== InspectionStatus.Cancelled);
    const came = here.filter((visit) => visit.status === InspectionStatus.Completed);
    const arrived = here.filter((visit) => visit.arrivedUnbooked).length;
    return {
      bookedBefore: here.length - arrived,
      arrivedUnbooked: arrived,
      came: came.length,
      peopleWhoCame: came.reduce((sum, visit) => sum + peopleIn(visit), 0),
      didNotCome: here.filter((visit) => visit.status === InspectionStatus.NoShow).length,
      notMarked: here.filter((visit) => visit.status === InspectionStatus.Scheduled).length,
      cancelled: visits.length - here.length,
      boughtSince: came.filter((visit) => bought.has(String(visit.buyerId))).length,
      withoutOutcome: came.filter(needsOutcome).length,
    };
  }

  public async toPublic(days: IInspectionDay[]): Promise<IPublicInspectionDay[]> {
    if (!days.length) return [];
    const [estates, users] = await Promise.all([
      Estate.find({ _id: { $in: days.map((day) => day.estateId) } }).setOptions({ withDeleted: true }).select("name").lean(),
      userService.namesByIds(days.map((day) => day.inChargeUserId)),
    ]);
    const estateNames = new Map(estates.map((estate) => [String(estate._id), estate.name]));
    return days.map((day) => this.publicOne(day, estateNames.get(String(day.estateId)) ?? "", users.get(String(day.inChargeUserId)) ?? ""));
  }

  private publicOne(day: IInspectionDay, estateName: string, inChargeName: string): IPublicInspectionDay {
    return {
      id: String(day._id),
      estate: { id: String(day.estateId), name: estateName },
      startsAt: day.startsAt,
      timezone: day.timezone,
      meetingPoint: day.meetingPoint,
      inCharge: { id: String(day.inChargeUserId), name: inChargeName },
      seats: day.seats,
      seatsTaken: day.seatsTaken,
      note: day.note,
      status: day.status,
      cancelReason: day.cancelReason,
      closedAt: day.closedAt,
      changedAt: day.status !== InspectionDayStatus.Closed && day.startsAt > new Date() ? day.changedAt : undefined,
      stillToClose: day.status === InspectionDayStatus.Open && day.startsAt < new Date(),
      isMarking: day.status === InspectionDayStatus.Open && opensAt(day) <= new Date(),
      version: day.version,
    };
  }
}

export const inspectionDayService = new InspectionDayService();
