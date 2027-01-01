import { DbAction } from "./enum";

// The app's database user (MONGODB_URI): exactly these actions on exactly
// these collections, and nothing database-wide (14 December 2026,
// docs/architecture/12-atlas-least-privilege.md). The same role on the test
// account and in production. A new collection must be added here, or the
// privilege tests fail.
//
// Expiring records (sessions, keys, throttles, AI runs, visits, import rows)
// are removed by MongoDB's own TTL monitor, which needs no remove right.

// History and money records: written once, never changed or removed.
const READ_ADD = [DbAction.Find, DbAction.Insert];
// Changed in place (soft delete, version-locked caches, decisions), never removed.
const READ_ADD_CHANGE = [DbAction.Find, DbAction.Insert, DbAction.Update];
// The few the app really removes from (each named below).
const FULL = [DbAction.Find, DbAction.Insert, DbAction.Update, DbAction.Remove];

export const APP_ROLE: Record<string, DbAction[]> = {
  // Append-only (the models refuse update and delete too).
  auditevents: READ_ADD,
  buyerattributions: READ_ADD,
  linkclicks: READ_ADD,
  payments: READ_ADD,
  paymentevents: READ_ADD,
  ledgerentries: READ_ADD,
  instalments: READ_ADD,
  scheduleversions: READ_ADD,
  airuns: READ_ADD,
  aispendalerts: READ_ADD,
  estateshares: READ_ADD,
  estatepagevisits: READ_ADD,
  // Phase 7b: what a receipt for a buyer said when it was made (17 §A2).
  issuedreceipts: READ_ADD,

  // Updated, never removed.
  platformadmins: READ_ADD_CHANGE,
  supportaccessgrants: READ_ADD_CHANGE,
  // Phase 8.2: a trip to Google and back; expires by itself (19 §D2).
  googlesignins: READ_ADD_CHANGE,
  estates: READ_ADD_CHANGE,
  units: READ_ADD_CHANGE,
  paymentplans: READ_ADD_CHANGE,
  propertyinfoversions: READ_ADD_CHANGE,
  estatephotos: READ_ADD_CHANGE,
  buyers: READ_ADD_CHANGE,
  // Its words about a removed buyer, through one guarded function (18 §E7).
  // The model refuses every other change.
  timelineevents: READ_ADD_CHANGE,
  buyercontacts: READ_ADD_CHANGE,
  campaigns: READ_ADD_CHANGE,
  trackedlinks: READ_ADD_CHANGE,
  inspections: READ_ADD_CHANGE,
  sales: READ_ADD_CHANGE,
  saleaccounts: READ_ADD_CHANGE,
  paymentstates: READ_ADD_CHANGE,
  paymentparties: READ_ADD_CHANGE,
  storedfiles: READ_ADD_CHANGE,
  aisuggestions: READ_ADD_CHANGE,
  importbatches: READ_ADD_CHANGE,
  chatimports: READ_ADD_CHANGE,
  metricbaselines: READ_ADD_CHANGE,
  // The names on those receipts, changed only to remove one (Q48).
  issuedreceiptparties: READ_ADD_CHANGE,
  // Phase 7b: a group day is closed or cancelled, never removed (17 §B1).
  inspectiondays: READ_ADD_CHANGE,
  // Phase 8.1: a removal is worked through, and its locked record erased (18 §E).
  buyerremovals: READ_ADD_CHANGE,

  // Removed by the app:
  // an unverified sign-up taken over or cleaned up after 7 days (its
  // organisation, user and invitations), signing out (sessions), a
  // throttle cleared by a good sign-in, a failed request's key (so it can be
  // sent again), and an import's rows read again from the file.
  organizations: FULL,
  users: FULL,
  invitations: FULL,
  sessions: FULL,
  auththrottles: FULL,
  idempotencyrecords: FULL,
  publicidempotencyrecords: FULL,
  importrows: FULL,
};

// The user that builds collections and indexes (MIGRATION_MONGODB_URI):
// database-wide, on the app's database only. readWrite for data migrations
// and the migrations' changelog; no dropCollection or dropDatabase.
export const MIGRATION_ACTIONS = [
  DbAction.Find,
  DbAction.Insert,
  DbAction.Update,
  DbAction.Remove,
  DbAction.ListCollections,
  DbAction.CreateCollection,
  DbAction.CollMod,
  DbAction.ListIndexes,
  DbAction.CreateIndex,
  DbAction.DropIndex,
];
