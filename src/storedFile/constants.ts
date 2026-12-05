import { ReceiptMimeType } from "./enum";

// Magic bytes of each receipt type.
export const RECEIPT_SIGNATURES: { mimeType: ReceiptMimeType; matches: (bytes: Buffer) => boolean }[] = [
  { mimeType: ReceiptMimeType.Jpeg, matches: (bytes) => bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff },
  {
    mimeType: ReceiptMimeType.Png,
    matches: (bytes) => bytes.length > 8 && bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  },
  {
    mimeType: ReceiptMimeType.Webp,
    matches: (bytes) => bytes.length > 12 && bytes.toString("latin1", 0, 4) === "RIFF" && bytes.toString("latin1", 8, 12) === "WEBP",
  },
];

export const STORED_FILE_LIMITS = {
  originalName: 200,
  // How many payments the upload's duplicate warning lists.
  duplicates: 5,
} as const;

// org/<organisation>/<purpose>/<uuid>: nothing a user typed.
export const STORAGE_KEY = /^org\/[a-f0-9]{24}\/[a-z_]+\/[0-9a-f-]{36}$/;
