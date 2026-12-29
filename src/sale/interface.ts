import { ClientSession, Document, Types } from "mongoose";
import { IBuyerRef } from "../buyer/interface";
import { DepositType, InstalmentAmountRule, PlanFrequency } from "../paymentPlan/enum";
import { CancelBuyerStage, InstalmentState, SaleStatus } from "./enum";
import { LostReason } from "../buyer/enum";
import { HistoryView } from "../ledger/enum";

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
  importBatchId?: Types.ObjectId;
  importRef?: string;
  isDeleted: boolean;
  createdAt: Date;
  updatedAt: Date;
  softDelete(deletedBy: Types.ObjectId, session?: ClientSession): Promise<ISale>;
}

// ---- what the sale routes answer (P4-S2) ----

export interface IPublicSaleFigures {
  dueMinor: number;
  paidMinor: number;
  balanceMinor: number;
  creditMinor: number;
  overdueMinor: number;
  overdueCount: number;
  overdueSince?: string;
  nextDueDate?: string;
  nextDueMinor?: number;
  refundedMinor: number;
  reversedMinor: number;
  isFullyPaid: boolean;
}

export interface IPublicInstalment {
  id: string;
  sequence: number;
  isDeposit: boolean;
  dueDate: string;
  amountDueMinor: number;
  paidMinor: number;
  owedMinor: number;
  state: InstalmentState;
}

export interface IPublicSale {
  id: string;
  buyer: IBuyerRef;
  // details: "4 bed · 5 bath · terrace …" for a house or apartment.
  unit: { id: string; label: string; details?: string };
  estate: { id: string; name: string };
  priceMinor: number;
  depositMinor: number;
  currency: string;
  saleDate: string;
  plan: Omit<IPlanSnapshot, "paymentPlanId"> & { paymentPlanId?: string };
  status: SaleStatus;
  isActive: boolean;
  cancelledAt?: Date;
  cancelReason?: string;
  createdAt: Date;
  figures: IPublicSaleFigures;
  instalments: IPublicInstalment[];
}

// ---- request bodies and queries ----

export interface ITermsBody {
  name?: string;
  depositType: DepositType;
  depositMinor?: number;
  depositBasisPoints?: number;
  instalmentCount: number;
  instalmentAmountRule: InstalmentAmountRule;
  instalmentAmountMinor?: number;
  frequency?: PlanFrequency;
}

export interface ISaleTermsBody {
  paymentPlanId?: string;
  terms?: ITermsBody;
}

export interface ICreateSaleBody extends ISaleTermsBody {
  buyerId: string;
  unitId: string;
  priceMinor?: number;
  saleDate: string;
  firstDueDate: string;
  applyUnapplied?: boolean;
}

export interface IPlanChangeBody extends ISaleTermsBody {
  priceMinor: number;
  firstDueDate: string;
  reason?: string;
}

export interface ICancelSaleBody {
  reason: string;
  // Needed when this is the buyer's only active sale.
  buyerStage?: CancelBuyerStage;
  lostReason?: LostReason;
}

export interface IApplyUnappliedBody {
  expectedMinor: number;
}

// Q28: move money already paid from one instalment to another, with a reason.
export interface IReallocateBody {
  fromInstalmentId: string;
  toInstalmentId: string;
  amountMinor: number;
  reason: string;
}

export interface IListSalesQuery {
  buyerId: string;
}

export interface ISalePositionQuery {
  asOf: string;
  view: HistoryView;
}
