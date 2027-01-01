import { ClientSession, Document, Types } from "mongoose";
import { UnitStatus, UnitType } from "./enum";
import { IHouseDetails } from "./house";

export interface IUnitSize {
  value: number;
  // From the market's size units (sqm, plot, acre, hectare …).
  unit: string;
}

export interface IUnit extends Document {
  _id: Types.ObjectId;
  organizationId: Types.ObjectId;
  estateId: Types.ObjectId;
  label: string;
  type: UnitType;
  size: IUnitSize;
  priceMinor: number;
  house?: IHouseDetails;
  currency: string;
  status: UnitStatus;
  statusChangedAt?: Date;
  currentSaleId?: Types.ObjectId;
  createdBy: Types.ObjectId;
  importBatchId?: Types.ObjectId;
  importRef?: string;
  isDeleted: boolean;
  deletedAt?: Date;
  deletedBy?: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
  softDelete(deletedBy: Types.ObjectId, session?: ClientSession): Promise<IUnit>;
}

export interface IUnitInput {
  label: string;
  type: UnitType;
  size: IUnitSize;
  priceMinor: number;
  house?: IHouseDetails;
}

export interface ICreateUnitInput extends IUnitInput {
  estateId: string;
}

// Doc 19 §A4: many plots at once, all or none.
export interface ICreateManyUnitsInput {
  estateId: string;
  units: IUnitInput[];
}

// Doc 19 §A4, correction 7: one new price for many plots. Each comes with
// the version the person was looking at (its updatedAt), so a plot somebody
// else changed in the meantime is never overwritten.
export interface IUnitSeen {
  id: string;
  updatedAt: Date;
}

export interface IChangePricesInput {
  estateId: string;
  priceMinor: number;
  units: IUnitSeen[];
}

export interface IListUnitsQuery {
  estateId: string;
  status?: UnitStatus;
}

export interface IUnitStatusInput {
  status: UnitStatus.Available | UnitStatus.Reserved;
}

export interface IUnitCounts {
  total: number;
  available: number;
  reserved: number;
  sold: number;
  allocated: number;
}

export interface IPublicUnit {
  id: string;
  estateId: string;
  label: string;
  type: UnitType;
  size: IUnitSize;
  priceMinor: number;
  house?: IHouseDetails;
  currency: string;
  status: UnitStatus;
  statusChangedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}
