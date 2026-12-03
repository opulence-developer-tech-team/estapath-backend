export enum SupportAccessScope {
  ReadOnly = "read_only",
}

// Derived from expiresAt and revokedAt; never stored.
export enum SupportGrantStatus {
  Active = "active",
  Expired = "expired",
  Revoked = "revoked",
}
