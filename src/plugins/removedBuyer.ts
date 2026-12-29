import { Aggregate, Query, Schema } from "mongoose";
import { IScopedQueryOptions } from "../utils/interface";
import { QueryOperation } from "./enum";

const FILTERED_OPERATIONS = [
  QueryOperation.CountDocuments,
  QueryOperation.Distinct,
  QueryOperation.Find,
  QueryOperation.FindOne,
  QueryOperation.FindOneAndUpdate,
  QueryOperation.UpdateMany,
  QueryOperation.UpdateOne,
];

const NOT_REMOVED = { removedAt: { $exists: false } };

/**
 * A buyer whose personal details were removed (18 §E4a). Not the same as
 * deleted: figures about the past leave out `isDeleted` and still count this
 * buyer. Every read and update skips them unless it says { withRemoved: true }
 * (or withDeleted, which asks for everybody), so a new screen can't show one
 * by forgetting.
 */
export function removedBuyerPlugin(schema: Schema) {
  schema.add({ removedAt: { type: Date } });

  const asksForThem = (options?: IScopedQueryOptions) => Boolean(options?.withRemoved || options?.withDeleted);

  schema.pre(FILTERED_OPERATIONS, function (this: Query<unknown, unknown>) {
    if (!asksForThem(this.getOptions() as IScopedQueryOptions)) this.where(NOT_REMOVED);
  });

  schema.pre("aggregate", function (this: Aggregate<unknown>) {
    if (!asksForThem(this.options as IScopedQueryOptions)) this.pipeline().unshift({ $match: NOT_REMOVED });
  });
}
