import { AsyncResource } from "async_hooks";
import express, { NextFunction, Request, Response } from "express";

/**
 * An uploaded file's bytes, whatever its type. express.raw gathers the pieces
 * and copies the whole file at the end, on the main thread; here each piece
 * goes to its place as it comes (18 §F, correction 9). Everything out of the
 * ordinary (too large, no length, compressed) is express.raw's, with its errors.
 */
export const fileBody = (limit: number) => {
  const raw = express.raw({ type: () => true, limit });
  return (req: Request, res: Response, next: (error?: { type?: string }) => void) => {
    const length = Number(req.headers["content-length"]);
    if (req.body !== undefined || req.headers["content-encoding"] || !(length > 0 && length <= limit)) return raw(req, res, next as NextFunction);
    const bytes = Buffer.allocUnsafeSlow(length);
    let at = 0;
    // Still this request's own company and deadline once the file is here.
    const done = AsyncResource.bind((error?: { type?: string }) => next(error));
    req.on("data", (piece: Buffer) => (at += piece.copy(bytes, at)));
    req.once("end", () => {
      req.body = bytes;
      done();
    });
    req.once("error", (error) => done(Object.assign(error, { status: 400, type: "request.aborted" })));
  };
};
