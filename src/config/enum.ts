// MongoDB privilege actions the database users are given (RUNBOOK.md §8,
// docs/architecture/12-atlas-least-privilege.md).
export enum DbAction {
  Find = "find",
  Insert = "insert",
  Update = "update",
  Remove = "remove",
  AnyAction = "anyAction",
  ListCollections = "listCollections",
  CreateCollection = "createCollection",
  CollMod = "collMod",
  ListIndexes = "listIndexes",
  CreateIndex = "createIndex",
  DropIndex = "dropIndex",
}
