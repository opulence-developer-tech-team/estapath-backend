import { Document, Types } from "mongoose";

export interface IIdempotencyRecord extends Document {
  _id: Types.ObjectId;
  organizationId: Types.ObjectId;
  userId: Types.ObjectId;
  key: string;
  route: string;
  requestHash: string;
  // Set once the request has been answered with success; until then it is
  // in progress.
  responseStatus?: number;
  responseBody?: string;
  createdAt: Date;
  updatedAt: Date;
}
