import { Document, Types } from "mongoose";
import { FeeTiming, InfrastructureStatus, PropertyInfoStatus, TitleDocumentStatus, VideoHost, Weekday } from "./enum";
import { PhotoKind } from "../estatePhoto/enum";
import { UnitType } from "../unit/enum";
import { IHouseDetails } from "../unit/house";
import { IEstateLocation } from "../estate/interface";

export interface IPriceLine {
  unitType: UnitType;
  sizeLabel?: string;
  // Bedrooms, bathrooms, house type … for a house or apartment line.
  house?: IHouseDetails;
  priceMinor: number;
  currency: string;
  note?: string;
}

export interface IPlanLine {
  paymentPlanId: Types.ObjectId | string;
  summary: string;
}

export interface ITitleDocumentLine {
  // A title document code from the organisation's market (c_of_o …).
  type: string;
  status: TitleDocumentStatus;
  note?: string;
}

export interface IInfrastructureLine {
  item: string;
  status: InfrastructureStatus;
  note?: string;
}

export interface IInspection {
  days: Weekday[];
  times?: string;
  meetingPoint?: string;
  videoAvailable: boolean;
}

export interface IOfferLine {
  code?: string;
  description: string;
  validUntil?: Date | null;
}

export interface IExtraFeeLine {
  name: string;
  amountMinor: number;
  currency: string;
  whenPaid: FeeTiming;
  note?: string;
}

export interface IFaqLine {
  // One of the market's required buyer questions (config/markets
  // buyerQuestions[].key), or absent for the developer's own and
  // AI-suggested questions.
  key?: string;
  question: string;
  // Empty while a draft waits for the developer's answer; every question
  // is answered before a version is approved.
  answer: string;
}

// A photo shown with the information, in the order listed; the first is
// the cover (Part 1, 10 December).
export interface IPhotoLine {
  photoId: Types.ObjectId | string;
  caption?: string;
  kind: PhotoKind;
}

// A link to a video on an allowed site; host is worked out by the API.
export interface IVideoLine {
  url: string;
  title: string;
  host: VideoHost;
}

// What buyers and the AI may be told about an estate (07 §3).
export interface IPropertyInfoContent {
  prices: IPriceLine[];
  paymentPlans: IPlanLine[];
  titleDocuments: ITitleDocumentLine[];
  infrastructure: IInfrastructureLine[];
  inspection: IInspection;
  approvedOffers: IOfferLine[];
  faqs: IFaqLine[];
  locationDescription?: string;
  // What the price includes (5a), the fees on top, and an explicit "no
  // extra fees" so silence is never read as none.
  included: string[];
  extraFees: IExtraFeeLine[];
  noExtraFees: boolean;
  photos: IPhotoLine[];
  videos: IVideoLine[];
}

export interface IPropertyInfoVersion extends Document {
  _id: Types.ObjectId;
  organizationId: Types.ObjectId;
  estateId: Types.ObjectId;
  version: number;
  status: PropertyInfoStatus;
  basedOnVersionId?: Types.ObjectId;
  content: IPropertyInfoContent;
  contentHash: string;
  createdBy: Types.ObjectId;
  approvedBy?: Types.ObjectId;
  approvedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

// The content as sent by the editor: prices without a currency (the
// organisation's is stamped on).
export type IPropertyInfoContentInput = Omit<IPropertyInfoContent, "prices" | "extraFees" | "videos"> & {
  prices: Omit<IPriceLine, "currency">[];
  extraFees: Omit<IExtraFeeLine, "currency">[];
  videos: Omit<IVideoLine, "host">[];
};

export interface ICreateDraftInput {
  estateId: string;
}

export interface IUpdateDraftInput {
  content: IPropertyInfoContentInput;
}

export interface IListVersionsQuery {
  estateId: string;
}

export interface IPublicVersionSummary {
  id: string;
  estateId: string;
  version: number;
  status: PropertyInfoStatus;
  basedOnVersion?: number;
  createdAt: Date;
  updatedAt: Date;
  approvedAt?: Date;
}

export interface IPublicVersion extends IPublicVersionSummary {
  content: IPropertyInfoContent;
  contentHash: string;
}

// What AI functions get: the estate and its latest approved information.
export interface IApprovedForAi {
  estate: { id: string; name: string; location: IEstateLocation };
  version: number;
  approvedAt: Date;
  contentHash: string;
  content: IPropertyInfoContent;
}
