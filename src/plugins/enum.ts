// Mongoose's names for the operations the plugins hook into.
export enum QueryOperation {
  CountDocuments = "countDocuments",
  DeleteMany = "deleteMany",
  DeleteOne = "deleteOne",
  Distinct = "distinct",
  Find = "find",
  FindOne = "findOne",
  FindOneAndDelete = "findOneAndDelete",
  FindOneAndReplace = "findOneAndReplace",
  FindOneAndUpdate = "findOneAndUpdate",
  ReplaceOne = "replaceOne",
  UpdateMany = "updateMany",
  UpdateOne = "updateOne",
}

// The operation kinds inside a Model.bulkWrite() call.
export enum BulkWriteKind {
  InsertOne = "insertOne",
  UpdateOne = "updateOne",
  UpdateMany = "updateMany",
  ReplaceOne = "replaceOne",
  DeleteOne = "deleteOne",
  DeleteMany = "deleteMany",
}
