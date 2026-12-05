import { Document, Types } from "mongoose";

export interface ISaleAccountInstalment {
  instalmentId: Types.ObjectId;
  sequence: number;
  dueDate: string;
  amountDueMinor: number;
  paidMinor: number;
}

// The cached figures of a sale (07 §5): rebuildable from the ledger.
export interface ISaleFigures {
  scheduleVersionId: Types.ObjectId;
  paidMinor: number;
  balanceMinor: number;
  creditMinor: number;
  refundedMinor: number;
  reversedMinor: number;
  instalments: ISaleAccountInstalment[];
  nextDueDate?: string;
  isFullyPaid: boolean;
  isActive: boolean;
}

export interface ISaleAccount extends ISaleFigures, Document {
  _id: Types.ObjectId;
  organizationId: Types.ObjectId;
  saleId: Types.ObjectId;
  version: number;
  currency: string;
  lastOperationId: string;
  rebuiltAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}
