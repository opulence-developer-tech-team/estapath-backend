import { IndexOptions } from "mongoose";
import { Permission, Role } from "../user/enum";
import { PlatformAdminRole } from "../platformAdmin/enum";
import { IEstateInput } from "../estate/interface";
import { IUnitInput } from "../unit/interface";
import { IPaymentPlanInput } from "../paymentPlan/interface";
import { IPropertyInfoContentInput } from "../propertyInfo/interface";
import { CampaignPlatform, LeadCaptureMethod } from "../campaign/enum";
import { InspectionStatus, InspectionType, InterestLevel } from "../inspection/enum";
import { BuyerSource, BuyerStage, LostReason } from "../buyer/enum";
import { CancelBuyerStage } from "../sale/enum";
import { SeedAssignee, SeedMatch, SeedMoneyStep } from "./enum";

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
  // Seeded estates have no photos or videos (those come from real uploads).
  info: Omit<IPropertyInfoContentInput, "paymentPlans" | "photos" | "videos"> & { paymentPlans: { planName: string; summary: string }[] };
  approve: boolean;
}

// Phase 3: campaigns and buyers for the first organisation (spec §11).
export interface ISeedCampaign {
  name: string;
  platform: CampaignPlatform;
  refCode: string;
  prefilledMessage?: string;
  estateName?: string;
  leadCaptureMethod: LeadCaptureMethod;
  linkLabel: string;
}

export interface ISeedInspection {
  estateName: string;
  unitLabel?: string;
  type: InspectionType;
  // Days from now (negative: in the past), at 10:00 or 14:00 Lagos.
  inDays: number;
  status: InspectionStatus;
  interestLevel?: InterestLevel;
  objections?: string[];
  outcomeNotes?: string;
}

export interface ISeedBuyer {
  name: string;
  phone: string;
  source: BuyerSource;
  stage: BuyerStage;
  assignee?: SeedAssignee;
  refCode?: string;
  enquiredDaysAgo: number;
  nextAction?: string;
  // Days from now; negative is overdue.
  nextActionInDays?: number;
  lostReason?: LostReason;
  city?: string;
  // ISO country code for a buyer who lives abroad.
  abroadIn?: string;
  budgetNaira?: [number, number];
  interestNotes?: string;
  note?: string;
  answeredCallDaysAgo?: number;
  inspection?: ISeedInspection;
}

// What the walkthrough reset removed, by kind.
export interface IResetCounts {
  buyers: number;
  campaigns: number;
  estates: number;
  users: number;
  timelineEvents: number;
  buyerContacts: number;
  attributions: number;
  inspections: number;
  linkClicks: number;
  trackedLinks: number;
  units: number;
  paymentPlans: number;
  propertyInfoVersions: number;
  aiSuggestions: number;
  estatePhotos: number;
  estatePageVisits: number;
  estateShares: number;
  invitations: number;
  supportGrants: number;
  sessions: number;
  auditEvents: number;
  // Phase 4: QA sales and payments with their ledger, schedule and caches.
  sales: number;
  payments: number;
  paymentEvents: number;
  ledgerEntries: number;
  paymentStates: number;
  paymentParties: number;
  saleAccounts: number;
  scheduleVersions: number;
  instalments: number;
  unitsReleased: number;
  storedFiles: number;
  // 5b: imports into QA estates and their rows.
  importBatches: number;
  importRows: number;
  chatImports: number;
  // Phase 8.1: the records of removed QA buyers.
  buyerRemovals: number;
  // Phase 7: earlier months' figures typed by hand, whoever's.
  metricBaselines: number;
  // Phase 7b: receipts made for buyers, and the names on them.
  inspectionDays: number;
  issuedReceipts: number;
  issuedReceiptParties: number;
}

// ---- Phase 4 seed (spec §11): sales in every state, payments in every status ----

// A calendar date relative to today in the organisation's time zone.
export interface ISeedDay {
  months?: number;
  days?: number;
}

export interface ISeedMoneyStep {
  step: SeedMoneyStep;
  // The payment's reference ("SEED-…"): the key of every step about it.
  reference?: string;
  amountNaira?: number;
  paidOn?: ISeedDay;
  // Record: matched to the case's sale (default), only to the buyer, or to nobody.
  matchTo?: SeedMatch;
  senderName?: string;
  withReceipt?: boolean;
  reason?: string;
  // Refund
  payoutReference?: string;
  fromInstalments?: boolean;
  // Cancel
  buyerStage?: CancelBuyerStage;
  lostReason?: LostReason;
}

export interface ISeedSale {
  estateName: string;
  unitLabel: string;
  planName: string;
  saleDate: ISeedDay;
  firstDueDate: ISeedDay;
}

export interface ISeedMoneyCase {
  // What the case shows, for people reading the seed.
  title: string;
  // No buyer: the payments are unmatched.
  buyer?: ISeedBuyer;
  sale?: ISeedSale;
  steps: ISeedMoneyStep[];
}

// ---- The index sync ----

export interface IKindSchema {
  discriminatorMapping?: { key: string; value: string };
}

export interface IDeclaredIndex {
  name: string;
  keys: Record<string, unknown>;
  options: IndexOptions;
}

export type IExistingIndex = IndexOptions & { name: string; key: Record<string, unknown> };

export interface IIndexSyncResult {
  declared: number;
  // "collection: index name"
  built: string[];
  dropped: string[];
}
