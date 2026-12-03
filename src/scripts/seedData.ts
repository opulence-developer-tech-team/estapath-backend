import { Permission, Role } from "../user/enum";
import { PlatformAdminRole } from "../platformAdmin/enum";
import { ISeedOrganization, ISeedPlatformAdmin } from "./interface";

// Demo accounts for local runs and end-to-end tests. Every account's
// password is SEED_PASSWORD. Two organisations, so isolation can be seen.
export const SEED_ORGANIZATIONS: ISeedOrganization[] = [
  {
    name: "Demo Estates Ltd",
    country: "NG",
    users: [
      { email: "owner@example.com", firstName: "Adaeze", lastName: "Okafor", role: Role.OwnerAdmin, permissions: [] },
      {
        email: "rep1@example.com",
        firstName: "Tunde",
        lastName: "Bello",
        role: Role.SalesRep,
        permissions: [Permission.RecordPayments],
      },
      { email: "rep2@example.com", firstName: "Ngozi", lastName: "Eze", role: Role.SalesRep, permissions: [] },
    ],
  },
  {
    name: "Second Homes Ltd",
    country: "NG",
    users: [{ email: "owner2@example.com", firstName: "Ibrahim", lastName: "Musa", role: Role.OwnerAdmin, permissions: [] }],
  },
];

export const SEED_PLATFORM_ADMINS: ISeedPlatformAdmin[] = [
  { email: "admin@example.com", firstName: "Platform", lastName: "Admin", role: PlatformAdminRole.SuperAdmin },
  { email: "support@example.com", firstName: "Support", lastName: "Staff", role: PlatformAdminRole.Support },
];
