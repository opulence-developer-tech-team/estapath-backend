import { Document, Types } from "mongoose";

// The sender's personal details, kept apart from the immutable payment so a
// deletion request can anonymise them (Q48).
export interface IPaymentParty extends Document {
  _id: Types.ObjectId;
  organizationId: Types.ObjectId;
  paymentId: Types.ObjectId;
  senderName?: string;
  senderBank?: string;
  senderAccountLast4?: string;
  anonymisedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}
