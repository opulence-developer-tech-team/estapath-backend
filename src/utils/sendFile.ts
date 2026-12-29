import { Response } from "express";
import { Readable } from "stream";
import { pipeline } from "stream/promises";

const PIECE = 64 * 1024;
const piecesOf = function* (bytes: Buffer) {
  for (let from = 0; from < bytes.length; from += PIECE) yield bytes.subarray(from, from + PIECE);
};

/**
 * A private file, whole and checked already, sent in pieces so that others are
 * answered in between (18 §F, correction 9). No ETag: it is never cached, and
 * making one reads the whole file on the main thread.
 */
export const sendFile = async (res: Response, mimeType: string, bytes: Buffer) => {
  res.status(200).type(mimeType).setHeader("Content-Length", bytes.length);
  // It fails only when the visitor has gone.
  await pipeline(Readable.from(piecesOf(bytes), { objectMode: false }), res).catch(() => undefined);
};
