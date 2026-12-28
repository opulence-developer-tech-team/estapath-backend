import { Document, Types } from "mongoose";
import { InspectionStatus } from "../inspection/enum";
import { IBuyer } from "../buyer/interface";
import { IInspection } from "../inspection/interface";
import { BuyerSource, ContactStop } from "../buyer/enum";
import { IPaperMessage } from "../issuedReceipt/interface";
import { IConversationMessage, ISystemEvent } from "../timeline/interface";
import { AddResult, DayMark, EarlierVisit, GateFound, InspectionDayStatus } from "./enum";

// One person's turn with the gate list (17 §B3). Kept after it ends: a mark
// that arrives late is judged by who held it when it was tapped (§B4).
export interface IGate {
  userId: Types.ObjectId;
  from: Date;
  endsAt: Date;
}

export interface IInspectionDay extends Document {
  _id: Types.ObjectId;
  organizationId: Types.ObjectId;
  estateId: Types.ObjectId;
  startsAt: Date;
  timezone: string;
  meetingPoint: string;
  inChargeUserId: Types.ObjectId;
  seats?: number;
  // Buyers on the day and those with them. Changed only beside the bookings
  // it counts, in the same transaction.
  seatsTaken: number;
  note?: string;
  status: InspectionDayStatus;
  cancelReason?: string;
  gates: IGate[];
  closedAt?: Date;
  // When the date, the time or the meeting point last changed, or the day was
  // cancelled: who must be told is worked out from it (§B5).
  changedAt?: Date;
  // The version that change made: a buyer told an older one must be told again.
  detailsVersion: number;
  // One more for each change of the day itself, never for a booking.
  version: number;
  createdBy: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

export interface IInspectionDayFields {
  startsAt: Date;
  meetingPoint: string;
  inChargeUserId: string;
  seats?: number | null;
  note?: string;
}

export interface IMakeDayInput extends IInspectionDayFields {
  estateId: string;
}

export interface IChangeDayInput extends IInspectionDayFields {
  // The version on the person's screen.
  version: number;
}

export interface IListDaysQuery {
  estateId?: string;
}

export interface IAddBuyer {
  buyerId: string;
  guests: number;
  // What to do with a visit they already have there that week.
  earlierVisit?: EarlierVisit;
}

export interface IAddBuyersInput {
  buyers: IAddBuyer[];
}

export interface IDayBuyerParams {
  id: string;
  buyerId: string;
}

export interface IGuestsInput {
  guests: number;
}

export interface ITakeOffInput {
  reason?: string;
}

export interface ICancelDayInput {
  reason: string;
}

export interface IMarkInput {
  buyerId: string;
  mark: DayMark;
  // The status on the person's screen: nothing is overwritten in silence.
  seen: InspectionStatus;
  // How long ago it was tapped, by the phone's own clock at both ends; the
  // phone never sends a time (correction 10).
  tappedAgoMs: number;
}

export interface IUndoInput {
  seen: InspectionStatus;
}

export interface IFindArrivalInput {
  phone: string;
}

export interface IArriveInput {
  guests: number;
  // Somebody Estapath knows, found by their number…
  buyerId?: string;
  // …or somebody new.
  phone?: string;
  name?: string;
  source?: BuyerSource;
  assignedUserId?: string | null;
}

export interface ICloseDayInput {
  // Mark those who aren't marked as "Didn't come"; otherwise they are left.
  markRest: boolean;
}

export interface IGateInput {
  // Who can mark everyone; nobody turns it off.
  userId: string | null;
}

export interface IFoundAtGate {
  found: GateFound;
  buyer?: { id: string; name: string };
  assignedTo?: string;
}

export interface IAddedBuyer {
  buyerId: string;
  result: AddResult;
  // The visit they already have, to choose about.
  visitAt?: Date;
}

export interface IDayRights {
  canChange: boolean;
  canClose: boolean;
  canMarkAll: boolean;
  canReopen: boolean;
}

export interface IPublicInspectionDay {
  id: string;
  estate: { id: string; name: string };
  startsAt: Date;
  timezone: string;
  meetingPoint: string;
  inCharge: { id: string; name: string };
  seats?: number;
  seatsTaken: number;
  note?: string;
  status: InspectionDayStatus;
  cancelReason?: string;
  closedAt?: Date;
  // The date, the time or the meeting point changed, or it was cancelled,
  // and it is still to come.
  changedAt?: Date;
  // Its time has passed, and nobody closed it.
  stillToClose: boolean;
  // Its date has come, and it is open: people can be marked.
  isMarking: boolean;
  version: number;
}

export interface IPublicDayBuyer {
  inspectionId: string;
  // Another rep's buyer has only the last 3 digits of the number (§B3).
  buyer: { id: string; name: string; phoneE164?: string; phoneEnd?: string; optedOut?: boolean };
  isOwn: boolean;
  assignedTo?: string;
  status: InspectionStatus;
  isOnDay: boolean;
  guests: number;
  arrivedUnbooked: boolean;
  mark?: { at: Date; by?: string };
  // How it went has been written down.
  isWrittenDown: boolean;
  // Came, and nobody was asked how it went yet.
  needsOutcome: boolean;
}

// Asked, and not on the list (§B2). Only this person's own buyers.
export interface IPublicAsked {
  buyer: { id: string; name: string };
  assignedTo?: string;
  askedAt: Date;
}

// Coming or Asked when the day last changed, and not told yet (§B5).
export interface IPublicToTell {
  buyer: { id: string; name: string };
  assignedTo?: string;
  isComing: boolean;
  // Why they can't be messaged: a person decides what to do.
  stop?: ContactStop;
}

export interface IPublicDayMessage {
  // Sent back with the message: what the buyer was told.
  dayVersion: number;
  // They stay on the "to be told" list until somebody has told them.
  isToTell: boolean;
  message: IPaperMessage;
}

export interface IToldInput {
  // The version on the person's screen.
  version: number;
}

export interface IDayFigures {
  bookedBefore: number;
  arrivedUnbooked: number;
  came: number;
  // Buyers who came, and those with them.
  peopleWhoCame: number;
  didNotCome: number;
  notMarked: number;
  cancelled: number;
  boughtSince: number;
  withoutOutcome: number;
}

export interface IPublicDayPage {
  day: IPublicInspectionDay;
  can: IDayRights;
  buyers: IPublicDayBuyer[];
  asked: IPublicAsked[];
  toTell: IPublicToTell[];
  figures: IDayFigures;
  othersNotMarked: number;
  // Who can mark everyone, for an Owner/Admin.
  gate?: { id: string; name: string };
}

export type DayVisit = Pick<IInspection, "_id" | "buyerId" | "estateId" | "status" | "scheduledAt" | "inspectionDayId" | "isOnDay" | "guests" | "arrivedUnbooked" | "handledByUserId" | "createdAt" | "mark" | "outcome" | "onDaySince" | "statusChangedAt">;
export type DayBuyer = Pick<IBuyer, "_id" | "name" | "phoneE164" | "optedOut" | "assignedUserId">;

// One thing said to a buyer about a day, that wasn't taken back.
export type DaySaid = Pick<IConversationMessage, "_id" | "buyerId" | "occurredAt" | "dayVersion"> & Partial<Pick<IConversationMessage, "purpose">> & Partial<Pick<ISystemEvent, "eventType">>;

export interface DayStanding {
  isComing: boolean;
  askedAt?: Date;
  isToTell: boolean;
}
