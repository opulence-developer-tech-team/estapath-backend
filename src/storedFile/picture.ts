import sharp, { Metadata } from "sharp";
import { AppError } from "../utils/error";
import { ReceiptMimeType } from "./enum";
import { RECEIPT_SIGNATURES } from "./constants";

// The format sharp reads for each sniffed type: both must agree.
export const SHARP_FORMAT: Record<ReceiptMimeType, string> = {
  [ReceiptMimeType.Jpeg]: "jpeg",
  [ReceiptMimeType.Png]: "png",
  [ReceiptMimeType.Webp]: "webp",
};

interface IPictureLimits {
  minSide: number;
  maxPixels: number;
}
type PictureWords = Record<"notOne" | "unreadable" | "moving" | "tooBig" | "tooSmall", string>;

/**
 * A picture somebody uploaded, turned upright and ready to be made again, or
 * a refusal in words. The type is read from the bytes and must agree with
 * what the decoder finds; the name and the browser's type are not trusted.
 */
export const readPicture = async (bytes: Buffer, limits: IPictureLimits, words: PictureWords) => {
  const mimeType = RECEIPT_SIGNATURES.find((signature) => signature.matches(bytes))?.mimeType;
  if (!mimeType) throw new AppError(415, words.notOne);
  const options = { limitInputPixels: limits.maxPixels, failOn: "error" as const };
  let metadata: Metadata;
  try {
    metadata = await sharp(bytes, options).metadata();
  } catch {
    throw new AppError(415, words.unreadable);
  }
  if (metadata.format !== SHARP_FORMAT[mimeType]) throw new AppError(415, words.notOne);
  if (!metadata.width || !metadata.height) throw new AppError(415, words.unreadable);
  if ((metadata.pages ?? 1) > 1) throw new AppError(415, words.moving);
  if (metadata.width * metadata.height > limits.maxPixels) throw new AppError(413, words.tooBig);
  if (Math.min(metadata.width, metadata.height) < limits.minSide) throw new AppError(400, words.tooSmall);
  try {
    // Decoded once here: a file that breaks halfway is refused in words.
    const { data, info } = await sharp(bytes, options).rotate().ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    return sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } });
  } catch {
    throw new AppError(415, words.unreadable);
  }
};
