import { Document, Types } from "mongoose";
import { AttributionPlatform, CapturedVia } from "./enum";
import { IUtm } from "../trackedLink/interface";

// One touch that brought a buyer: append-only, the first one marked.
export interface IBuyerAttribution extends Document {
  _id: Types.ObjectId;
  organizationId: Types.ObjectId;
  buyerId: Types.ObjectId;
  platform: AttributionPlatform;
  capturedVia: CapturedVia;
  campaignId?: Types.ObjectId;
  trackedLinkId?: Types.ObjectId;
  linkClickId?: Types.ObjectId;
  adId?: string;
  adName?: string;
  formId?: string;
  refCode?: string;
  utm?: IUtm;
  landingUrl?: string;
  touchedAt: Date;
  isFirstTouch: boolean;
}

export interface IAttributionInput {
  buyerId: Types.ObjectId;
  platform: AttributionPlatform;
  capturedVia: CapturedVia;
  campaignId?: Types.ObjectId;
  refCode?: string;
  touchedAt?: Date;
}
