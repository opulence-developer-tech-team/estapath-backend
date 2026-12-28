import { ClientSession, Types } from "mongoose";
import { InspectionStatus } from "../inspection/enum";
import { TimelineEvent } from "../timeline/entity";
import { DayPurpose, SystemEventType } from "../timeline/enum";
import { requestContext } from "../utils/requestContext";
import { zonedTime } from "../utils/zonedTime";
import { InspectionDayStatus } from "./enum";
import { DaySaid, DayStanding, DayVisit, IInspectionDay } from "./interface";

/**
 * What was said to buyers about this day: messages somebody answered "Yes"
 * for, and "I've told them". One marked "not sent" since counts for nothing.
 * One round trip, however many there are.
 */
export const saidAbout = async (dayId: Types.ObjectId, buyerId?: Types.ObjectId, session?: ClientSession): Promise<DaySaid[]> => {
  const organizationId = requestContext.getOrganizationId();
  return TimelineEvent.aggregate<DaySaid>([
    { $match: { inspectionDayId: dayId, ...(buyerId && { buyerId }) } },
    {
      $lookup: {
        from: TimelineEvent.collection.name,
        localField: "_id",
        foreignField: "relatedEntityId",
        pipeline: [{ $match: { organizationId, eventType: SystemEventType.MessageMarkedNotSent } }, { $project: { _id: 1 } }],
        as: "notSent",
      },
    },
    { $match: { notSent: { $size: 0 } } },
    { $project: { buyerId: 1, purpose: 1, eventType: 1, occurredAt: 1, dayVersion: 1 } },
    { $sort: { occurredAt: 1, _id: 1 } },
  ]).session(session ?? null);
};

// Telling is over when the day has started; one that was cancelled stays
// until its own date is over, for whoever may still turn up.
const canStillTell = (day: IInspectionDay, now: Date) => {
  if (day.status === InspectionDayStatus.Open) return now < day.startsAt;
  return day.status === InspectionDayStatus.Cancelled && now < zonedTime.addDays(zonedTime.startOfDay(day.startsAt, day.timezone), 1, day.timezone);
};

/**
 * Where one buyer stands with the day (17 §B2, §B5). Worked out each time,
 * never stored.
 * - Asked: the last invitation somebody sent them, unless they are on the
 *   list, or were taken off it since.
 * - To be told: they were Coming, or Asked, when the date, the time or the
 *   meeting point last changed or the day was cancelled, and nobody has told
 *   them since. Judged by the version they were told, not by a clock.
 */
export const standingWith = (day: IInspectionDay, visits: DayVisit[], said: DaySaid[], now: Date): DayStanding => {
  const visit = visits.find((one) => one.isOnDay);
  const leftAt = Math.max(0, ...visits.filter((one) => !one.isOnDay).map((one) => one.statusChangedAt.getTime()));
  const invitation = visit ? undefined : said.findLast((event) => event.purpose === DayPurpose.Invitation && event.occurredAt.getTime() > leftAt);
  const isComing = visit?.status === (day.status === InspectionDayStatus.Cancelled ? InspectionStatus.Cancelled : InspectionStatus.Scheduled);

  const details = day.detailsVersion ?? 1;
  const wasThere = isComing ? Boolean(visit?.onDaySince && day.changedAt && visit.onDaySince <= day.changedAt) : Boolean(invitation && (invitation.dayVersion ?? 0) < details);
  const isTold = said.some((event) => (event.dayVersion ?? 0) >= details);
  return { isComing, askedAt: invitation?.occurredAt, isToTell: details > 1 && canStillTell(day, now) && wasThere && !isTold };
};

/** Each buyer the day has to do with, by id. */
export const byBuyer = <T extends { buyerId: Types.ObjectId }>(rows: T[]) => {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const list = groups.get(String(row.buyerId));
    if (list) list.push(row);
    else groups.set(String(row.buyerId), [row]);
  }
  return groups;
};

