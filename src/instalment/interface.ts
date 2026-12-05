import { Document, Types } from "mongoose";
import { InstalmentKind } from "./enum";

export interface IInstalment extends Document {
  _id: Types.ObjectId;
  organizationId: Types.ObjectId;
  saleId: Types.ObjectId;
  scheduleVersionId: Types.ObjectId;
  sequence: number;
  kind: InstalmentKind;
  dueDate: string;
  amountDueMinor: number;
  currency: string;
  createdAt: Date;
}
