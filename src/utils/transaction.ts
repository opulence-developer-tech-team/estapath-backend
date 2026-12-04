import mongoose, { ClientSession } from "mongoose";
import { AppError, LockConflictError, isDatabaseUnavailable } from "./error";
import { MessageResponse } from "./enum";
import Logging from "./loggin";
import { IErrorWithLabels } from "./interface";

const MAX_ATTEMPTS = 5;

const hasLabel = (error: unknown, label: string) =>
  typeof (error as IErrorWithLabels)?.hasErrorLabel === "function" &&
  Boolean((error as IErrorWithLabels).hasErrorLabel?.(label));

// onaaga's startSession / startTransaction / commit / abort pattern, in one
// helper (deviation D6): everything fn writes with { session } commits or
// rolls back together. Transient conflicts (another transaction touched the
// same document, or a LockConflictError from a version-locked update) re-run
// fn from the start with fresh reads, up to MAX_ATTEMPTS. After that the
// request fails with 409 instead of silently doing nothing (correction 6).
class TransactionUtil {
  public async run<T>(fn: (session: ClientSession) => Promise<T>): Promise<T> {
    const session = await mongoose.startSession();

    try {
      for (let attempt = 1; ; attempt++) {
        session.startTransaction({
          readConcern: { level: "snapshot" },
          writeConcern: { w: "majority" },
        });

        try {
          const result = await fn(session);
          await this.commitWithRetry(session);
          return result;
        } catch (error) {
          if (session.inTransaction()) await session.abortTransaction();

          // A database that can't be reached won't be back within this
          // request: fail now (503) instead of waiting out every retry.
          if (isDatabaseUnavailable(error)) throw error;

          if (hasLabel(error, "TransientTransactionError") && attempt < MAX_ATTEMPTS) {
            Logging.warn(`Transaction retry ${attempt}/${MAX_ATTEMPTS - 1}: ${(error as Error).message}`);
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
