import mongoose, { Schema } from "mongoose";
import { IStoredFile } from "./interface";
import { ScanStatus, StoredFilePurpose } from "./enum";
import { STORAGE_KEY, STORED_FILE_LIMITS } from "./constants";
import { tenantPlugin } from "../plugins/tenant";
import { neverDeletedPlugin } from "../plugins/neverDeleted";

// A private file's record (07 §5). Never removed: retention purges the bytes
// and sets purgedAt; the record stays.
const storedFileSchema = new Schema<IStoredFile>(
  {
    purpose: { type: String, enum: Object.values(StoredFilePurpose), required: true, immutable: true },
    storageKey: { type: String, required: true, match: STORAGE_KEY, immutable: true },
    originalName: { type: String, trim: true, maxlength: STORED_FILE_LIMITS.originalName },
    mimeType: { type: String, required: true, maxlength: 100, immutable: true },
    sizeBytes: { type: Number, required: true, min: 1, immutable: true },
    sha256: { type: String, required: true, match: /^[a-f0-9]{64}$/, immutable: true },
    uploadedBy: { type: Schema.Types.ObjectId, ref: "User", required: true, immutable: true },
    scanStatus: { type: String, enum: Object.values(ScanStatus), required: true },
    deleteAfter: { type: Date },
    purgedAt: { type: Date },
    buyerRemovedAt: { type: Date },
  },
  { timestamps: true }
);

storedFileSchema.plugin(tenantPlugin);
storedFileSchema.plugin(neverDeletedPlugin);

storedFileSchema.index({ storageKey: 1 }, { unique: true });
storedFileSchema.index({ organizationId: 1, sha256: 1 });
storedFileSchema.index({ organizationId: 1, purpose: 1, createdAt: -1 });
storedFileSchema.index({ deleteAfter: 1 });

export const StoredFile = mongoose.model<IStoredFile>("StoredFile", storedFileSchema);
