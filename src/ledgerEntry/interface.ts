import { Document, Types } from "mongoose";
import { LedgerEntryType } from "./enum";

// One movement of one payment's confirmed money (04 §2). Append-only.
export interface ILedgerEntry extends Document {
  _id: Types.ObjectId;
  organizationId: Types.ObjectId;
  buyerId: Types.ObjectId;
  paymentId: Types.ObjectId;
  saleId?: Types.ObjectId;
  paymentEventId?: Types.ObjectId;
  scheduleVersionId?: Types.ObjectId;
  adminReallocationId?: Types.ObjectId;
  operationId: string;
  entryType: LedgerEntryType;
  instalmentId?: Types.ObjectId;
  adjustsEntryId?: Types.ObjectId;
  amountMinor: number;
  currency: string;
  effectiveAt: Date;
  reason?: string;
  createdBy: Types.ObjectId;
  createdAt: Date;
}
