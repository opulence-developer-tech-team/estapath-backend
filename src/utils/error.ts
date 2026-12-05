import { ErrorName, MessageResponse } from "./enum";

// A failure the client should see as is: the global error handler turns it
// into utils.customResponse({ status, message, description, data }).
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
export const isDatabaseUnavailable = (error: unknown): boolean => {
  const candidate = error as { name?: string; message?: string; cause?: unknown } | null;
  if (!candidate) return false;
  if (candidate.name && UNREACHABLE.has(candidate.name)) return true;
  if (typeof candidate.message === "string" && candidate.message.includes("buffering timed out")) return true;
  return candidate.cause ? isDatabaseUnavailable(candidate.cause) : false;
};
