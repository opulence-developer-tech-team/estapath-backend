import { AiPlan } from "../organization/enum";
import { LlmProviderName } from "../llm/enum";
import { AiLimitLevel } from "../ai/enum";
import { Document, Types } from "mongoose";
import { FirstHourMoment, PlatformAdminRole, PlatformAdminStatus } from "./enum";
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
  // Made since the first hour is measured: its row can open it (19 §F2).
  hasFirstHour: boolean;
  // Estapath AI this month (5a): the allowance a platform admin can change.
  ai: { plan: AiPlan; allowanceMicroUsd: number; spentMicroUsd: number };
}

// Times only: no name, no amount, no record's id.
export interface IFirstHour {
  createdAt: Date;
  // Made by our staff: it starts when the owner accepts the invitation.
  madeByStaff: boolean;
  startedAt: Date | null;
  moments: { moment: FirstHourMoment; at: Date | null }[];
  // How long after the company was made these are looked for, and whether
  // that time is over.
  days: number;
  isOver: boolean;
}

export interface IAiAllowanceInput {
  // US dollars a month, up to two decimals; 0 switches the AI off for the organisation.
  monthlyAllowanceUsd: number;
}

// Platform health's AI line: all organisations' spend against the cap.
export interface IPlatformAiHealth {
  month: string;
  provider: LlmProviderName;
  spentMicroUsd: number;
  capMicroUsd: number;
  percent: number;
  level: AiLimitLevel;
  warnAtPercent: number;
}

export interface ISuspendOrganizationInput {
  reason: string;
}

export interface IListOrganizationsQuery {
  page?: number;
  search?: string;
}
