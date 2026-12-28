export const ORGANIZATION_LIMITS = {
  address: 200,
  registrationNumber: 40,
} as const;

// A logo prints at most 150 by 56 points wide on a receipt; four times that
// is sharp on paper and small in the file.
export const COMPANY_LOGO = { width: 600, height: 224, quality: 88, minSide: 32, maxPixels: 40_000_000 } as const;
