import { Document, Types } from "mongoose";
import { RemovalBlock, RemovalStep } from "./enum";

// What is kept of a buyer who paid, locked (18 §E1).
export interface IIdentityRecord {
  name?: string;
  phoneE164?: string;
  senderNames?: string[];
  receiptFileIds?: Types.ObjectId[];
}

// One for each buyer whose details were removed. It holds ids and dates only,
// apart from the locked record.
export interface IBuyerRemoval extends Document {
  _id: Types.ObjectId;
  organizationId: Types.ObjectId;
  buyerId: Types.ObjectId;
  requestedBy: Types.ObjectId;
  requestedAt: Date;
  hadMoneyConfirmed: boolean;
  step: RemovalStep;
  // When the worker may take it: now for a new one, five minutes on while it
  // is being worked on, a later day when a shared file must wait. None: done.
  dueAt?: Date;
  finishedAt?: Date;
  listedAt?: Date;
  // The imports they were in, with other buyers: their files go later.
  importIds: Types.ObjectId[];
  // The latest day a file shared with other buyers is erased.
  sharedUntil?: Date;
  locked?: IIdentityRecord;
  eraseAt?: Date;
  erasedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

export interface IRemovalBlocker {
  block: RemovalBlock;
  message: string;
  // What to open to settle it.
  saleId?: string;
  paymentId?: string;
  inspectionId?: string;
  inspectionDayId?: string;
  importId?: string;
  chatImportId?: string;
}

export interface IRemovalPreview {
  buyer: { id: string; name: string };
  // Sent back with the removal, so it is refused if the buyer changed since.
  version: string;
  blockers: IRemovalBlocker[];
  // Money was confirmed: a locked record is kept until this day.
  keepUntil?: Date;
  // Paid on a sale that was cancelled and not refunded: a reminder, not a refusal.
  cancelledPaidMinor: number;
  currency: string;
  // Notes about a whole group day that hold the buyer's name.
  dayNotes: { inspectionDayId: string; startsAt: Date; note: string }[];
}

export interface IRemoveBuyerInput {
  name: string;
  version: Date;
}

// One removal on the list outside the database: ids and a date, never a name.
export interface IListedRemoval {
  organizationId: string;
  buyerId: string;
  requestedBy: string;
  requestedAt: string;
}

// Settings, "Removed buyers": no name in any of these but a hidden buyer's.
export interface IListRemovalsQuery {
  limit: number;
  cursor?: string;
  buyerId?: string;
}

export interface IPublicRemoval {
  id: string;
  buyerId: string;
  requestedAt: Date;
  requestedBy?: string;
  plots: string[];
  finishedAt?: Date;
  // Not finished: a file shared with other buyers is erased on this day.
  sharedUntil?: Date;
  lockedUntil?: Date;
  erasedAt?: Date;
}

export interface IHiddenBuyer {
  id: string;
  name: string;
  hiddenAt: Date;
}

export interface IOpenedRecord {
  name?: string;
  phoneE164?: string;
  senderNames: string[];
  photoIds: string[];
  keptUntil: Date;
  // Its photos can be opened until then.
  openUntil: Date;
}
