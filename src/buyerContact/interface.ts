import { Document, Types } from "mongoose";
import { ContactChannel, ContactSource } from "./enum";

export interface IBuyerContact extends Document {
  _id: Types.ObjectId;
  organizationId: Types.ObjectId;
  buyerId: Types.ObjectId;
  channel: ContactChannel;
  address: string;
  isPreferred: boolean;
  optedOut: boolean;
  optedOutAt?: Date;
  verified: boolean;
  source: ContactSource;
  // False once the buyer is deleted, so the address can belong to a new buyer.
  active: boolean;
  createdAt: Date;
  updatedAt: Date;
}
