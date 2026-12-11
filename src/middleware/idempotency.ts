import crypto from "crypto";
import { Response, NextFunction } from "express";
import { CustomRequest } from "../utils/interface";
import { MessageResponse } from "../utils/enum";
import { utils } from "../utils";
import { IdempotencyRecord } from "../idempotency/entity";
import { IDEMPOTENCY } from "../idempotency/constants";
import { isDuplicateKeyError } from "../utils/error";
import Logging from "../utils/loggin";

const refuse = (res: Response, status: number, description: string) =>
  utils.customResponse({ status, res, message: status === 409 ? MessageResponse.Conflict : MessageResponse.Error, description, data: null });

/**
 * Idempotency-Key on money POSTs (04 §6.5). After the validator, so a bad
 * request never uses up a key.
 *   - Same key, same request, answered: the stored answer again, nothing
 *     done twice.
 *   - Same key, different request: 422.
 *   - Same key while the first is still running: 409.
 *   - A request that fails is forgotten, so it can be tried again.
 */
export const idempotency = async (req: CustomRequest, res: Response, next: NextFunction) => {
  const key = req.get(IDEMPOTENCY.header);
  if (!key || !IDEMPOTENCY.keyPattern.test(key)) {
    return refuse(res, 400, "This request needs an Idempotency-Key header (16 to 100 letters, digits, - or _).");
  }
  const route = `${req.method} ${req.baseUrl}${req.path}`;
  const requestHash = crypto.createHash("sha256").update(`${route}\n${JSON.stringify(req.body ?? null)}`).digest("hex");
  const userId = req.userId!;

  // Part B (11 December): the key is claimed first, and the earlier record
  // read only when the key is taken: one round trip on a new request, the
  // same answers as before for a repeat.
  try {
    await IdempotencyRecord.create({ userId, key, route, requestHash });
  } catch (error) {
    if (!isDuplicateKeyError(error)) throw error;
    const existing = await IdempotencyRecord.findOne({ userId, key }).lean();
    // Forgotten in between (the first request failed): try again.
    if (!existing) return refuse(res, 409, "This request is still being processed. Wait a moment, then reload.");
    if (existing.requestHash !== requestHash) return refuse(res, 422, "This Idempotency-Key was already used for a different request.");
    if (existing.responseStatus === undefined) return refuse(res, 409, "This request is still being processed. Wait a moment, then reload.");
    res.setHeader("Idempotent-Replayed", "true");
    return res.status(existing.responseStatus).type("application/json").send(existing.responseBody);
  }

  // Store the answer when it succeeds; forget the key when it doesn't.
  const json = res.json.bind(res);
  res.json = (body: unknown) => {
    const status = res.statusCode;
    const succeeded = status >= 200 && status < 300;
    // Stored exactly as sent: as JSON, so a replay is byte for byte the same
    // (no undefined turned into null, no dates or ids re-encoded).
    const sent = JSON.stringify(body ?? null);
    const stored = Buffer.byteLength(sent) <= IDEMPOTENCY.maxBodyBytes ? sent : JSON.stringify({ message: MessageResponse.Success, description: "Already done.", data: null });
    const write = succeeded
      ? IdempotencyRecord.updateOne({ userId, key }, { $set: { responseStatus: status, responseBody: stored } })
      : IdempotencyRecord.deleteOne({ userId, key });
    // The answer goes out after the record is settled, so a retry never
    // finds a finished request still "in progress".
    write
      .exec()
      .catch((error: Error) => Logging.error(`Idempotency record not saved: ${error.message}`))
      .finally(() => json(body));
    return res;
  };
  next();
};
