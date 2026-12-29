import { Document, Types } from "mongoose";
import { ScanStatus, StoredFilePurpose } from "./enum";

// A private file (07 §5): the record stays even when retention purges the
// bytes (purgedAt).
export interface IStoredFile extends Document {
  _id: Types.ObjectId;
  organizationId: Types.ObjectId;
  purpose: StoredFilePurpose;
  storageKey: string;
  originalName?: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  uploadedBy: Types.ObjectId;
  scanStatus: ScanStatus;
  deleteAfter?: Date;
  purgedAt?: Date;
  // The photo went with its buyer's personal details (18 §E): out of every
  // screen at once, then erased, or kept behind the locked record.
  buyerRemovedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

export interface IUploadReceiptQuery {
  name?: string;
}

// What the API says about a receipt: never the storage key.
export interface IPublicStoredFile {
  id: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  originalName?: string;
  createdAt: Date;
}

// Payments already carrying the same receipt (the upload's warning).
export interface IReceiptDuplicate {
  // None for a payment the viewer may not open.
  paymentId?: string;
  amountMinor: number;
  currency: string;
  paidAt: Date;
}
