// Idempotency keys on signed-out creates (A1, 14 December 2026): sign-up.
// Kept a short while: long enough for a retry after a timeout or a reload.
export const PUBLIC_IDEMPOTENCY = {
  ttlSeconds: 60 * 60,
  maxBodyBytes: 4 * 1024,
} as const;
