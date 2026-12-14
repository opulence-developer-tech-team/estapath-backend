import { Document, Types } from "mongoose";

export interface IPublicIdempotencyRecord extends Document {
  _id: Types.ObjectId;
  // A keyed hash of what the request is about (the email signing up),
  // never the value itself.
  scopeHash: string;
  key: string;
  route: string;
  // A keyed hash of the request (it holds a password).
  requestHash: string;
  // Set once the request has been answered with success.
  responseStatus?: number;
  responseBody?: string;
  createdAt: Date;
  updatedAt: Date;
}
