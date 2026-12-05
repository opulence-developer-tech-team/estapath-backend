// The walkthrough reset (P3-FIX A3): the only database it may clear, and
// how walkthrough, design-shot and end-to-end records are named.
export const WALKTHROUGH_RESET = {
  database: "estapath-test",
  // Buyers, campaigns, estates and support-access reasons: "QA …". The
  // other two are markers used before P3-FIX, still cleared: the Phase 3
  // script-name buyers and the design shots' access grants.
  namePrefix: "^(QA |<img src=x onerror=alert\\(1\\)> |Design review )",
  // People: qa+<scenario>-<project>-<run>@example.com (before P3-FIX the
  // design shots used design+<stamp>@example.com).
  emailPrefix: "^(qa|design)\\+",
  // Phase 4: the seed's payments carry references "SEED-…" and are never
  // removed, whatever buyer or sale they end up matched to.
  seedPaymentReference: "^SEED-",
} as const;
