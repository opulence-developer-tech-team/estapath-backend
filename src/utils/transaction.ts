import { AsyncLocalStorage } from "async_hooks";
import mongoose, { ClientSession, Model } from "mongoose";
import { AppError, DEADLINE_PASSED, LockConflictError, isDatabaseUnavailable } from "./error";
import { requestContext } from "./requestContext";
import { MessageResponse, TransactionEnd } from "./enum";
import Logging from "./loggin";
import { IErrorWithLabels } from "./interface";

const MAX_ATTEMPTS = 5;

// The transaction that run() joins instead of starting its own (5b: one
// transaction per imported buyer, around several ledger operations).
// Inserts that can wait for the end (audit events) are collected per model
// and written in one round trip just before the transaction ends (A3).
interface IAmbient {
  session: ClientSession;
  end: TransactionEnd;
  deferred: Map<Model<any>, object[]>;
}
const ambient = new AsyncLocalStorage<IAmbient>();

const flushDeferred = async (store: IAmbient) => {
  for (const [model, docs] of store.deferred) if (docs.length) await model.insertMany(docs, { session: store.session });
  store.deferred.clear();
};

// Past the request's deadline the browser has given up (or is about to):
// roll back rather than commit a write nobody will hear about (A1).
class DeadlinePassedError extends Error {}
const checkDeadline = () => {
  if (requestContext.deadlinePassed()) throw new DeadlinePassedError(DEADLINE_PASSED);
};
const deadlineAnswer = () => new AppError(503, DEADLINE_PASSED, MessageResponse.Unavailable);

// A short random wait before a retry, longer each time, so transactions that
// collided don't collide again at once (the import runs buyers side by side).
const backoff = (attempt: number) => new Promise((resolve) => setTimeout(resolve, Math.random() * 25 * 2 ** attempt));

const hasLabel = (error: unknown, label: string) =>
  typeof (error as IErrorWithLabels)?.hasErrorLabel === "function" &&
  Boolean((error as IErrorWithLabels).hasErrorLabel?.(label));

// onaaga's startSession / startTransaction / commit / abort pattern, in one
// helper (deviation D6): everything fn writes with { session } commits or
// rolls back together. Transient conflicts (another transaction touched the
// same document, or a LockConflictError from a version-locked update) re-run
// fn from the start with fresh reads, up to MAX_ATTEMPTS. After that the
// request fails with 409 instead of silently doing nothing (correction 6).
//
// Inside together() or rehearse(), run() joins that transaction: the ledger
// operations run unchanged, and the outer call commits them as one or rolls
// them all back. A conflict anywhere re-runs the whole outer function.
class TransactionUtil {
  public async run<T>(fn: (session: ClientSession) => Promise<T>): Promise<T> {
    const joined = ambient.getStore();
    if (joined) return fn(joined.session);
    return this.transact(fn, TransactionEnd.Commit);
  }

  // True inside rehearse(): nothing written will be kept. A write whose only
  // purpose is to be kept (the organisation's currency lock) can be left out.
  public rehearsing() {
    return ambient.getStore()?.end === TransactionEnd.Abort;
  }

  // Inside a transaction on this session: keep the documents and insert
  // them with the others of their kind just before it ends. False outside
  // one (the caller inserts them now).
  public insertAtEnd(session: ClientSession | undefined, model: Model<any>, docs: object[]): boolean {
    const store = ambient.getStore();
    if (!store || !session || store.session !== session) return false;
    store.deferred.set(model, [...(store.deferred.get(model) ?? []), ...docs]);
    return true;
  }

  // Several operations as one transaction: all saved, or none.
  public async together<T>(fn: (session: ClientSession) => Promise<T>): Promise<T> {
    return this.transact(fn, TransactionEnd.Commit);
  }

  // The operations run for real, and everything they wrote is rolled back:
  // the import's dry run (09 §6). Only what fn returns survives.
  public async rehearse<T>(fn: (session: ClientSession) => Promise<T>): Promise<T> {
    return this.transact(fn, TransactionEnd.Abort);
  }

  private async transact<T>(fn: (session: ClientSession) => Promise<T>, end: TransactionEnd): Promise<T> {
    const session = await mongoose.startSession();

    try {
      for (let attempt = 1; ; attempt++) {
        session.startTransaction({
          readConcern: { level: "snapshot" },
          writeConcern: { w: "majority" },
        });

        try {
          const store: IAmbient = { session, end, deferred: new Map() };
          const result = await ambient.run(store, () => fn(session));
          await flushDeferred(store);
          checkDeadline();
          if (end === TransactionEnd.Abort) await session.abortTransaction();
          else await this.commitWithRetry(session);
          return result;
        } catch (error) {
          if (session.inTransaction()) await session.abortTransaction();
          if (error instanceof DeadlinePassedError) throw deadlineAnswer();

          // A database that can't be reached won't be back within this
          // request: fail now (503) instead of waiting out every retry.
          if (isDatabaseUnavailable(error)) throw error;

          const retriable = hasLabel(error, "TransientTransactionError") || error instanceof LockConflictError;
          if (retriable && requestContext.deadlinePassed()) throw deadlineAnswer();

          if (hasLabel(error, "TransientTransactionError") && attempt < MAX_ATTEMPTS) {
            Logging.warn(`Transaction retry ${attempt}/${MAX_ATTEMPTS - 1}: ${(error as Error).message}`);
            await backoff(attempt);
            continue;
          }

          if (hasLabel(error, "TransientTransactionError") || error instanceof LockConflictError) {
            throw new AppError(
              409,
              "This record was changed by someone else at the same moment. Please reload and try again.",
              MessageResponse.Conflict,
            );
          }

          throw error;
        }
      }
    } finally {
      await session.endSession();
    }
  }

  private async commitWithRetry(session: ClientSession) {
    for (let attempt = 1; ; attempt++) {
      try {
        await session.commitTransaction();
        return;
      } catch (error) {
        if (hasLabel(error, "UnknownTransactionCommitResult") && attempt < MAX_ATTEMPTS && !isDatabaseUnavailable(error)) continue;
        throw error;
      }
    }
  }
}

export const transactionUtil = new TransactionUtil();
