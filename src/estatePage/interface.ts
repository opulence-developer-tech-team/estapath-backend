import { Document, Types } from "mongoose";
import { IHouseDetails } from "../unit/house";
import { PageVisitKind, PageVisitSource } from "./enum";
import { FeeTiming, InfrastructureStatus, TitleDocumentStatus, VideoHost, Weekday } from "../propertyInfo/enum";
import { PhotoKind } from "../estatePhoto/enum";
import { UnitType } from "../unit/enum";

// One share from the app (a rep's or an Owner/Admin's): the estates it
// linked to and who shared them. Kept as written.
export interface IEstateShare extends Document {
  _id: Types.ObjectId;
  organizationId: Types.ObjectId;
  code: string;
  estateIds: Types.ObjectId[];
  sharedBy: Types.ObjectId;
  createdAt: Date;
}

// One visit to an estate page, or one tap of its WhatsApp button, with what
// brought it. IP and browser are kept only as keyed hashes.
export interface IEstatePageVisit extends Document {
  _id: Types.ObjectId;
  organizationId: Types.ObjectId;
  estateId: Types.ObjectId;
  kind: PageVisitKind;
  campaignId?: Types.ObjectId;
  trackedLinkId?: Types.ObjectId;
  shareId?: Types.ObjectId;
  sharedBy?: Types.ObjectId;
  visitedAt: Date;
  ipHash?: string;
  userAgentHash?: string;
}

export interface IPageSlugParams {
  slug: string;
}

export interface IPagePhotoParams extends IPageSlugParams {
  photoId: string;
  size: string;
}

// ?l=<tracked link slug> (from a campaign's short link) or ?s=<share code>.
export interface IPageVisitInput {
  l?: string;
  s?: string;
}

export interface IShareInput {
  estateIds: string[];
}

export interface IPageStatsQuery {
  days?: number;
}

export interface IPageAttribution {
  campaignId?: Types.ObjectId;
  trackedLinkId?: Types.ObjectId;
  refCode?: string;
  shareId?: Types.ObjectId;
  sharedBy?: Types.ObjectId;
}

/**
 * Everything the public page shows: only approved information, the
 * estate's name and place, available unit counts and the company's name.
 * Built field by field: nothing about buyers, notes, drafts, ids of people
 * or other organisations can reach it.
 */
export interface IEstatePageView {
  slug: string;
  name: string;
  location: { region?: string; city?: string; area?: string; address?: string; mapUrl?: string };
  description?: string;
  directions?: string;
  photos: { id: string; caption?: string; kind: PhotoKind; width: number; height: number; preview?: string }[];
  videos: { url: string; title: string; host: VideoHost }[];
  availableUnits: { unitType: UnitType; size?: string; count: number }[];
  prices: { unitType: UnitType; sizeLabel?: string; house?: IHouseDetails; priceMinor: number; currency: string; note?: string }[];
  paymentPlans: string[];
  included: string[];
  extraFees: { name: string; amountMinor: number; currency: string; whenPaid: FeeTiming; note?: string }[];
  noExtraFees: boolean;
  titleDocuments: { label: string; status: TitleDocumentStatus; note?: string }[];
  infrastructure: { item: string; status: InfrastructureStatus; note?: string }[];
  inspection: { days: Weekday[]; times?: string; meetingPoint?: string; videoAvailable: boolean };
  offers: { description: string; validUntil?: Date | null }[];
  faqs: { question: string; answer: string }[];
  company: { name: string };
  // For money and dates on the page (the organisation's own).
  locale: string;
  hasWhatsApp: boolean;
  searchEngines: boolean;
  version: number;
  approvedAt: Date;
}

export interface IPageSourceRow {
  source: PageVisitSource;
  label: string;
  views: number;
  enquiries: number;
}

export interface IPageStats {
  days: number;
  views: number;
  enquiries: number;
  bySource: IPageSourceRow[];
}
