import { Document, Types } from "mongoose";
import { Permission, Role, UserStatus } from "./enum";
import { IOrganization } from "../organization/interface";

export interface IUser extends Document {
  _id: Types.ObjectId;
  organizationId: Types.ObjectId;
  firstName: string;
  lastName: string;
  email: string;
  phoneE164?: string;
  passwordHash: string;
  role: Role;
  permissions: Permission[];
  status: UserStatus;
  emailVerified: boolean;
  emailVerificationOtpHash?: string;
  emailVerificationOtpExpiration?: Date;
  emailVerificationAttempts?: number;
  emailVerifiedCodeHash?: string;
  emailVerifiedAt?: Date;
  passwordResetOtpHash?: string;
  passwordResetOtpExpiration?: Date;
  passwordResetAttempts?: number;
  lastOtpSentAt?: Date;
  lastLoginAt?: Date;
  invitedBy?: Types.ObjectId;
  deactivatedAt?: Date;
  deactivatedBy?: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

export interface ICreateUserInput {
  organizationId: Types.ObjectId;
  firstName: string;
  lastName: string;
  email: string;
  // Hashed by the caller (authUtil.hashPassword), so the slow hash can run
  // alongside the request's reads and outside its transaction.
  passwordHash: string;
  role: Role;
  permissions?: Permission[];
  status: UserStatus;
  emailVerified: boolean;
  invitedBy?: Types.ObjectId;
  emailVerificationOtpHash?: string;
  emailVerificationOtpExpiration?: Date;
  lastOtpSentAt?: Date;
}

export interface ISetOtpInput {
  otpHash: string;
  expiration: Date;
}

// What the API returns about a user.
export interface IPublicUser {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  role: Role;
  permissions: Permission[];
  status: UserStatus;
  emailVerified: boolean;
  lastLoginAt?: Date;
  createdAt: Date;
}

export interface IChangeRoleInput {
  role: Role;
}

export interface IChangePermissionsInput {
  permissions: Permission[];
}

// A signed-in request's user with their organisation, read together
// (isAuth, refresh, login).
export interface IUserWithOrganization {
  user: IUser;
  organization: IOrganization | null;
}

// isAuth's single read: the user, whether the access token's session is
// still live, and the organisation.
export interface ISessionPrincipal extends IUserWithOrganization {
  sessionLive: boolean;
}
