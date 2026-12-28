import { ClientSession, Types } from "mongoose";
import { AuditAction, AuditEntity } from "../auditEvent/enum";
import { auditEventService } from "../auditEvent/service";
import { contactGate } from "../buyer/contactGate";
import { IBuyer } from "../buyer/interface";
import { buyerService } from "../buyer/service";
import { buyerTimeZone } from "../buyer/timeZone";
import { DayMarker } from "../buyerMessage/enum";
import { buyerCalled, visitDay, visitTime } from "../buyerMessage/facts";
import { sendingTo } from "../buyerMessage/message";
import { playbookConfig } from "../config/playbook";
import { Estate } from "../estate/entity";
import { Inspection } from "../inspection/entity";
import { IPaperMessage } from "../issuedReceipt/interface";
import { IOrganization } from "../organization/interface";
import { DayPurpose, SystemEventType } from "../timeline/enum";
import { timelineService } from "../timeline/service";
import { IUser } from "../user/interface";
import { MessageResponse } from "../utils/enum";
import { AppError } from "../utils/error";
import { transactionUtil } from "../utils/transaction";
import { InspectionDay } from "./entity";
import { InspectionDayStatus } from "./enum";
import { DayVisit, IInspectionDay, IPublicDayMessage } from "./interface";
import { inspectionDayService, VISIT } from "./service";
import { saidAbout, standingWith } from "./telling";

const CHANGED = "This group day was changed a moment ago. Look at it again before you tell anyone.";
const STARTED = "This group day has started already.";
const CLOSED = "This group day is closed.";
const OFF = "This group day was cancelled.";
const NOT_OFF = "This group day isn't cancelled.";
const NOTHING_NEW = "This buyer is coming, and there is nothing new to tell them.";

const refuse = (reason: string) => new AppError(409, reason, MessageResponse.Conflict);

/**
 * Messages about a group day, one buyer at a time, from the person's own
 * phone (17 §B6). Plain templates; no AI. None says who else is coming, or
 * how many.
 */
class InspectionDayMessageService {
  // Whether this can be said about the day as it is now.
  private check(day: IInspectionDay, purpose: DayPurpose, now: Date) {
    if (day.status === InspectionDayStatus.Closed) throw refuse(CLOSED);
    const isOff = day.status === InspectionDayStatus.Cancelled;
    if (isOff !== (purpose === DayPurpose.Cancelled)) throw refuse(isOff ? OFF : NOT_OFF);
    if (!isOff && day.startsAt <= now) throw refuse(STARTED);
  }

  private words(day: IInspectionDay, purpose: DayPurpose, estate: string, buyer: IBuyer, user: IUser, organization: IOrganization, now: Date): IPaperMessage {
    const gate = contactGate(buyer);
    const playbook = playbookConfig.get(organization.country);
    const clock = { now, timeZone: day.timezone, buyer: { timeZone: buyerTimeZone(buyer, day.timezone) } };
    const called = playbook && buyerCalled(buyer.name, playbook.titles);
    const values: Record<DayMarker, string> = {
      [DayMarker.Buyer]: [playbook?.greeting, called].filter(Boolean).join(" "),
      [DayMarker.Rep]: user.firstName,
      [DayMarker.Company]: organization.name,
      [DayMarker.Estate]: estate,
      [DayMarker.VisitDate]: visitDay(day.startsAt, clock),
      [DayMarker.VisitTime]: visitTime(day.startsAt, clock),
      [DayMarker.MeetingPoint]: day.meetingPoint,
    };
    const fill = (text: string) => text.replace(/\{\{(.*?)\}\}/g, (_, marker: DayMarker) => values[marker]);
    return {
      purpose,
      optedOut: Boolean(buyer.optedOut),
      // Nothing to send to a buyer who asked not to be contacted.
      texts: playbook && !buyer.optedOut ? playbook.languages.map(({ code, label }) => ({ code, label, text: fill(playbook.days[purpose][code]) })) : [],
      ...sendingTo(buyer, gate, organization, now),
    };
  }

  /** What to say to this buyer now: come, it has changed, or it is off. */
  public async ready(user: IUser, organization: IOrganization, id: string, buyerId: string, now = new Date()): Promise<IPublicDayMessage> {
    const [day, buyer] = await Promise.all([inspectionDayService.load(id), buyerService.findForUser(buyerId, user)]);
    if (!buyer) throw new AppError(404, "Buyer not found.");
    const [visits, said, estate] = await Promise.all([
      Inspection.find({ inspectionDayId: day._id, buyerId: buyer._id }).select(VISIT).lean<DayVisit[]>(),
      saidAbout(day._id, buyer._id),
      Estate.findById(day.estateId).setOptions({ withDeleted: true }).select("name").lean(),
    ]);
    const { isComing, isToTell } = standingWith(day, visits, said, now);
    const isOff = day.status === InspectionDayStatus.Cancelled;
    const purpose = isOff ? DayPurpose.Cancelled : isToTell ? DayPurpose.Changed : DayPurpose.Invitation;
    this.check(day, purpose, now);
    if (!isToTell && (isOff || isComing || visits.some((visit) => visit.isOnDay))) throw refuse(isOff ? OFF : NOTHING_NEW);
    return { dayVersion: day.version, isToTell, message: this.words(day, purpose, estate?.name ?? "", buyer, user, organization, now) };
  }

  /**
   * The day a message is about. `isOpening`: it is about to go out, so it
   * must say what is true now. Once it has gone, it went: it is kept with the
   * version it told, and the buyer stays to be told if that is an old one.
   */
  public async forMessage(purpose: DayPurpose, about: { inspectionDayId?: Types.ObjectId | string; dayVersion?: number }, isOpening: boolean, session: ClientSession) {
    const day = await inspectionDayService.load(String(about.inspectionDayId), session);
    if (isOpening) {
      this.check(day, purpose, new Date());
      if (about.dayVersion! < (day.detailsVersion ?? 1)) throw refuse(CHANGED);
    }
    return { _id: day._id, dayVersion: Math.min(about.dayVersion!, day.version) };
  }

  /** "I've told them", some other way: who and when, on the buyer's timeline. */
  public async told(user: IUser, id: string, buyerId: string, version: number, now = new Date()) {
    await transactionUtil.run(async (session) => {
      const day = await inspectionDayService.load(id, session);
      const buyer = await buyerService.findForUser(buyerId, user, session);
      if (!buyer) throw new AppError(404, "Buyer not found.");
      if (version < (day.detailsVersion ?? 1)) throw refuse(CHANGED);
      const visits = await Inspection.find({ inspectionDayId: day._id, buyerId: buyer._id }).select(VISIT).session(session).lean<DayVisit[]>();
      // Nothing to tell, or told a moment ago by somebody else: done already.
      if (!standingWith(day, visits, await saidAbout(day._id, buyer._id, session), now).isToTell) return;
      // Two people at the same moment: the second reads the first one's line.
      await InspectionDay.updateOne({ _id: day._id }, { $set: { updatedAt: now } }, { session, timestamps: false });
      await timelineService.recordSystem([{ buyerId: buyer._id, eventType: SystemEventType.ToldDayChanged, inspectionDayId: day._id, dayVersion: day.version }], session);
      await auditEventService.record({ action: AuditAction.InspectionDayTold, entity: AuditEntity.InspectionDay, entityId: day._id, details: { buyerId: String(buyer._id), startsAt: day.startsAt.toISOString() } }, session);
    });
  }
}

export const inspectionDayMessageService = new InspectionDayMessageService();
