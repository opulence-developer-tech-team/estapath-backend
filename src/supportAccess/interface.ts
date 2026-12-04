import { Document, Types } from "mongoose";
import { SupportAccessScope, SupportGrantStatus } from "./enum";

export interface ISupportAccessGrant extends Document {
  _id: Types.ObjectId;
  organizationId: Types.ObjectId;
  platformAdminId: Types.ObjectId;
  scope: SupportAccessScope;
  reason: string;
  grantedBy: Types.ObjectId;
  expiresAt: Date;
  revokedAt?: Date;
  revokedBy?: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

export interface ICreateSupportGrantInput {
  platformAdminId: string;
  reason: string;
  durationHours?: number;
}

export interface ICreateSupportGrantRecord {
  platformAdminId: Types.ObjectId;
  reason: string;
  grantedBy: Types.ObjectId;
  expiresAt: Date;
}

export interface IPublicSupportGrant {
  id: string;
  organizationId: string;
  platformAdminId: string;
  platformAdminName?: string;
  // On the staff member's own list (platform console).
  organizationName?: string;
  scope: SupportAccessScope;
  reason: string;
  status: SupportGrantStatus;
  expiresAt: Date;
  revokedAt?: Date;
  createdAt: Date;
}
