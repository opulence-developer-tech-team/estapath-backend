import { Permission, Role } from "../user/enum";
import { PlatformAdminRole } from "../platformAdmin/enum";

export interface ISeedUser {
  email: string;
  firstName: string;
  lastName: string;
  role: Role;
  permissions: Permission[];
}

export interface ISeedOrganization {
  name: string;
  country: string;
  users: ISeedUser[];
}

export interface ISeedPlatformAdmin {
  email: string;
  firstName: string;
  lastName: string;
  role: PlatformAdminRole;
}
