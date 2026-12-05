import { Document, Types } from "mongoose";
import { PaymentMethod, PaymentSource } from "./enum";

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
  createdAt: Date;
}
