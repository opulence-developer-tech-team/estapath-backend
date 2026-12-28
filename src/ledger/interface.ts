import { ClientSession, Types } from "mongoose";
import { InstalmentKind } from "../instalment/enum";
import { DepositType, InstalmentAmountRule, PlanFrequency } from "../paymentPlan/enum";
import { HistoryView } from "./enum";
import { PaymentMethod, PaymentSource } from "../payment/enum";
import { CancelBuyerStage } from "../sale/enum";
import { LostReason } from "../buyer/enum";
import { ISaleAccountInstalment } from "../saleAccount/interface";
import { Permission, Role } from "../user/enum";
import { VerificationStatus } from "../paymentState/enum";
import { LedgerEntryType } from "../ledgerEntry/enum";
import { PaymentEventType } from "../paymentEvent/enum";
import { IPayment } from "../payment/interface";
import { IPaymentEvent } from "../paymentEvent/interface";

// One line of a generated schedule, before it is saved.
export interface IScheduleLine {
  sequence: number;
  kind: InstalmentKind;
  dueDate: string;
  amountDueMinor: number;
}

export interface IBuildScheduleInput {
  totalMinor: number;
  depositMinor: number;
  depositDueDate: string;
  terms: ITermsInput;
  firstDueDate: string;
  // Sequence of the first regular instalment (1 for a new sale).
  nextSequence: number;
}

// The terms a sale or plan change is made on: from a payment plan, or typed in.
export interface ITermsInput {
  name: string;
  depositType: DepositType;
  depositMinor?: number;
  depositBasisPoints?: number;
  instalmentCount: number;
  instalmentAmountRule: InstalmentAmountRule;
  instalmentAmountMinor?: number;
  frequency: PlanFrequency;
}

// Who is acting, as the routes will pass it (S2/S3).
export interface ILedgerActor {
  _id: Types.ObjectId;
  role: Role;
  permissions: Permission[];
}

export interface ICreateSaleInput {
  buyerId: string;
  unitId: string;
  priceMinor?: number;
  paymentPlanId?: string;
  terms?: ITermsInput;
  saleDate: string;
  firstDueDate: string;
  // Q23: apply the buyer's unapplied money to the new sale.
  applyUnapplied?: boolean;
  // 5b: an imported sale carries its batch and source row.
  importBatchId?: Types.ObjectId;
  importRef?: string;
}

export interface IRecordPaymentInput {
  amountMinor: number;
  paidAt: Date;
  method: PaymentMethod;
  reference?: string;
  source?: PaymentSource;
  buyerId?: string;
  saleId?: string;
  senderName?: string;
  senderBank?: string;
  senderAccountLast4?: string;
  receiptFileId?: Types.ObjectId;
  receiptHash?: string;
  // A1: the API's record route asks for the possible-duplicate check (a
  // person recording by hand); the ledger's own callers don't.
  warnDuplicate?: boolean;
  // 5b: an imported payment carries its batch and source row.
  importBatchId?: Types.ObjectId;
  importRef?: string;
  // 5c: the receipt read it was recorded from, and what else must happen
  // in the same transaction (the read decided, from pending only). Runs
  // after the payment is written; the ledger's rules are unchanged.
  aiSuggestionId?: Types.ObjectId;
  withinTransaction?: (session: ClientSession, paymentId: Types.ObjectId) => Promise<unknown>;
}

export interface IVerifyInput {
  paymentId: string;
  // The outcome the person saw, when correcting it (04 §6).
  supersedesEventId?: string;
  reason?: string;
}

export interface IMatchInput {
  paymentId: string;
  buyerId: string;
  saleId?: string;
  supersedesEventId?: string;
  reason?: string;
}

export interface IReverseInput {
  paymentId: string;
  amountMinor: number;
  reason: string;
}

export interface IRefundInput {
  paymentId: string;
  amountMinor: number;
  method: PaymentMethod;
  payoutReference: string;
  paidOutAt: Date;
  reason: string;
  // Q24: take from instalments once unapplied money and credit are used up.
  fromInstalments?: boolean;
}

export interface IPlanChangeInput {
  saleId: string;
  priceMinor: number;
  paymentPlanId?: string;
  terms?: ITermsInput;
  firstDueDate: string;
  reason: string;
}

export interface IReallocateInput {
  saleId: string;
  fromInstalmentId: string;
  toInstalmentId: string;
  amountMinor: number;
  reason: string;
}

export interface IApplyUnappliedInput {
  saleId: string;
  // The amount the person saw; refused if the money changed meanwhile.
  expectedMinor?: number;
}

export interface ICancelSaleInput {
  saleId: string;
  reason: string;
  // Where the buyer goes when this was their only active sale (required then).
  buyerStage?: CancelBuyerStage;
  lostReason?: LostReason;
}

// A sale's position on a date, in one of the two views (04 §2, example 8).
export interface ISalePosition {
  saleId: string;
  asOf: string;
  view: HistoryView;
  scheduleVersionId: string;
  instalments: (ISaleAccountInstalment & { owedMinor: number; isOverdue: boolean })[];
  dueMinor: number;
  paidMinor: number;
  balanceMinor: number;
  creditMinor: number;
  overdueMinor: number;
  overdueSince?: string;
  nextDueDate?: string;
  reversedMinor: number;
  refundedMinor: number;
  isFullyPaid: boolean;
}

export interface IPaymentPosition {
  paymentId: string;
  amountMinor: number;
  paidAt: Date;
  verificationStatus: VerificationStatus;
  confirmedMinor: number;
  appliedMinor: number;
  creditMinor: number;
  unappliedMinor: number;
  reversedMinor: number;
  refundedMinor: number;
}

export interface IStatementLine {
  entryId: string;
  paymentId: string;
  saleId?: string;
  entryType: LedgerEntryType;
  amountMinor: number;
  effectiveAt: Date;
  createdAt: Date;
}

// A buyer's statement on a date: their sales, their payments and every
// ledger line about them (04 example 9).
export interface IBuyerStatement {
  buyerId: string;
  asOf: string;
  view: HistoryView;
  receivedMinor: number;
  appliedMinor: number;
  creditMinor: number;
  unappliedMinor: number;
  reversedMinor: number;
  refundedMinor: number;
  sales: ISalePosition[];
  payments: IPaymentPosition[];
  lines: IStatementLine[];
}

// The statement, and the records it was worked out from.
export interface IStatementRecords {
  statement: IBuyerStatement;
  payments: IPayment[];
  events: IPaymentEvent[];
}

// The fields of a ledger entry the arithmetic reads (a saved entry, or one
// about to be inserted).
export interface ILedgerRow {
  _id: Types.ObjectId;
  buyerId: Types.ObjectId;
  paymentId: Types.ObjectId;
  saleId?: Types.ObjectId;
  entryType: LedgerEntryType;
  instalmentId?: Types.ObjectId;
  adjustsEntryId?: Types.ObjectId;
  amountMinor: number;
  effectiveAt: Date;
  createdAt: Date;
}

// The schedule rows the arithmetic reads.
export interface IScheduleRow {
  _id: Types.ObjectId;
  sequence: number;
  dueDate: string;
  amountDueMinor: number;
}

// The events the arithmetic reads.
export interface IEventRow {
  _id: Types.ObjectId;
  sequence: number;
  type: PaymentEventType;
  supersedesEventId?: Types.ObjectId;
  buyerId?: Types.ObjectId;
  saleId?: Types.ObjectId;
  expectedInstalmentIds?: Types.ObjectId[];
  effectiveAt: Date;
  createdAt: Date;
}
