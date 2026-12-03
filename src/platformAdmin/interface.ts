import { Document, Types } from "mongoose";
import { PlatformAdminRole, PlatformAdminStatus } from "./enum";
import { IPublicOrganization } from "../organization/interface";

export interface IPlatformAdmin extends Document {
  _id: Types.ObjectId;
  email: string;
  firstName: string;
  lastName: string;
  passwordHash: string;
  role: PlatformAdminRole;
  status: PlatformAdminStatus;
  lastLoginAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

export interface ICreatePlatformAdminInput {
  email: string;
  firstName: string;
  lastName: string;
  password: string;
  role: PlatformAdminRole;
}

export interface IPublicPlatformAdmin {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  role: PlatformAdminRole;
}

// Shown to organisation owners choosing whom to grant support access.
export interface ISupportStaffMember {
  id: string;
  name: string;
}

export interface IPlatformLoginInput {
  email: string;
  password: string;
}

export interface IPlatformCreateOrganizationInput {
  name: string;
  country: string;
  currency?: string;
  timezone?: string;
  ownerEmail: string;
  ownerFirstName?: string;
}

export interface IPlatformOrganizationRow extends IPublicOrganization {
  users: number;
}

export interface ISuspendOrganizationInput {
  reason: string;
}

export interface IListOrganizationsQuery {
  page?: number;
  search?: string;
}
