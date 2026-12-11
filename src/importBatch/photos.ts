import sharp from "sharp";
import { storedFileService } from "../storedFile/service";
import { AppError } from "../utils/error";

// A ledger page as stored and sent to the model (09 §4 step 1): the type
// read from the bytes, turned upright, metadata (location, camera) removed,
// at most 2,000 px on its long edge, re-encoded as JPEG.
const LONG_EDGE = 2000;
const QUALITY = 85;
// A crop shown beside a row: the line's band with a little of the lines
// above and below, at phone width.
const CROP_WIDTH = 900;
const CROP_MARGIN = 0.02;

class ImportPhotos {
  public async prepare(bytes: Buffer): Promise<Buffer> {
    if (!storedFileService.sniffReceipt(bytes)) throw new AppError(415, "A ledger page must be a photo (JPEG, PNG or WebP).");
    try {
      return await sharp(bytes, { limitInputPixels: 60_000_000 })
        .rotate()
        .resize({ width: LONG_EDGE, height: LONG_EDGE, fit: "inside", withoutEnlargement: true })
        .jpeg({ quality: QUALITY, mozjpeg: true })
        .toBuffer();
    } catch {
      throw new AppError(415, "This photo couldn't be read. Take it again or upload another.");
    }
  }

  public async crop(page: Buffer, top: number, bottom: number): Promise<Buffer> {
    const { width = 0, height = 0 } = await sharp(page).metadata();
    const from = Math.max(0, Math.floor((top - CROP_MARGIN) * height));
    const to = Math.min(height, Math.ceil((bottom + CROP_MARGIN) * height));
    if (!width || to - from < 2) throw new AppError(404, "This line has no crop.");
    return sharp(page)
      .extract({ left: 0, top: from, width, height: to - from })
      .resize({ width: Math.min(CROP_WIDTH, width) })
      .jpeg({ quality: 80 })
      .toBuffer();
  }
}

export const importPhotos = new ImportPhotos();
