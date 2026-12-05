import { Document, Types } from "mongoose";
import { PaymentActorType, PaymentEventType } from "./enum";
import { PaymentMethod } from "../payment/enum";

export interface IRefundDetails {
  method: PaymentMethod;
  payoutReference: string;
  paidOutAt: Date;
}

// What people decided about a payment (07 §5). Append-only.
export interface IPaymentEvent extends Document {
  _id: Types.ObjectId;
  organizationId: Types.ObjectId;
  paymentId: Types.ObjectId;
  sequence: number;
  type: PaymentEventType;
  chainKey?: string;
  supersedesEventId?: Types.ObjectId;
  buyerId?: Types.ObjectId;
  saleId?: Types.ObjectId;
  expectedInstalmentIds: Types.ObjectId[];
  amountMinor?: number;
  currency?: string;
  refund?: IRefundDetails;
  effectiveAt: Date;
  reason?: string;
  actorType: PaymentActorType;
  actorUserId?: Types.ObjectId;
  createdAt: Date;
}
