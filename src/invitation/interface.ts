import { Document, Types } from "mongoose";
import { InvitationStatus } from "./enum";
import { Permission, Role } from "../user/enum";

export interface IInvitation extends Document {
  _id: Types.ObjectId;
  organizationId: Types.ObjectId;
  email: string;
  firstName?: string;
  role: Role;
  permissions: Permission[];
  tokenHash: string;
  status: InvitationStatus;
  expiresAt: Date;
  invitedBy?: Types.ObjectId;
  invitedByPlatformAdminId?: Types.ObjectId;
  acceptedAt?: Date;
  acceptedUserId?: Types.ObjectId;
  revokedAt?: Date;
  revokedBy?: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

export interface ICreateInvitationInput {
  email: string;
  firstName?: string;
  role: Role;
  permissions?: Permission[];
}

export interface ICreateInvitationRecord extends ICreateInvitationInput {
  organizationId: Types.ObjectId;
  invitedBy?: Types.ObjectId;
  invitedByPlatformAdminId?: Types.ObjectId;
}

// The plain token goes into the email link only; the database keeps its hash.
export interface IIssuedInvitation {
  invitation: IInvitation;
  token: string;
}

export interface IAcceptInvitationInput {
  token: string;
  firstName: string;
  lastName: string;
  password: string;
  confirmPassword: string;
}

export interface ITokenParams {
  token: string;
}

export interface IPublicInvitation {
  id: string;
  email: string;
  firstName?: string;
  role: Role;
  permissions: Permission[];
  status: InvitationStatus;
  expiresAt: Date;
  isExpired: boolean;
  createdAt: Date;
}

// What the accept-invite screen shows before the person sets a password.
export interface IInvitationPreview {
  email: string;
  firstName?: string;
  role: Role;
  organizationName: string;
  // Accepted a moment ago (the answer was lost): the form signs the person
  // in with the password they just set (A1, 14 December 2026).
  accepted?: boolean;
}
