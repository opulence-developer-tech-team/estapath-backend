import { Permission, Role } from "../user/enum";
import { PlatformAdminRole } from "../platformAdmin/enum";
import { IEstateInput } from "../estate/interface";
import { IUnitInput } from "../unit/interface";
import { IPaymentPlanInput } from "../paymentPlan/interface";
import { IPropertyInfoContentInput } from "../propertyInfo/interface";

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

// Phase 2 demo data: an estate with its units and plans, and its property
// information, approved or left as a draft. Plan lines name plans by name.
export interface ISeedEstate {
  estate: IEstateInput;
  units: IUnitInput[];
  plans: IPaymentPlanInput[];
  info: Omit<IPropertyInfoContentInput, "paymentPlans"> & { paymentPlans: { planName: string; summary: string }[] };
  approve: boolean;
}
