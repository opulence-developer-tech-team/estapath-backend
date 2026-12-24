export const INSPECTION_LIMITS = {
  cancelReason: 300,
  notes: 2000,
  // 5d (correction 2.7): the rep's note, kept whole beside the notes.
  repNote: 2000,
  objection: 120,
  objections: 10,
  unitsOfInterest: 5,
  nextAction: 280,
  pageSize: 50,
  maxPageSize: 100,
  // Booked at most this far ahead, and logged at most this far back (an
  // inspection that already happened can be recorded the same week).
  aheadMs: 366 * 24 * 60 * 60 * 1000,
  behindMs: 7 * 24 * 60 * 60 * 1000,
};
