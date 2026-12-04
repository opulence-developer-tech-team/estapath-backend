import { ClientSession, Document, Types } from "mongoose";
import { EstateStatus } from "./enum";

export interface IEstateLocation {
  // From the market's region list when it has one (Nigeria: the 36 states and the FCT).
  region?: string;
  city?: string;
  area?: string;
  address?: string;
  mapUrl?: string;
}

export interface IEstate extends Document {
  _id: Types.ObjectId;
  organizationId: Types.ObjectId;
  name: string;
  location: IEstateLocation;
  description?: string;
  status: EstateStatus;
  createdBy: Types.ObjectId;
  isDeleted: boolean;
  deletedAt?: Date;
  deletedBy?: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
  softDelete(deletedBy: Types.ObjectId, session?: ClientSession): Promise<IEstate>;
}

export interface IEstateInput {
  name: string;
  location: IEstateLocation;
  description?: string;
}

export interface IListEstatesQuery {
  status?: EstateStatus;
}

// Counts shown on the estates list and the estate page. Units, plans and
// property information add theirs as those slices land.
export interface IEstateSummary {
  units: { total: number; available: number; reserved: number; sold: number; allocated: number };
  paymentPlans: number;
  propertyInfo: { approvedVersion: number | null; hasDraft: boolean };
}

export interface IPublicEstate {
  id: string;
  name: string;
  location: IEstateLocation;
  description?: string;
  status: EstateStatus;
  summary?: IEstateSummary;
  createdAt: Date;
  updatedAt: Date;
}
