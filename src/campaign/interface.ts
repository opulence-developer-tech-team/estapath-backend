import { ClientSession, Document, Types } from "mongoose";
import { CampaignPlatform, CampaignStatus, DestinationChannel, LeadCaptureMethod } from "./enum";

export interface ICampaign extends Document {
  _id: Types.ObjectId;
  organizationId: Types.ObjectId;
  name: string;
  platform: CampaignPlatform;
  refCode: string;
  destinationChannel: DestinationChannel;
  destinationPhoneE164?: string;
  destinationPageId?: string;
  destinationUrl?: string;
  prefilledMessage?: string;
  leadCaptureMethod: LeadCaptureMethod;
  estateId?: Types.ObjectId;
  assignedUserId?: Types.ObjectId;
  adSpendMinor?: number;
  currency: string;
  startDate?: string;
  endDate?: string;
  status: CampaignStatus;
  createdBy: Types.ObjectId;
  isDeleted: boolean;
  createdAt: Date;
  updatedAt: Date;
  softDelete(userId: Types.ObjectId, session?: ClientSession): Promise<void>;
}

// The campaign fields a person types (POST and PATCH).
export interface ICampaignInput {
  name: string;
  platform: CampaignPlatform;
  refCode?: string;
  destinationChannel: DestinationChannel;
  destinationPhone?: string;
  destinationPageId?: string;
  destinationUrl?: string;
  prefilledMessage?: string;
  leadCaptureMethod: LeadCaptureMethod;
  estateId?: string | null;
  assignedUserId?: string | null;
  adSpendMinor?: number | null;
  startDate?: string | null;
  endDate?: string | null;
}

export interface ICampaignStatusInput {
  status: CampaignStatus;
}

export interface IListCampaignsQuery {
  status?: CampaignStatus;
}

export interface ICampaignStats {
  links: number;
  clicks: number;
  buyers: number;
}

export interface IPublicCampaign {
  id: string;
  name: string;
  platform: CampaignPlatform;
  refCode: string;
  destinationChannel: DestinationChannel;
  destinationPhoneE164?: string;
  destinationPageId?: string;
  destinationUrl?: string;
  prefilledMessage?: string;
  whatsappMessage?: string;
  leadCaptureMethod: LeadCaptureMethod;
  estateId?: string;
  assignedUserId?: string;
  adSpendMinor?: number;
  currency: string;
  startDate?: string;
  endDate?: string;
  status: CampaignStatus;
  stats: ICampaignStats;
  createdAt: Date;
}

// POST /campaigns/detect: a message pasted by a rep.
export interface IDetectInput {
  text: string;
}

export interface IRefCodeMatch {
  code: string;
  campaign: IPublicCampaign;
}
