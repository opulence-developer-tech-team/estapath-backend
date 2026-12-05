import mongoose, { Query, Schema } from "mongoose";
import { AppendOnlyViolationError } from "../utils/error";
import { BulkWriteKind, QueryOperation } from "./enum";
import { IBulkWriteOperation, INamedModelHolder, IQueryWithOperation } from "./interface";

const BLOCKED_QUERY_OPERATIONS = [
  QueryOperation.UpdateOne,
  QueryOperation.UpdateMany,
  QueryOperation.FindOneAndUpdate,
  QueryOperation.FindOneAndReplace,
  QueryOperation.ReplaceOne,
  QueryOperation.DeleteOne,
  QueryOperation.DeleteMany,
  QueryOperation.FindOneAndDelete,
];

const refuse = (modelName: string | undefined, operation: string): never => {
  throw new AppendOnlyViolationError(`${modelName ?? "Model"} is append-only: ${operation} refused.`);
};

/**
 * Financial history and audit records are written once and never changed or
 * removed (spec §8a.2). Every update, replace and delete path Mongoose has is
 * refused here; corrections are new documents. In production the database
 * user also has only find + insert on these collections (RUNBOOK.md).
 */
// The schemas this plugin guards: the start-up privilege check asks the
// database about exactly these collections.
export const appendOnlySchemas = new WeakSet<object>();

export function appendOnlyPlugin(schema: Schema) {
  appendOnlySchemas.add(schema);
  schema.pre(BLOCKED_QUERY_OPERATIONS, function (this: Query<unknown, unknown>) {
    refuse(this.model.modelName, (this as unknown as IQueryWithOperation).op ?? "write");
  });

  schema.pre("save", function () {
    if (!this.isNew) refuse((this.constructor as INamedModelHolder).modelName, "save of an existing document");
  });

  for (const operation of [QueryOperation.DeleteOne, QueryOperation.UpdateOne]) {
    schema.pre(operation, { document: true, query: false }, function () {
      refuse((this.constructor as INamedModelHolder).modelName, operation);
    });
  }

  schema.pre("bulkWrite", function (this: mongoose.Model<unknown>, operations: unknown) {
    for (const operation of operations as IBulkWriteOperation[]) {
      const [kind] = Object.keys(operation);
      if (kind !== BulkWriteKind.InsertOne) refuse(this.modelName, `bulkWrite ${kind}`);
    }
  });
}
