// Idempotency keys on money POSTs (04 §6.5, 07 §5): a phone that retries on
// a bad connection doesn't record anything twice.
export const IDEMPOTENCY = {
  header: "Idempotency-Key",
  // A UUID from the browser, or any 16–100 letters, digits, - and _.
  keyPattern: /^[A-Za-z0-9_-]{16,100}$/,
  ttlSeconds: 48 * 60 * 60,
  // Larger answers are not stored; the replay says the request was done.
  maxBodyBytes: 16 * 1024,
} as const;
