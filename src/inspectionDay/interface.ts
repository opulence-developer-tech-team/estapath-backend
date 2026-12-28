import { Document, Types } from "mongoose";
import { InspectionStatus } from "../inspection/enum";
import { IBuyer } from "../buyer/interface";
import { IInspection } from "../inspection/interface";
import { AddResult, EarlierVisit, InspectionDayStatus } from "./enum";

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
  // Its time has passed, and nobody closed it.
  stillToClose: boolean;
  version: number;
}

export interface IPublicDayBuyer {
  inspectionId: string;
  buyer: { id: string; name: string; phoneE164?: string; optedOut: boolean };
  assignedTo?: string;
  status: InspectionStatus;
  isOnDay: boolean;
  guests: number;
  arrivedUnbooked: boolean;
}

export interface IPublicDayPage {
  day: IPublicInspectionDay;
  can: IDayRights;
  buyers: IPublicDayBuyer[];
}

export type DayVisit = Pick<IInspection, "_id" | "buyerId" | "estateId" | "status" | "scheduledAt" | "inspectionDayId" | "isOnDay" | "guests" | "arrivedUnbooked" | "handledByUserId" | "createdAt">;
export type DayBuyer = Pick<IBuyer, "_id" | "name" | "phoneE164" | "optedOut" | "assignedUserId">;
