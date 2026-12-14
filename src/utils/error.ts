import { ErrorName, MessageResponse } from "./enum";

// A failure the client should see as is: the global error handler turns it
// into utils.customResponse({ status, message, description, data }).
// A write that ran past its request's deadline (A1, 14 December): rolled
// back, so a request the browser gave up on never finishes later.
export const DEADLINE_PASSED = "This took too long, so nothing was saved. Please try again.";

export class AppError extends Error {
  constructor(
    public status: number,
    public description: string,
    public messageResponse: MessageResponse = MessageResponse.Error,
    public data: unknown = null,
  ) {
    super(description);
    this.name = "AppError";
  }
}

// A query or write that would cross organisations, or run without one. Always
// a bug in our code, never the user's fault, so it is logged loudly and the
// client sees a generic 500.
export class TenantViolationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TenantViolationError";
  }
}

// An update or delete attempted on an append-only collection.
export class AppendOnlyViolationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AppendOnlyViolationError";
  }
}

// A version-locked conditional update matched nothing: another transaction
// changed the document first (04 §6). It carries MongoDB's transient label so
// transactionUtil.run aborts and re-runs the whole transaction with fresh
// reads instead of silently skipping the write.
export class LockConflictError extends Error {
  public readonly errorLabels = ["TransientTransactionError"];

  constructor(message: string) {
    super(message);
    this.name = "LockConflictError";
  }

  hasErrorLabel(label: string) {
    return this.errorLabels.includes(label);
  }
}

// For a write guarded by a unique index: a duplicate-key error (two
// requests at the same moment, both past the service's check) becomes the
// same 409 the check gives. Use as .catch(duplicateAs409("…")).
export const isDuplicateKeyError = (error: unknown) => (error as { code?: number })?.code === 11000;

export const duplicateAs409 =
  (description: string) =>
  (error: unknown): never => {
    if (isDuplicateKeyError(error)) throw new AppError(409, description);
    throw error;
  };

export const SERVICE_UNAVAILABLE = "Service temporarily unavailable, please try again.";

const UNREACHABLE = new Set<string>([
  ErrorName.MongoServerSelectionError,
  ErrorName.MongooseServerSelectionError,
  ErrorName.MongoNetworkError,
  ErrorName.MongoNetworkTimeoutError,
  ErrorName.MongoNotConnectedError,
  ErrorName.MongoTopologyClosedError,
]);

// The database could not be reached: no server within the selection
// timeout, a dropped or silent socket, or a query that waited for the
// connection to come back and gave up. The request is answered 503 rather
// than 500, and transactions don't retry it (P2-FIX).
const PASSING = new Set<string>([ErrorName.MongoPoolClearedError, ErrorName.MongoWaitQueueTimeoutError]);
const PASSING_LABELS = ["TransientTransactionError", "RetryableWriteError", "ResetPool"];
// MaxTimeMSExpired: the query took longer than it was allowed.
const MAX_TIME_EXPIRED = 50;

// Trouble that is likely gone a few seconds later (A2): a timeout, a dropped
// connection, a cleared pool, a transient transaction error, or a write
// conflict that outlasted the transaction's own retries. Background jobs try
// these again; a request answers at once instead.
export const isPassingDatabaseError = (error: unknown): boolean => {
  const candidate = error as { name?: string; message?: string; code?: number; errorLabels?: string[]; cause?: unknown; hasErrorLabel?: (label: string) => boolean } | null;
  if (!candidate) return false;
  if (isDatabaseUnavailable(candidate)) return true;
  if (candidate.name && PASSING.has(candidate.name)) return true;
  if (candidate.code === MAX_TIME_EXPIRED) return true;
  const labelled = (label: string) => candidate.errorLabels?.includes(label) || (typeof candidate.hasErrorLabel === "function" && candidate.hasErrorLabel(label));
  if (PASSING_LABELS.some(labelled)) return true;
  if (candidate instanceof AppError && candidate.status === 409 && candidate.messageResponse === MessageResponse.Conflict) return true;
  if (typeof candidate.message === "string" && /timed out/i.test(candidate.message)) return true;
  return candidate.cause ? isPassingDatabaseError(candidate.cause) : false;
};

export const isDatabaseUnavailable = (error: unknown): boolean => {
  const candidate = error as { name?: string; message?: string; cause?: unknown } | null;
  if (!candidate) return false;
  if (candidate.name && UNREACHABLE.has(candidate.name)) return true;
  if (typeof candidate.message === "string" && candidate.message.includes("buffering timed out")) return true;
  return candidate.cause ? isDatabaseUnavailable(candidate.cause) : false;
};
