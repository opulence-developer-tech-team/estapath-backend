export const INSPECTION_LIMITS = {
  cancelReason: 300,
  notes: 2000,
  // 5d (correction 2.7): the rep's note, kept whole beside the notes.
  repNote: 2000,
  objection: 120,
  objections: 10,
  unitsOfInterest: 5,
  // How many come with one buyer on a group day (17 §B2).
  guests: 10,
  nextAction: 280,
  pageSize: 50,
  maxPageSize: 100,
  // Booked at most this far ahead, and logged at most this far back (an
  // inspection that already happened can be recorded the same week).
  aheadMs: 366 * 24 * 60 * 60 * 1000,
  behindMs: 7 * 24 * 60 * 60 * 1000,
};

// Decision 2.1 (final fixes): an outcome's words are saved without account,
// card, BVN and NIN numbers (receipt/privacy.ts). "[number removed]" (16
// characters) can stand for as few as 8 ("12******"), with one character
// between two, so a saved text can be up to 17/9 as long as what was typed:
// what is stored may be twice the typed limit, and the typed limit is
// checked on what was typed.
export const MASKED_GROWTH = 2;
