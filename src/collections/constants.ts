export const COLLECTIONS_LIMITS = {
  // The overdue list on the collections page (the count covers them all).
  overdueList: 200,
} as const;

// The windows the "due soon" figures cover, in calendar days from today.
export const DUE_SOON_DAYS = { week: 7, month: 30 } as const;
