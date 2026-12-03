export enum Role {
  OwnerAdmin = "owner_admin",
  SalesRep = "sales_rep",
}

// Extra rights a sales rep can be given; Owner/Admins have them all (Q15).
export enum Permission {
  RecordPayments = "record_payments",
  VerifyPayments = "verify_payments",
  ExportData = "export_data",
}

export enum UserStatus {
  PendingVerification = "pending_verification",
  Active = "active",
  Deactivated = "deactivated",
}
