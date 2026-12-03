import { Permission, Role } from "./enum";

// Display names, used in emails (the web app has its own copy in resources).
export const ROLE_LABELS: Record<Role, string> = {
  [Role.OwnerAdmin]: "Owner/Admin",
  [Role.SalesRep]: "Sales rep",
};

export const PERMISSION_LABELS: Record<Permission, string> = {
  [Permission.RecordPayments]: "Record payments",
  [Permission.VerifyPayments]: "Verify payments",
  [Permission.ExportData]: "Export data",
};
