import { Schema } from "mongoose";
import { AppError } from "../utils/error";
import { BulkWriteKind, QueryOperation } from "./enum";
import { IBulkWriteOperation } from "./interface";

const DELETE_OPERATIONS = [QueryOperation.DeleteOne, QueryOperation.DeleteMany, QueryOperation.FindOneAndDelete];
export const BULK_DELETES: readonly string[] = [BulkWriteKind.DeleteOne, BulkWriteKind.DeleteMany];

// bulkWrite skips the query hooks, so its deletes are refused separately.
export const refuseBulkDeletes = (schema: Schema, message: string) => {
  schema.pre("bulkWrite", function (operations: unknown) {
    for (const operation of operations as IBulkWriteOperation[]) {
      if (BULK_DELETES.includes(Object.keys(operation)[0])) throw new AppError(500, message);
    }
  });
};

/**
 * Records that are updated but never removed (07 §11): the ledger caches
 * (SaleAccount, PaymentState, rebuilt from history instead) and a payment's
 * sender details (anonymised instead, Q48). Every delete path is refused.
 */
export function neverDeletedPlugin(schema: Schema) {
  schema.pre(DELETE_OPERATIONS, function () {
    throw new AppError(500, "Financial records are never deleted.");
  });
  schema.pre(QueryOperation.DeleteOne, { document: true, query: false }, function () {
    throw new AppError(500, "Financial records are never deleted.");
  });
  refuseBulkDeletes(schema, "Financial records are never deleted.");
}
