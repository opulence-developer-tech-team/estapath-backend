import crypto from "crypto";
import sharp, { Metadata } from "sharp";
import { Types } from "mongoose";
import { EstatePhoto } from "./entity";
import { IEstatePhoto, IPhotoVariant, IPublicEstatePhoto } from "./interface";
import { PhotoSize } from "./enum";
import { PHOTO_LIMITS, PHOTO_VARIANTS, PHOTO_PREVIEW } from "./constants";
import { SHARP_FORMAT } from "../storedFile/picture";
import { storedFileService } from "../storedFile/service";
import { StoredFilePurpose } from "../storedFile/enum";
import { storageUtil } from "../utils/storage";
import { requestContext } from "../utils/requestContext";
import { AppError } from "../utils/error";
import { PropertyInfoVersion } from "../propertyInfo/entity";
import { PropertyInfoStatus } from "../propertyInfo/enum";

const NOT_A_PHOTO = "A photo must be a JPEG, PNG or WebP image.";
const UNREADABLE = "This photo couldn't be read. Try saving it again as a JPEG.";
const PHOTO_NOT_FOUND = "Photo not found.";

/**
 * Estate photos (Part 1, 10 December). The type is read from the bytes and
 * must agree with what the image decoder finds; the name and the browser's
 * Content-Type are not trusted. Every size is re-encoded from the pixels
 * (turned upright first), so nothing of the original file's metadata, GPS
 * position included, is ever stored or served.
 */
class EstatePhotoService {
  // The sizes of one upload, or a 415 in words.
  public async makeVariants(bytes: Buffer) {
    const mimeType = storedFileService.sniffReceipt(bytes);
    if (!mimeType) throw new AppError(415, NOT_A_PHOTO);
    const options = { limitInputPixels: PHOTO_LIMITS.maxPixels, failOn: "error" as const };
    let metadata: Metadata;
    try {
      metadata = await sharp(bytes, options).metadata();
    } catch {
      throw new AppError(415, UNREADABLE);
    }
    // A file whose first bytes say one type and whose body is another.
    if (metadata.format !== SHARP_FORMAT[mimeType]) throw new AppError(415, NOT_A_PHOTO);
    if (!metadata.width || !metadata.height) throw new AppError(415, UNREADABLE);
    if ((metadata.pages ?? 1) > 1) throw new AppError(415, "Moving images can't be used. Choose a still photo.");
    if (metadata.width * metadata.height > PHOTO_LIMITS.maxPixels) throw new AppError(413, "This photo has too many pixels. Choose a smaller one.");
    const upright = (metadata.orientation ?? 1) >= 5 ? { width: metadata.height, height: metadata.width } : { width: metadata.width, height: metadata.height };
    if (Math.min(upright.width, upright.height) < PHOTO_LIMITS.minSide) {
      throw new AppError(400, `This photo is too small to show well (at least ${PHOTO_LIMITS.minSide} pixels on each side).`);
    }

    try {
      const variants = await Promise.all(
        PHOTO_VARIANTS.map(async (variant) => {
          const pipeline = sharp(bytes, options)
            .rotate()
            .resize({ width: variant.width, height: variant.height, fit: variant.fit, withoutEnlargement: variant.fit === "inside" })
            .flatten({ background: "#ffffff" });
          const encoded = variant.size === PhotoSize.Share ? pipeline.jpeg({ quality: variant.quality, mozjpeg: true }) : pipeline.webp({ quality: variant.quality });
          const { data, info } = await encoded.toBuffer({ resolveWithObject: true });
          return { size: variant.size, mimeType: variant.mimeType, bytes: data, width: info.width, height: info.height };
        })
      );
      // The preview: the same upright, metadata-free picture, 16 pixels wide.
      const tiny = await sharp(bytes, options)
        .rotate()
        .resize({ width: PHOTO_PREVIEW.width, height: PHOTO_PREVIEW.width, fit: "inside" })
        .flatten({ background: "#ffffff" })
        .webp({ quality: PHOTO_PREVIEW.quality })
        .toBuffer();
      const preview = tiny.length <= PHOTO_PREVIEW.maxBytes ? `data:image/webp;base64,${tiny.toString("base64")}` : undefined;
      return { sha256: crypto.createHash("sha256").update(bytes).digest("hex"), ...upright, preview, variants };
    } catch {
      throw new AppError(415, UNREADABLE);
    }
  }

  public async countForEstate(estateId: Types.ObjectId) {
    return EstatePhoto.countDocuments({ estateId });
  }

  public async findSame(estateId: Types.ObjectId, sha256: string) {
    return EstatePhoto.findOne({ estateId, sha256 }).lean<IEstatePhoto>();
  }

  // The sizes are written first: a record never points at a missing file.
  public async save(estateId: Types.ObjectId, uploadedBy: Types.ObjectId, made: Awaited<ReturnType<EstatePhotoService["makeVariants"]>>) {
    const organizationId = requestContext.getOrganizationId();
    const stored: IPhotoVariant[] = [];
    try {
      for (const variant of made.variants) {
        const storageKey = `org/${String(organizationId)}/${StoredFilePurpose.EstatePhoto}/${crypto.randomUUID()}`;
        await storageUtil.put(storageKey, variant.bytes);
        stored.push({ size: variant.size, storageKey, mimeType: variant.mimeType, sizeBytes: variant.bytes.length, width: variant.width, height: variant.height });
      }
      return await EstatePhoto.create({ estateId, sha256: made.sha256, width: made.width, height: made.height, preview: made.preview, variants: stored, uploadedBy });
    } catch (error) {
      for (const variant of stored) await storageUtil.remove(variant.storageKey);
      throw error;
    }
  }

  public async findById(id: Types.ObjectId | string) {
    return EstatePhoto.findById(id).lean<IEstatePhoto>();
  }

  // The estate's own photos among these ids (a draft may list only those).
  public async countOwn(estateId: Types.ObjectId, ids: string[]) {
    return EstatePhoto.countDocuments({ _id: { $in: ids }, estateId });
  }

  // Owner/Admins see every photo of their organisation; sales reps only
  // photos that an approved version lists (reps see approved information only).
  public async readable(photoId: string, ownerAdmin: boolean) {
    const photo = await this.findById(photoId);
    if (!photo) throw new AppError(404, PHOTO_NOT_FOUND);
    if (!ownerAdmin) {
      const approved = await PropertyInfoVersion.exists({ estateId: photo.estateId, status: PropertyInfoStatus.Approved, "content.photos.photoId": photo._id });
      if (!approved) throw new AppError(404, PHOTO_NOT_FOUND);
    }
    return photo;
  }

  public async bytesOf(photo: Pick<IEstatePhoto, "variants">, size: PhotoSize) {
    const variant = photo.variants.find((entry) => entry.size === size);
    const bytes = variant ? await storageUtil.get(variant.storageKey) : null;
    if (!variant || !bytes) throw new AppError(404, PHOTO_NOT_FOUND);
    return { variant, bytes };
  }

  public toPublic(photo: Pick<IEstatePhoto, "_id" | "estateId" | "width" | "height" | "preview" | "createdAt">): IPublicEstatePhoto {
    return { id: String(photo._id), estateId: String(photo.estateId), width: photo.width, height: photo.height, preview: photo.preview, createdAt: photo.createdAt };
  }
}

export const estatePhotoService = new EstatePhotoService();
