import crypto from "crypto";

const kept = new WeakMap<Buffer, Promise<string>>();

/**
 * A file's SHA-256, worked out outside the main thread and once only: an
 * upload is fingerprinted for its Idempotency-Key, its record and the store's
 * signature. On the main thread, ten 20 MB files held everybody else up
 * (18 §F, correction 9). The bytes must not be changed afterwards.
 */
export const fingerprintOf = (bytes: Buffer): Promise<string> => {
  const known = kept.get(bytes);
  if (known) return known;
  const made = crypto.webcrypto.subtle.digest("SHA-256", bytes as Uint8Array<ArrayBuffer>).then((digest) => Buffer.from(digest).toString("hex"));
  kept.set(bytes, made);
  return made;
};
