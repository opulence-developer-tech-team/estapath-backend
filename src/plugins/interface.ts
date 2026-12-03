import { PipelineStage, Types } from "mongoose";

// The parts of aggregation stages the tenant plugin inspects.
export interface IMatchStage {
  $match?: Record<string, unknown>;
}

export interface ILookupSpec {
  from?: string;
  pipeline?: PipelineStage[];
}

export interface IGraphLookupSpec {
  from: string;
  restrictSearchWithMatch?: Record<string, unknown>;
}

export interface IUnionWithSpec {
  coll: string;
  pipeline?: PipelineStage[];
}

// Mongoose sets the operation name on every query at runtime; its types
// don't declare it.
export interface IQueryWithOperation {
  op?: string;
}

// A Mongoose document or aggregate, seen only for its model's name.
export interface INamedModelHolder {
  modelName?: string;
  _model?: { modelName: string };
}

// One entry of Model.bulkWrite(): { insertOne: { document } }, { updateOne: { filter, update } } …
export type IBulkWriteOperation = Record<string, IBulkWriteBody>;

export interface IBulkWriteBody {
  document?: Record<string, unknown>;
  filter?: Record<string, unknown>;
  replacement?: Record<string, unknown>;
}

// Fields the softDelete plugin adds.
export interface ISoftDeleteFields {
  isDeleted: boolean;
  deletedAt?: Date;
  deletedBy?: Types.ObjectId;
}
