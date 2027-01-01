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
  passwordHash?: string;
  role: Role;
  permissions: Permission[];
  status: UserStatus;
  emailVerified: boolean;
  emailVerificationOtpHash?: string;
  emailVerificationOtpExpiration?: Date;
  emailVerificationAttempts?: number;
  emailVerifiedCodeHash?: string;
  emailVerifiedAt?: Date;
  signUpBrowserHash?: string;
  signUpAgain?: ISignUpAgain;
  accountNoticeSentAt?: Date;
  passwordResetOtpHash?: string;
  passwordResetOtpExpiration?: Date;
  passwordResetAttempts?: number;
  lastOtpSentAt?: Date;
  lastLoginAt?: Date;
  googleSub?: string;
  googleEmail?: string;
  googleJoinedAt?: Date;
  checklistHiddenAt?: Date;
  tourWaiting?: boolean;
  invitedBy?: Types.ObjectId;
  deactivatedAt?: Date;
  deactivatedBy?: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

// A sign-up with an email that already had an account (19 §D9).
export interface ISignUpAgain {
  passwordHash: string;
  browserHash: string;
  at: Date;
}

export interface ICreateUserInput {
  organizationId: Types.ObjectId;
  firstName: string;
  lastName: string;
  email: string;
  // Hashed by the caller (authUtil.hashPassword), so the slow hash can run
  // alongside the request's reads and outside its transaction.
  // None for somebody who came by Google (19 §D6).
  passwordHash?: string;
  role: Role;
  permissions?: Permission[];
  status: UserStatus;
  emailVerified: boolean;
  invitedBy?: Types.ObjectId;
  emailVerificationOtpHash?: string;
  emailVerificationOtpExpiration?: Date;
  emailVerificationAttempts?: number;
  signUpBrowserHash?: string;
  lastOtpSentAt?: Date;
  lastLoginAt?: Date;
  googleSub?: string;
  googleEmail?: string;
  googleJoinedAt?: Date;
  tourWaiting?: boolean;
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
  checklistHidden: boolean;
  tourWaiting: boolean;
  createdAt: Date;
}

// What a person has seen or put away in their first days: their own, never
// another person's.
export interface IFirstStepsInput {
  checklistHidden?: boolean;
  // Only ever true: a tour that was seen doesn't come back by itself.
  tourSeen?: boolean;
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
