import { Document, Types } from "mongoose";
import { PhotoSize } from "./enum";

export interface IPhotoVariant {
  size: PhotoSize;
  storageKey: string;
  mimeType: string;
  sizeBytes: number;
  width: number;
  height: number;
}

// One uploaded estate photo and the sizes made from it. Never removed: an
// approved version may show it. Its caption, kind and order live in the
// property information, so they are approved with the rest.
export interface IEstatePhoto extends Document {
  _id: Types.ObjectId;
  organizationId: Types.ObjectId;
  estateId: Types.ObjectId;
  // Of the bytes as uploaded: the same photo twice is one photo.
  sha256: string;
  width: number;
  height: number;
  // A tiny blurred WebP as a data: address (photos from before 11 December have none).
  preview?: string;
  variants: IPhotoVariant[];
  uploadedBy: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

export interface IUploadPhotoQuery {
  estateId: string;
}

export interface IPhotoParams {
  id: string;
  size: PhotoSize;
}

// What the API says about a photo: never a storage key.
export interface IPublicEstatePhoto {
  id: string;
  estateId: string;
  width: number;
  height: number;
  preview?: string;
  createdAt: Date;
}
