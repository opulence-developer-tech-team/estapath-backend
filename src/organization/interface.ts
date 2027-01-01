import { Document, Types } from "mongoose";
import { SetupStep } from "../setup/enum";
import { AiPlan, LeadAssignment, OrganizationCreatedVia, OrganizationStatus } from "./enum";

export interface IOrganizationQuietHours {
  start: string;
  end: string;
}

export interface IOrganizationSettings {
  salesPhoneE164?: string;
  address?: string;
  registrationNumber?: string;
  logoFileId?: Types.ObjectId;
  quietHours?: IOrganizationQuietHours;
  requireReminderApproval: boolean;
  requireDifferentVerifier: boolean;
  leadAssignment: LeadAssignment;
  hiddenSources: string[];
}

export interface IOrganizationAi {
  plan: AiPlan;
  monthlyAllowanceMicroUsd?: number;
}

export interface IOrganizationSetup {
  startedAt: Date;
  skipped: SetupStep[];
  finishedAt?: Date;
}

export interface IOrganization extends Document {
  _id: Types.ObjectId;
  name: string;
  country: string;
  currency: string;
  timezone: string;
  locale: string;
  status: OrganizationStatus;
  createdVia: OrganizationCreatedVia;
  createdByPlatformAdminId?: Types.ObjectId;
  settings: IOrganizationSettings;
  currencyLockedAt?: Date;
  teamVersion: number;
  ai?: IOrganizationAi;
  // Only on companies made from Part 8.2 on.
  setup?: IOrganizationSetup;
  suspendedAt?: Date;
  suspendedReason?: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface ICreateOrganizationInput {
  name: string;
  country: string;
  currency: string;
  timezone: string;
  locale: string;
  createdVia: OrganizationCreatedVia;
  createdByPlatformAdminId?: Types.ObjectId;
  setup?: Pick<IOrganizationSetup, "startedAt">;
}

export interface IUpdateOrganizationInput {
  name?: string;
  currency?: string;
  timezone?: string;
}

// The organisation settings an Owner/Admin changes (P4-S3: Q22).
// One or more settings at a time. salesPhone is the company's WhatsApp
// number as typed; it is stored in E.164. "" clears any of the three texts.
export interface IUpdateOrganizationSettingsInput {
  requireDifferentVerifier?: boolean;
  salesPhone?: string;
  address?: string;
  registrationNumber?: string;
}

// What the API returns about an organisation.
export interface IPublicOrganization {
  id: string;
  name: string;
  country: string;
  currency: string;
  timezone: string;
  locale: string;
  // A made-up phone number in the market's national format (UI-M B4).
  phoneExample?: string;
  status: OrganizationStatus;
  currencyLocked: boolean;
  // Q22: a payment is verified by someone other than whoever recorded it.
  requireDifferentVerifier: boolean;
  // The company's WhatsApp number (estate pages, WhatsApp campaigns).
  salesPhoneE164: string | null;
  // Printed on receipts and statements, each only if there is one (17 §A4).
  address: string | null;
  registrationNumber: string | null;
  // The logo's id: it changes with the logo, so a screen knows to read it.
  logoId: string | null;
  // A new company whose setup isn't closed: its Owners are shown what is next.
  settingUp: boolean;
  createdAt: Date;
}
