import { ClientSession, Document, Types } from "mongoose";
import { DepositType, InstalmentAmountRule, PlanFrequency } from "./enum";

export interface IPaymentPlan extends Document {
  _id: Types.ObjectId;
  organizationId: Types.ObjectId;
  estateId: Types.ObjectId;
  name: string;
  depositType: DepositType;
  // Set when the deposit is fixed.
  depositMinor?: number;
  // Set when the deposit is a percentage: 0–10000 (100.00%).
  depositBasisPoints?: number;
  // 0 means paid in full with the deposit.
  instalmentCount: number;
  instalmentAmountRule: InstalmentAmountRule;
  // Set when each instalment is a fixed amount.
  instalmentAmountMinor?: number;
  frequency: PlanFrequency;
  currency: string;
  isActive: boolean;
  createdBy: Types.ObjectId;
  isDeleted: boolean;
  deletedAt?: Date;
  deletedBy?: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
  softDelete(deletedBy: Types.ObjectId, session?: ClientSession): Promise<IPaymentPlan>;
}

export interface IPaymentPlanInput {
  name: string;
  depositType: DepositType;
  depositMinor?: number;
  depositBasisPoints?: number;
  instalmentCount: number;
  instalmentAmountRule: InstalmentAmountRule;
  instalmentAmountMinor?: number;
  frequency: PlanFrequency;
}

export interface ICreatePaymentPlanInput extends IPaymentPlanInput {
  estateId: string;
}

export interface IListPaymentPlansQuery {
  estateId: string;
}

export interface IPaymentPlanActiveInput {
  isActive: boolean;
}

export interface IPublicPaymentPlan {
  id: string;
  estateId: string;
  name: string;
  depositType: DepositType;
  depositMinor?: number;
  depositBasisPoints?: number;
  instalmentCount: number;
  instalmentAmountRule: InstalmentAmountRule;
  instalmentAmountMinor?: number;
  frequency: PlanFrequency;
  currency: string;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}
