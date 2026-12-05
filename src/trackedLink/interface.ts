import { Document, Types } from "mongoose";
import { TrackedLinkStatus } from "./enum";

export interface IUtm {
  source?: string;
  medium?: string;
  campaign?: string;
  content?: string;
  term?: string;
}

export interface ITrackedLink extends Document {
  _id: Types.ObjectId;
  organizationId: Types.ObjectId;
  campaignId: Types.ObjectId;
  slug: string;
  label: string;
  adId?: string;
  utmDefaults?: IUtm;
  status: TrackedLinkStatus;
  createdBy: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

// One visit to a short link. IP and browser are kept only as keyed hashes.
export interface ILinkClick extends Document {
  _id: Types.ObjectId;
  organizationId: Types.ObjectId;
  trackedLinkId: Types.ObjectId;
  campaignId: Types.ObjectId;
  clickedAt: Date;
  utm?: IUtm;
  userAgentHash?: string;
  ipHash?: string;
  countryCode?: string;
}

export interface ITrackedLinkInput {
  label: string;
  adId?: string;
  utm?: IUtm;
}

export interface ITrackedLinkStatusInput {
  status: TrackedLinkStatus;
}

export interface ICampaignLinkParams {
  id: string;
  linkId: string;
}

export interface IRedirectParams {
  slug: string;
}

export interface IPublicTrackedLink {
  id: string;
  campaignId: string;
  slug: string;
  url: string;
  label: string;
  adId?: string;
  utmDefaults?: IUtm;
  status: TrackedLinkStatus;
  clicks: number;
  createdAt: Date;
}
