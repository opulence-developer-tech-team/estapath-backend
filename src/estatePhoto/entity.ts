import mongoose, { Schema } from "mongoose";
import { IEstatePhoto } from "./interface";
import { PhotoSize } from "./enum";
import { STORAGE_KEY } from "../storedFile/constants";
import { tenantPlugin } from "../plugins/tenant";
import { neverDeletedPlugin } from "../plugins/neverDeleted";

const variantSchema = new Schema(
  {
    size: { type: String, enum: Object.values(PhotoSize), required: true },
    storageKey: { type: String, required: true, match: STORAGE_KEY },
    mimeType: { type: String, required: true, maxlength: 40 },
    sizeBytes: { type: Number, required: true, min: 1 },
    width: { type: Number, required: true, min: 1 },
    height: { type: Number, required: true, min: 1 },
  },
  { _id: false }
);

// An estate photo (Part 1, 10 December): the sizes made from one upload,
// with every bit of metadata removed. Shown to buyers and the AI only once
// an approved property information version lists it.
const estatePhotoSchema = new Schema<IEstatePhoto>(
  {
    estateId: { type: Schema.Types.ObjectId, ref: "Estate", required: true, immutable: true },
    sha256: { type: String, required: true, match: /^[a-f0-9]{64}$/, immutable: true },
    width: { type: Number, required: true, min: 1, immutable: true },
    height: { type: Number, required: true, min: 1, immutable: true },
    preview: { type: String, maxlength: 2_000, match: /^data:image\/webp;base64,[A-Za-z0-9+/=]+$/, immutable: true },
    variants: { type: [variantSchema], required: true, immutable: true },
    uploadedBy: { type: Schema.Types.ObjectId, ref: "User", required: true, immutable: true },
  },
  { timestamps: true }
);

estatePhotoSchema.plugin(tenantPlugin);
estatePhotoSchema.plugin(neverDeletedPlugin);

estatePhotoSchema.index({ organizationId: 1, estateId: 1, createdAt: -1 });
estatePhotoSchema.index({ organizationId: 1, estateId: 1, sha256: 1 });
estatePhotoSchema.index({ "variants.storageKey": 1 }, { unique: true });

export const EstatePhoto = mongoose.model<IEstatePhoto>("EstatePhoto", estatePhotoSchema);
