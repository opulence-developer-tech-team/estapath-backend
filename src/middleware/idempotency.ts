import crypto from "crypto";
import { Request, Response, NextFunction } from "express";
import { CustomRequest } from "../utils/interface";
import { MessageResponse } from "../utils/enum";
import { utils } from "../utils";
import { IdempotencyRecord } from "../idempotency/entity";
import { IDEMPOTENCY } from "../idempotency/constants";
import { PublicIdempotencyRecord } from "../publicIdempotency/entity";
import { PUBLIC_IDEMPOTENCY } from "../publicIdempotency/constants";
import { isDuplicateKeyError } from "../utils/error";
import { authUtil } from "../utils/auth";
import { fingerprintOf } from "../utils/fingerprint";
import Logging from "../utils/loggin";
import { requestContext } from "../utils/requestContext";
import config from "../config";

const refuse = (res: Response, status: number, description: string) =>
  utils.customResponse({ status, res, message: status === 409 ? MessageResponse.Conflict : MessageResponse.Error, description, data: null });

const STILL_RUNNING = "This request is still being processed. Wait a moment, then reload.";

// Where a key's record lives: per signed-in user (in their organisation), or
// per signed-out scope (the email signing up).
interface IKeyStore {
  claim(key: string, route: string, requestHash: string): Promise<unknown>;
  find(key: string): Promise<{ requestHash: string; responseStatus?: number; responseBody?: string } | null>;
  settle(key: string, status: number, body: string): Promise<unknown>;
  forget(key: string): Promise<unknown>;
  maxBodyBytes: number;
}

// A file upload's body is its bytes; anything else is JSON. The query
// string is part of the request too (an upload's estate and name).
const requestBytes = (req: Request, route: string) => {
  const parts = [`${route}\n${JSON.stringify(req.query ?? {})}\n`, Buffer.isBuffer(req.body) ? req.body : JSON.stringify(req.body ?? null)];
  return parts;
};

/**
 * Idempotency-Key on money POSTs (04 §6.5), and on every other create when
 * the web app sends one (A1, 14 December 2026). After the validator, so a
 * bad request never uses up a key.
 *   - Same key, same request, answered: the stored answer again, nothing
 *     done twice.
 *   - Same key, different request: 422.
 *   - Same key while the first is still running: 409.
 *   - A request that fails is forgotten, so it can be tried again.
 * The key is claimed first, and the earlier record read only when the key
 * is taken: one round trip on a new request (Part B, 11 December).
 */
const handle = async (req: Request, res: Response, next: NextFunction, key: string, store: IKeyStore, requestHash: string, route: string) => {
  try {
    await store.claim(key, route, requestHash);
  } catch (error) {
    if (!isDuplicateKeyError(error)) throw error;
    const existing = await store.find(key);
    // Forgotten in between (the first request failed): try again.
    if (!existing) return refuse(res, 409, STILL_RUNNING);
    if (existing.requestHash !== requestHash) return refuse(res, 422, "This Idempotency-Key was already used for a different request.");
    if (existing.responseStatus === undefined) return refuse(res, 409, STILL_RUNNING);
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
    const stored = Buffer.byteLength(sent) <= store.maxBodyBytes ? sent : JSON.stringify({ message: MessageResponse.Success, description: "Already done.", data: null });
    const write = succeeded ? store.settle(key, status, stored) : store.forget(key);
    // The answer goes out after the record is settled, so a retry never
    // finds a finished request still "in progress".
    write.catch((error: Error) => Logging.error(`Idempotency record not saved: ${error.message}`)).finally(() => json(body));
    return res;
  };
  next();
};

const readKey = (req: Request, res: Response, required: boolean) => {
  const key = req.get(IDEMPOTENCY.header);
  if (!key && !required) return null;
  if (!key || !IDEMPOTENCY.keyPattern.test(key)) {
    refuse(res, 400, "This request needs an Idempotency-Key header (16 to 100 letters, digits, - or _).");
    return undefined;
  }
  return key;
};

const signedIn = (options: { money: boolean; keepAnswer?: boolean }) => async (req: CustomRequest, res: Response, next: NextFunction) => {
  const key = readKey(req, res, true);
  if (!key) return;
  // Money writes: the browser waits 30 s, so the deadline is longer too.
  if (options.money) requestContext.setDeadline(Date.now() + config.http.moneyWriteDeadlineMs);

  const route = `${req.method} ${req.baseUrl}${req.path}`;
  const [about, body] = requestBytes(req, route);
  const hash = crypto.createHash("sha256").update(about).update(Buffer.isBuffer(body) ? await fingerprintOf(body) : body);
  const userId = req.userId!;
  const store: IKeyStore = {
    claim: (k, r, h) => IdempotencyRecord.create({ userId, key: k, route: r, requestHash: h }),
    find: (k) => IdempotencyRecord.findOne({ userId, key: k }).lean(),
    settle: (k, status, body) =>
      options.keepAnswer === false
        ? IdempotencyRecord.deleteOne({ userId, key: k }).exec()
        : IdempotencyRecord.updateOne({ userId, key: k }, { $set: { responseStatus: status, responseBody: body } }).exec(),
    forget: (k) => IdempotencyRecord.deleteOne({ userId, key: k }).exec(),
    maxBodyBytes: IDEMPOTENCY.maxBodyBytes,
  };
  return handle(req, res, next, key, store, hash.digest("hex"), route);
};

// Money writes: a key is required, and the deadline is the longer one.
export const idempotency = signedIn({ money: true });

// Every other create the web app sends (buyers, notes, calls, inspections,
// estates, units, plans, campaigns, links, invitations, receipts, AI
// suggestions and decisions, import upload and abandon): a key is required
// too (A1, 14 December 2026); the web app sends one with every write.
export const idempotencyKey = signedIn({ money: false });

// Phase 6 (15 §10): a key is required, and a second request with it waits its
// turn, but the answer isn't kept. For a route that finds its own earlier
// work, and whose answer must be checked again each time: a stored message
// would still be given out after the buyer asked not to be contacted.
export const idempotencyKeyOnly = signedIn({ money: false, keepAnswer: false });

// Signed-out creates (sign-up): the key is scoped to what the request is
// about (the email), so a key reused for another email is a separate
// request. Hashes are keyed: the request holds a password.
const signedOut = (options: { keepAnswer: boolean }) => (scopeOf: (req: Request) => string) => async (req: Request, res: Response, next: NextFunction) => {
  const key = readKey(req, res, true);
  if (!key) return;

  const route = `${req.method} ${req.baseUrl}${req.path}`;
  const scopeHash = authUtil.keyedHash(`${route}\n${scopeOf(req)}`);
  const requestHash = authUtil.keyedHash(requestBytes(req, route).join(""));
  const store: IKeyStore = {
    claim: (k, r, h) => PublicIdempotencyRecord.create({ scopeHash, key: k, route: r, requestHash: h }),
    find: (k) => PublicIdempotencyRecord.findOne({ scopeHash, key: k }).lean(),
    settle: (k, status, body) =>
      options.keepAnswer
        ? PublicIdempotencyRecord.updateOne({ scopeHash, key: k }, { $set: { responseStatus: status, responseBody: body } }).exec()
        : PublicIdempotencyRecord.deleteOne({ scopeHash, key: k }).exec(),
    forget: (k) => PublicIdempotencyRecord.deleteOne({ scopeHash, key: k }).exec(),
    maxBodyBytes: PUBLIC_IDEMPOTENCY.maxBodyBytes,
  };
  return handle(req, res, next, key, store, requestHash, route);
};

export const publicIdempotency = signedOut({ keepAnswer: true });

// A key is required, and a second request with it waits its turn, but the
// answer isn't kept: for a route that finds its own earlier work and must
// give the browser its sign-in cookies again (19 §D2, finishing with Google).
export const publicIdempotencyOnly = signedOut({ keepAnswer: false });
