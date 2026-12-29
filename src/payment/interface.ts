import { Document, Types } from "mongoose";
import { IBuyerRef } from "../buyer/interface";
import { PaymentList, PaymentMethod, PaymentSource, PaymentStatus } from "./enum";
import { VerificationStatus } from "../paymentState/enum";
import { PaymentEventType } from "../paymentEvent/enum";
import { IReceiptToTell } from "../issuedReceipt/interface";
import { IPublicStoredFile } from "../storedFile/interface";

// Money someone says they sent (07 §5). Written once, never changed: its
// status, buyer and sale come from its events.
export interface IPayment extends Document {
  _id: Types.ObjectId;
  organizationId: Types.ObjectId;
  amountMinor: number;
  currency: string;
  paidAt: Date;
  method: PaymentMethod;
  reference?: string;
  source: PaymentSource;
  receiptFileId?: Types.ObjectId;
  receiptHash?: string;
  initialBuyerId?: Types.ObjectId;
  initialSaleId?: Types.ObjectId;
  possibleDuplicateOfIds: Types.ObjectId[];
  aiSuggestionId?: Types.ObjectId;
  importRowId?: Types.ObjectId;
  createdBy: Types.ObjectId;
  importBatchId?: Types.ObjectId;
  importRef?: string;
  createdAt: Date;
}

// ---- the routes (P4-S3) ----------------------------------------------------

export interface IRecordPaymentBody {
  amountMinor: number;
  // A calendar date in the organisation's time zone.
  paidAt: string;
  method: PaymentMethod;
  reference?: string;
  buyerId?: string;
  saleId?: string;
  senderName?: string;
  senderBank?: string;
  senderAccountLast4?: string;
  receiptFileId?: string;
  // 5c: recorded from this receipt read (11 §4).
  receiptSuggestionId?: string;
  confirmDuplicate?: boolean;
}

export interface IVerifyBody {
  supersedesEventId?: string;
  reason?: string;
}

export interface IMatchBody {
  buyerId: string;
  saleId?: string;
  supersedesEventId?: string;
  reason?: string;
}

export interface IReverseBody {
  amountMinor: number;
  reason: string;
}

export interface IRefundBody {
  amountMinor: number;
  method: PaymentMethod;
  payoutReference: string;
  paidOutAt: string;
  reason: string;
  fromInstalments: boolean;
}

export interface IListPaymentsQuery {
  list?: PaymentList;
}

export interface IPublicPaymentDuplicate {
  // No id or reference for a payment the viewer may not open.
  id?: string;
  amountMinor: number;
  paidAt: Date;
  reference?: string;
}

export interface IPublicPaymentEvent {
  id: string;
  type: PaymentEventType;
  createdAt: Date;
  effectiveAt: Date;
  supersedesEventId?: string;
  reason?: string;
  actorName?: string;
  buyer?: IBuyerRef;
  sale?: { id: string; unitLabel: string };
  // Matched to a buyer this person may not open: said, never named.
  isAnotherBuyer?: boolean;
  amountMinor?: number;
  refund?: { method: PaymentMethod; payoutReference: string; paidOutAt: Date };
}

// A payment as the screens show it.
export interface IPublicPayment {
  id: string;
  amountMinor: number;
  currency: string;
  paidAt: Date;
  method: PaymentMethod;
  reference?: string;
  source: PaymentSource;
  // IMP-0001 when the payment came from an import.
  importCode?: string;
  createdAt: Date;
  recordedBy: { id: string; name: string };
  sender: { name?: string; bank?: string; accountLast4?: string; isAnonymised: boolean };
  verificationStatus: VerificationStatus;
  status: PaymentStatus;
  currentVerificationEventId?: string;
  currentMatchEventId?: string;
  isMatched: boolean;
  buyer?: IBuyerRef;
  sale?: { id: string; unitLabel: string; isActive: boolean };
  appliedMinor: number;
  creditMinor: number;
  unappliedMinor: number;
  reversedMinor: number;
  refundedMinor: number;
  // What can still go back out (confirmed payments only): from unapplied
  // money and credit, and in all (with instalments, Q24).
  refundableMinor: number;
  remainingMinor: number;
  receipt?: IPublicStoredFile;
  possibleDuplicates: IPublicPaymentDuplicate[];
}

export interface IPaymentDetail {
  payment: IPublicPayment;
  events: IPublicPaymentEvent[];
  // Receipts for it that a buyer holds and that are no longer true (17 §A2).
  receiptsToTell: IReceiptToTell[];
}
