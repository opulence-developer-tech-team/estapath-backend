// What can be exported (spec §7.13): buyers (Phase 3), sales with their
// balances and payments (Phase 4).
export enum ExportKind {
  Buyers = "buyers",
  Payments = "payments",
  Sales = "sales",
}
