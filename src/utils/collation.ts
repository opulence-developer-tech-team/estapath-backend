// "Unique name per scope" rules ignore letter case: "Palm Estate" and
// "palm estate" are the same estate. The unique index is built with this
// collation and every duplicate check queries with it, so the database
// itself refuses the second of two simultaneous requests. Used for estate
// names, unit labels per estate, payment plan names per estate and (Phase 3)
// campaign reference codes.
export const CASE_INSENSITIVE = { locale: "en", strength: 2 } as const;
