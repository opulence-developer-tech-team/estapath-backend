import { ClientSession, Document, Types } from "mongoose";
import { DepositType, InstalmentAmountRule, PlanFrequency } from "../paymentPlan/enum";

// The terms a schedule was generated from: a payment plan's, or custom terms
// typed in for this sale. Kept on the sale and on each schedule version, so
// changing the plan later never changes the sale.
export interface IPlanSnapshot {
  paymentPlanId?: Types.ObjectId;
  name: string;
  depositType: DepositType;
  depositMinor?: number;
  depositBasisPoints?: number;
  instalmentCount: number;
  instalmentAmountRule: InstalmentAmountRule;
  instalmentAmountMinor?: number;
  frequency: PlanFrequency;
  firstDueDate: string;
}

export interface ISale extends Document {
  _id: Types.ObjectId;
  organizationId: Types.ObjectId;
  buyerId: Types.ObjectId;
  unitId: Types.ObjectId;
  estateId: Types.ObjectId;
  assignedUserId?: Types.ObjectId;
  priceMinor: number;
  depositMinor: number;
  currency: string;
  planSnapshot: IPlanSnapshot;
  saleDate: string;
  currentScheduleVersionId: Types.ObjectId;
  isActive: boolean;
  cancelledAt?: Date;
  cancelledBy?: Types.ObjectId;
  cancelReason?: string;
  createdBy: Types.ObjectId;
  isDeleted: boolean;
  createdAt: Date;
  updatedAt: Date;
  softDelete(deletedBy: Types.ObjectId, session?: ClientSession): Promise<ISale>;
}
