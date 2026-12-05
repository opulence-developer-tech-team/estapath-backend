import { Document, Types } from "mongoose";
import { VerificationStatus } from "./enum";

// A payment's figures, derived from its events and ledger entries.
export interface IPaymentFigures {
  verificationStatus: VerificationStatus;
  currentVerificationEventId?: Types.ObjectId;
  currentMatchEventId?: Types.ObjectId;
  currentBuyerId?: Types.ObjectId;
  currentSaleId?: Types.ObjectId;
  isMatched: boolean;
  expectedInstalmentIds: Types.ObjectId[];
  appliedMinor: number;
  creditMinor: number;
  unappliedMinor: number;
  reversedMinor: number;
  refundedMinor: number;
}

export interface IPaymentState extends IPaymentFigures, Document {
  _id: Types.ObjectId;
  organizationId: Types.ObjectId;
  paymentId: Types.ObjectId;
  lastSequence: number;
  isDuplicateFlagged: boolean;
  paidAt: Date;
  amountMinor: number;
  lastOperationId: string;
  createdAt: Date;
  updatedAt: Date;
}
