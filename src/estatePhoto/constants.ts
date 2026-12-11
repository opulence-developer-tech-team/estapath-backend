import { PhotoSize } from "./enum";
import { ReceiptMimeType } from "../storedFile/enum";

export const PHOTO_LIMITS = {
  // Uploads kept per estate, whether or not a version shows them.
  uploadsPerEstate: 60,
  // A photo too small to show well is refused.
  minSide: 200,
  // Larger images are refused before they are decoded (40 megapixels).
  maxPixels: 40_000_000,
} as const;

// How each size is made. Everything is re-encoded from the pixels, so no
// metadata (EXIF and its GPS position, XMP, IPTC, comments) survives.
export const PHOTO_VARIANTS: { size: PhotoSize; width: number; height: number; fit: "inside" | "cover"; mimeType: ReceiptMimeType; quality: number }[] = [
  { size: PhotoSize.Phone, width: 800, height: 800, fit: "inside", mimeType: ReceiptMimeType.Webp, quality: 72 },
  { size: PhotoSize.Full, width: 1920, height: 1920, fit: "inside", mimeType: ReceiptMimeType.Webp, quality: 80 },
  // WhatsApp, Facebook and X read JPEG previews; 1200x630 is their size.
  { size: PhotoSize.Share, width: 1200, height: 630, fit: "cover", mimeType: ReceiptMimeType.Jpeg, quality: 80 },
];

// The blurred preview shown at once while a photo loads (Part B, 11
// December): a few hundred bytes, kept on the photo's record and sent with it.
export const PHOTO_PREVIEW = { width: 16, quality: 40, maxBytes: 1_000 } as const;

// The format sharp reads for each sniffed type: both must agree.
export const SHARP_FORMAT: Record<ReceiptMimeType, string> = {
  [ReceiptMimeType.Jpeg]: "jpeg",
  [ReceiptMimeType.Png]: "png",
  [ReceiptMimeType.Webp]: "webp",
};
