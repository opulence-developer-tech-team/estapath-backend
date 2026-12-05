import { Document, Types } from "mongoose";
import { ScheduleVersionReason } from "./enum";
import { IPlanSnapshot } from "../sale/interface";

export interface IScheduleVersion extends Document {
  _id: Types.ObjectId;
  organizationId: Types.ObjectId;
  saleId: Types.ObjectId;
  version: number;
  reason: ScheduleVersionReason;
  effectiveAt: Date;
  instalmentIds: Types.ObjectId[];
  planSnapshot: IPlanSnapshot;
  // The price and deposit this schedule adds up to, so every past price stays
  // in the history (plan change, your decision of 5 December 2026).
  priceMinor: number;
  depositMinor: number;
  changeReason?: string;
  createdBy: Types.ObjectId;
  createdAt: Date;
}
