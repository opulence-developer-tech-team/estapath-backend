import { Aggregate, ClientSession, Query, Schema, Types } from "mongoose";
import { AppError } from "../utils/error";
import { IScopedQueryOptions } from "../utils/interface";
import { QueryOperation } from "./enum";
import { refuseBulkDeletes } from "./neverDeleted";

const FILTERED_OPERATIONS = [
  QueryOperation.CountDocuments,
  QueryOperation.Distinct,
  QueryOperation.Find,
  QueryOperation.FindOne,
  QueryOperation.FindOneAndUpdate,
  QueryOperation.UpdateMany,
  QueryOperation.UpdateOne,
];

const HARD_DELETE_OPERATIONS = [QueryOperation.DeleteOne, QueryOperation.DeleteMany, QueryOperation.FindOneAndDelete];

/**
 * Business records are never hard-deleted (spec §8a.8). Adds isDeleted (a
 * boolean, so partial unique indexes can use { isDeleted: false }), deletedAt
 * and deletedBy; reads skip deleted documents unless asked with
 * { withDeleted: true }; hard deletes are refused.
 */
export function softDeletePlugin(schema: Schema) {
  schema.add({
    isDeleted: { type: Boolean, default: false, required: true },
    deletedAt: { type: Date },
    deletedBy: { type: Schema.Types.ObjectId, ref: "User" },
  });

  schema.pre(FILTERED_OPERATIONS, function (this: Query<unknown, unknown>) {
    if ((this.getOptions() as IScopedQueryOptions).withDeleted) return;
    if (!Object.hasOwn(this.getFilter(), "isDeleted")) this.where({ isDeleted: false });
  });

  schema.pre("aggregate", function (this: Aggregate<unknown>) {
    if ((this.options as IScopedQueryOptions).withDeleted) return;
    this.pipeline().unshift({ $match: { isDeleted: false } });
  });

  schema.pre(HARD_DELETE_OPERATIONS, function () {
    throw new AppError(500, "Records of this kind are never deleted; use softDelete().");
  });
  schema.pre(QueryOperation.DeleteOne, { document: true, query: false }, function () {
    throw new AppError(500, "Records of this kind are never deleted; use softDelete().");
  });
  refuseBulkDeletes(schema, "Records of this kind are never deleted; use softDelete().");

  schema.method("softDelete", async function (deletedBy: Types.ObjectId, session?: ClientSession) {
    this.set({ isDeleted: true, deletedAt: new Date(), deletedBy });
    return this.save({ session });
  });
}
